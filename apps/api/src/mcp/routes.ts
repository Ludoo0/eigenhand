/**
 * MCP-Endpunkt `/mcp` (Streamable HTTP, zustandslos, ADR-0026). Anmeldung nur mit OAuth-Token, nie mit dem
 * Session-Cookie; CSRF spielt deshalb keine Rolle.
 */
import { RATE_LIMITS, serverTextEn } from "@gng/api-contract";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../app.ts";
import { ProblemError } from "../errors.ts";
import { clientIp, enforceRateLimit } from "../middleware/rate-limit.ts";
import { activeAccountId, assertRequiredConsents } from "../middleware/session.ts";
import { sendChunked } from "../oauth/chunked.ts";
import { protectedResourceMetadataUrl } from "../oauth/routes.ts";
import { verifyAccess } from "../oauth/tokens.ts";
import { createMcpServer } from "./server.ts";

const MAX_BODY = 2 * 1024 * 1024;

const rpcError = (
  c: Context<AppEnv>,
  status: 400 | 401 | 403 | 404 | 405 | 413 | 422 | 429 | 500,
  message: string,
  headers: Record<string, string> = {},
) => c.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, status, headers);

export const mcpRoutes = new Hono<AppEnv>();

mcpRoutes.onError((err, c) => {
  if (err instanceof ProblemError) {
    const retry = err.extra.retryAfterSeconds;
    return rpcError(
      c,
      err.status as 403,
      serverTextEn(err.title),
      retry ? { "Retry-After": String(retry) } : undefined,
    );
  }
  console.error(c.get("requestId"), err);
  return rpcError(c, 500, "Internal error.");
});

mcpRoutes.use("/mcp", sendChunked);
mcpRoutes.use(
  "/mcp",
  bodyLimit({ maxSize: MAX_BODY, onError: (c) => rpcError(c, 413, "The request is too large.") }),
);

mcpRoutes.post("/mcp", async (c) => {
  const deps = c.get("deps");
  const cfg = deps?.mcp;
  if (!cfg) return rpcError(c, 404, "Not found.");
  // Schutz vor DNS-Rebinding: Browser senden immer `Origin`, Assistenten auf Servern oder im Terminal nicht.
  const origin = c.req.header("origin");
  if (origin && origin !== cfg.appUrl.origin) return rpcError(c, 403, "Origin not allowed");
  enforceRateLimit(c, RATE_LIMITS.mcpPerIp, clientIp(c));

  const [type, token] = (c.req.header("authorization") ?? "").split(" ");
  const access =
    type?.toLowerCase() === "bearer" && token ? await verifyAccess(deps.db, token) : null;
  if (!access) {
    // Der Verweis auf die Metadaten startet im Assistenten die Anmeldung.
    const challenge = [
      ...(token ? ['error="invalid_token"'] : []),
      `resource_metadata="${protectedResourceMetadataUrl(cfg)}"`,
    ].join(", ");
    return rpcError(c, 401, "Nicht angemeldet.", { "WWW-Authenticate": `Bearer ${challenge}` });
  }
  const { connection, user } = access;
  enforceRateLimit(c, RATE_LIMITS.mcpPerConnection, connection.id);
  // Gleiche Bedingungen wie in der App: aktives Konto und aktuelle Einwilligungen.
  const accountId = await activeAccountId(deps.db, user.id);
  await assertRequiredConsents(deps.db, accountId, user.id);

  // Je Anfrage ein eigener Server: Anfragen verschiedener Nutzer sind strikt getrennt.
  const server = createMcpServer({
    db: deps.db,
    accountId,
    scope: connection.scope,
    appUrl: cfg.appUrl,
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(c.req.raw);
  } finally {
    // Mit `enableJsonResponse` ist die Antwort hier vollständig.
    await server.close();
  }
});

/** Zustandslos: kein Stream vom Server (GET) und keine Sitzungen (DELETE). */
mcpRoutes.all("/mcp", (c) => rpcError(c, 405, "Method not allowed.", { Allow: "POST" }));
