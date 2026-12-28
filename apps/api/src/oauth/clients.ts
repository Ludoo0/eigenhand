/**
 * Dynamische Client-Registrierung (RFC 7591) ohne Speicherung: Die Client-ID trägt Name und
 * Rücksprungadressen signiert in sich. Clients sind immer öffentlich (PKCE, kein Secret); Zugriff gibt es
 * nur durch die Freigabe der Person auf `/connect`.
 */
import { randomBytes } from "node:crypto";
import { InvalidClientMetadataError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { OAuthClientMetadata } from "@modelcontextprotocol/sdk/shared/auth.js";
import { z } from "zod";
import { sign, unsign } from "./signed.ts";

const PURPOSE = "mcp-client";
const MAX_CLIENT_ID_LENGTH = 2000;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const BLOCKED_SCHEMES = new Set([
  "about:",
  "blob:",
  "data:",
  "file:",
  "filesystem:",
  "ftp:",
  "javascript:",
  "vbscript:",
  "view-source:",
  "ws:",
  "wss:",
]);

const ClientData = z.object({
  /** Zufällig, damit zwei Installationen nie dieselbe ID haben. */
  id: z.string(),
  name: z.string(),
  uris: z.array(z.string()),
});

export interface OAuthClient {
  clientId: string;
  name: string;
  redirectUris: string[];
}

/** HTTPS, HTTP nur auf dem eigenen Rechner, oder das eigene Schema einer App. */
export function isAllowedRedirectUri(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") return true;
  if (url.protocol === "http:") return LOOPBACK_HOSTS.has(url.hostname);
  return !BLOCKED_SCHEMES.has(url.protocol);
}

/** Entfernt Steuer- und Schreibrichtungszeichen, mit denen sich ein Name tarnen ließe. */
export function cleanClientName(name: string | undefined): string {
  const cleaned = (name ?? "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim();
  return Array.from(cleaned).slice(0, 80).join("") || "Unbekannte App";
}

export function registerClient(secret: string, metadata: OAuthClientMetadata): OAuthClient {
  const redirectUris = metadata.redirect_uris;
  if (redirectUris.length === 0 || !redirectUris.every(isAllowedRedirectUri))
    throw new InvalidClientMetadataError("Unsupported redirect_uris");
  const name = cleanClientName(metadata.client_name);
  const id = randomBytes(9).toString("base64url");
  const clientId = sign(secret, PURPOSE, { id, name, uris: redirectUris });
  if (clientId.length > MAX_CLIENT_ID_LENGTH)
    throw new InvalidClientMetadataError("Client metadata is too large");
  return { clientId, name, redirectUris };
}

export function readClient(secret: string, clientId: string): OAuthClient | null {
  const parsed = ClientData.safeParse(unsign(secret, PURPOSE, clientId));
  if (!parsed.success) return null;
  return { clientId, name: parsed.data.name, redirectUris: parsed.data.uris };
}

/**
 * Rücksprungadresse muss exakt registriert sein. Nur bei Loopback-Adressen darf der Port abweichen, weil
 * native Clients ihn erst beim Start bekommen (RFC 8252 §7.3).
 */
export function redirectUriMatches(requested: string, registered: string): boolean {
  if (requested === registered) return true;
  if (!URL.canParse(requested) || !URL.canParse(registered)) return false;
  const a = new URL(requested);
  const b = new URL(registered);
  if (!LOOPBACK_HOSTS.has(a.hostname) || !LOOPBACK_HOSTS.has(b.hostname)) return false;
  if (a.username || a.password || a.hash) return false;
  return (
    a.protocol === b.protocol &&
    a.hostname === b.hostname &&
    a.pathname === b.pathname &&
    a.search === b.search
  );
}
