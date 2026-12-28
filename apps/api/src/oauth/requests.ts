/**
 * Von „ein Assistent möchte Zugriff“ bis zum Autorisierungscode:
 * `/api/oauth/authorize` → signierte Anfrage → Freigabeseite `/connect` → Code.
 */
import { randomBytes } from "node:crypto";
import { McpScope } from "@gng/api-contract";
import { z } from "zod";
import { sign, unsign } from "./signed.ts";

const PURPOSE = "mcp-request";
export const REQUEST_TTL_MS = 15 * 60_000;
export const CODE_TTL_MS = 2 * 60_000;

const AuthorizationRequest = z.object({
  clientHash: z.string(),
  clientName: z.string(),
  redirectUri: z.string(),
  codeChallenge: z.string(),
  state: z.string().optional(),
  /** Höchstens dieses Recht wurde angefragt. */
  scope: McpScope,
  expiresAt: z.number(),
});
export type AuthorizationRequest = z.infer<typeof AuthorizationRequest>;

export const signRequest = (
  secret: string,
  request: Omit<AuthorizationRequest, "expiresAt">,
  now = Date.now(),
): string => sign(secret, PURPOSE, { ...request, expiresAt: now + REQUEST_TTL_MS });

/** Die offene Anfrage oder null, wenn sie gefälscht oder abgelaufen ist. */
export function readRequest(
  secret: string,
  value: string,
  now = Date.now(),
): AuthorizationRequest | null {
  const parsed = AuthorizationRequest.safeParse(unsign(secret, PURPOSE, value));
  return parsed.success && parsed.data.expiresAt > now ? parsed.data : null;
}

export interface CodeGrant {
  userId: string;
  accountId: string;
  scope: McpScope;
  request: AuthorizationRequest;
  expiresAt: number;
}

/**
 * Codes leben zwei Minuten und werden sofort eingelöst, darum genügt der Speicher der einen API-Instanz
 * (wie bei den Rate Limits). Nach einem Neustart dazwischen verbindet man sich einfach neu.
 */
const codes = new Map<string, CodeGrant>();

export function createCode(
  { userId, accountId }: { userId: string; accountId: string },
  scope: McpScope,
  request: AuthorizationRequest,
  now = Date.now(),
): string {
  for (const [code, grant] of codes) if (grant.expiresAt <= now) codes.delete(code);
  const code = randomBytes(32).toString("base64url");
  codes.set(code, { userId, accountId, scope, request, expiresAt: now + CODE_TTL_MS });
  return code;
}

/** Verwirft alle offenen Codes einer Person. */
export function discardCodes(userId: string): void {
  for (const [code, grant] of codes) if (grant.userId === userId) codes.delete(code);
}

export function peekCode(code: string, clientHash: string, now = Date.now()): CodeGrant | null {
  const grant = codes.get(code);
  if (!grant || grant.expiresAt <= now) return null;
  return grant.request.clientHash === clientHash ? grant : null;
}

/** Wie `peekCode`, der Code ist danach aber verbraucht. */
export function takeCode(code: string, clientHash: string): CodeGrant | null {
  const grant = peekCode(code, clientHash);
  if (grant) codes.delete(code);
  return grant;
}
