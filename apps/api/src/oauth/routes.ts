/**
 * OAuth-2.1-Server für MCP-Clients (ADR-0026): Metadaten (RFC 8414, RFC 9728), Registrierung (RFC 7591),
 * Autorisierung mit PKCE, Tokens und Widerruf. Die Person meldet sich mit der normalen Anmeldung der App an
 * und erlaubt den Zugriff auf `/connect`. Der Router des MCP-SDK setzt Express voraus, darum eigene Routen.
 */
import { createHash } from "node:crypto";
import { RATE_LIMITS } from "@gng/api-contract";
import {
  InvalidClientError,
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidRequestError,
  InvalidScopeError,
  InvalidTargetError,
  OAuthError,
  ServerError,
  UnsupportedGrantTypeError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { OAuthClientMetadataSchema } from "@modelcontextprotocol/sdk/shared/auth.js";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { ProblemError } from "../errors.ts";
import { clientIp, enforceRateLimit } from "../middleware/rate-limit.ts";
import { audit } from "../services/audit.ts";
import { sendChunked } from "./chunked.ts";
import { type OAuthClient, readClient, redirectUriMatches, registerClient } from "./clients.ts";
import { type McpConfig, mcpUrl } from "./config.ts";
import { peekCode, signRequest, takeCode } from "./requests.ts";
import { sha256 } from "./signed.ts";
import { createConnection, refreshTokens, revokeByToken } from "./tokens.ts";

const OAUTH_PREFIX = "/api/oauth";
const MAX_STATE_LENGTH = 2000;
const MAX_BODY = 64 * 1024;

const AuthorizeQuery = z.object({
  response_type: z.literal("code"),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method: z.literal("S256"),
  scope: z.string().optional(),
  state: z.string().max(MAX_STATE_LENGTH).optional(),
  resource: z.string().optional(),
});
const CodeGrantBody = z.object({
  code: z.string(),
  code_verifier: z.string().min(43).max(128),
  redirect_uri: z.string().optional(),
  resource: z.string().optional(),
});
const RefreshGrantBody = z.object({ refresh_token: z.string(), resource: z.string().optional() });

/** Prüft OAuth-Parameter; Fehler nennen nur die Feldnamen, nie Werte. */
function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const fields = [...new Set(r.error.issues.map((i) => i.path.join(".")))].join(", ");
  throw new InvalidRequestError(`Invalid or missing parameter: ${fields}`);
}

function config(c: Context<AppEnv>): McpConfig {
  const cfg = c.get("deps")?.mcp;
  if (!cfg) throw new ProblemError(404, "not_found", "Nicht gefunden.");
  return cfg;
}

/** Tokens gelten nur für diesen MCP-Server (RFC 8707). */
function checkResource(cfg: McpConfig, resource: string | undefined): void {
  if (resource !== undefined && resource.replace(/\/$/, "") !== mcpUrl(cfg).href)
    throw new InvalidTargetError("Unknown resource");
}

function clientOf(cfg: McpConfig, clientId: string | undefined): OAuthClient {
  const client = clientId ? readClient(cfg.secret, clientId) : null;
  if (!client) throw new InvalidClientError("Invalid client_id");
  return client;
}

async function form(c: Context<AppEnv>): Promise<Record<string, string>> {
  return Object.fromEntries(new URLSearchParams(await c.req.text()));
}

/** 302 oder JSON darf nie zwischengespeichert werden. */
const noStore = (c: Context<AppEnv>) => c.header("Cache-Control", "no-store");

export const protectedResourceMetadataUrl = (cfg: McpConfig): string =>
  new URL("/.well-known/oauth-protected-resource/mcp", cfg.appUrl).href;

export const oauthRoutes = new Hono<AppEnv>();

oauthRoutes.onError((err, c) => {
  if (err instanceof ProblemError) throw err;
  noStore(c);
  if (err instanceof OAuthError)
    return c.json(err.toResponseObject(), err instanceof ServerError ? 500 : 400);
  console.error(c.get("requestId"), err);
  return c.json(new ServerError("Internal Server Error").toResponseObject(), 500);
});

// Metadaten und Token-Endpunkte sind auch für Clients im Browser gedacht (ohne Cookies).
const publicCors = cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"] });
for (const path of ["/.well-known/*", `${OAUTH_PREFIX}/*`]) oauthRoutes.use(path, sendChunked);
for (const path of [
  "/.well-known/*",
  `${OAUTH_PREFIX}/register`,
  `${OAUTH_PREFIX}/token`,
  `${OAUTH_PREFIX}/revoke`,
])
  oauthRoutes.use(path, publicCors);
oauthRoutes.use(
  `${OAUTH_PREFIX}/*`,
  bodyLimit({
    maxSize: MAX_BODY,
    onError: (c) =>
      c.json(new InvalidRequestError("Request body is too large").toResponseObject(), 413),
  }),
);

for (const path of [
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
])
  oauthRoutes.get(path, (c) => {
    const cfg = config(c);
    return c.json({
      resource: mcpUrl(cfg).href,
      authorization_servers: [cfg.appUrl.href],
      scopes_supported: ["read", "write"],
      bearer_methods_supported: ["header"],
      resource_name: "Eigenhand",
    });
  });

oauthRoutes.get("/.well-known/oauth-authorization-server", (c) => {
  const cfg = config(c);
  const url = (p: string) => new URL(`${OAUTH_PREFIX}/${p}`, cfg.appUrl).href;
  return c.json({
    issuer: cfg.appUrl.href,
    authorization_endpoint: url("authorize"),
    token_endpoint: url("token"),
    registration_endpoint: url("register"),
    revocation_endpoint: url("revoke"),
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["read", "write"],
  });
});

oauthRoutes.post(`${OAUTH_PREFIX}/register`, async (c) => {
  const cfg = config(c);
  enforceRateLimit(c, RATE_LIMITS.oauthRegisterPerIp, clientIp(c));
  const metadata = OAuthClientMetadataSchema.safeParse(await c.req.json().catch(() => null));
  if (!metadata.success) throw new InvalidClientMetadataError("Invalid client metadata");
  const client = registerClient(cfg.secret, metadata.data);
  noStore(c);
  return c.json(
    {
      client_id: client.clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
    201,
  );
});

oauthRoutes.get(`${OAUTH_PREFIX}/authorize`, (c) => {
  const cfg = config(c);
  enforceRateLimit(c, RATE_LIMITS.oauthAuthorizePerIp, clientIp(c));
  const q = c.req.query();
  // Solange Client und Rücksprungadresse nicht geprüft sind, gibt es nie eine Weiterleitung dorthin.
  const client = clientOf(cfg, q.client_id);
  const redirectUri =
    q.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
  if (!redirectUri || !client.redirectUris.some((r) => redirectUriMatches(redirectUri, r)))
    throw new InvalidRequestError("Unregistered redirect_uri");
  noStore(c);
  try {
    const p = parse(AuthorizeQuery, q);
    checkResource(cfg, p.resource);
    // Ohne Scope entscheidet die Person; unbekannte (z. B. offline_access) werden ignoriert.
    const scopes = (p.scope ?? "").split(" ").filter(Boolean);
    const wantsWrite = scopes.length === 0 || scopes.includes("write");
    if (!wantsWrite && !scopes.includes("read"))
      throw new InvalidScopeError("Supported scopes: read, write");
    const url = new URL("/connect", cfg.appUrl);
    url.searchParams.set(
      "request",
      signRequest(cfg.secret, {
        clientHash: sha256(client.clientId),
        clientName: client.name,
        redirectUri,
        codeChallenge: p.code_challenge,
        state: p.state,
        scope: wantsWrite ? "write" : "read",
      }),
    );
    return c.redirect(url.href, 302);
  } catch (err) {
    if (!(err instanceof OAuthError)) throw err;
    const url = new URL(redirectUri);
    url.searchParams.set("error", err.errorCode);
    url.searchParams.set("error_description", err.message);
    if (q.state) url.searchParams.set("state", q.state);
    return c.redirect(url.href, 302);
  }
});

oauthRoutes.post(`${OAUTH_PREFIX}/token`, async (c) => {
  const cfg = config(c);
  enforceRateLimit(c, RATE_LIMITS.oauthTokenPerIp, clientIp(c));
  noStore(c);
  const { db } = c.get("deps");
  const body = await form(c);
  const client = clientOf(cfg, body.client_id);
  const clientHash = sha256(client.clientId);

  if (body.grant_type === "authorization_code") {
    const p = parse(CodeGrantBody, body);
    checkResource(cfg, p.resource);
    const pending = peekCode(p.code, clientHash);
    if (!pending) throw new InvalidGrantError("Invalid or expired code");
    const challenge = createHash("sha256").update(p.code_verifier).digest("base64url");
    if (challenge !== pending.request.codeChallenge)
      throw new InvalidGrantError("code_verifier does not match the challenge");
    if (p.redirect_uri !== undefined && p.redirect_uri !== pending.request.redirectUri)
      throw new InvalidGrantError("redirect_uri does not match");
    const grant = takeCode(p.code, clientHash);
    if (!grant) throw new InvalidGrantError("Invalid or expired code");
    const { connectionId, tokens } = await createConnection(db, {
      userId: grant.userId,
      clientHash,
      clientName: grant.request.clientName,
      scope: grant.scope,
    });
    await audit(db, {
      accountId: grant.accountId,
      actorUserId: grant.userId,
      action: "mcp.connected",
      subjectType: "mcp_connection",
      subjectId: connectionId,
      meta: { client: grant.request.clientName, scope: grant.scope },
      ip: clientIp(c),
    });
    return c.json(tokens);
  }

  if (body.grant_type === "refresh_token") {
    const p = parse(RefreshGrantBody, body);
    checkResource(cfg, p.resource);
    // Angefragte Scopes zählen nicht: Es bleibt immer beim erlaubten Recht.
    const tokens = await refreshTokens(db, p.refresh_token, clientHash);
    if (!tokens) throw new InvalidGrantError("Invalid or expired token");
    return c.json(tokens);
  }
  throw new UnsupportedGrantTypeError("Supported: authorization_code, refresh_token");
});

/** Widerruf (RFC 7009): auch bei unbekanntem Token 200. */
oauthRoutes.post(`${OAUTH_PREFIX}/revoke`, async (c) => {
  const cfg = config(c);
  enforceRateLimit(c, RATE_LIMITS.oauthTokenPerIp, clientIp(c));
  noStore(c);
  const body = await form(c);
  const client = clientOf(cfg, body.client_id);
  if (!body.token) throw new InvalidRequestError("Invalid or missing parameter: token");
  await revokeByToken(c.get("deps").db, body.token, sha256(client.clientId));
  return c.json({});
});
