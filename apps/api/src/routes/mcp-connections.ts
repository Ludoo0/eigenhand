/**
 * Verbundene KI-Assistenten (ADR-0026): Freigabeseite `/connect` und Liste in den Einstellungen. Nur mit
 * Browser-Sitzung erreichbar, nie mit einem MCP-Token.
 */
import {
  IdParam,
  McpDecisionBody,
  McpRequestQuery,
  ProblemCode,
  routePatterns,
} from "@gng/api-contract";
import { and, desc, eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { schema } from "../db/index.ts";
import { notFound, ProblemError } from "../errors.ts";
import { iso, jsonBody, params, query } from "../http.ts";
import { clientIp } from "../middleware/rate-limit.ts";
import { requireMember, requireMemberLoose } from "../middleware/session.ts";
import { createCode, readRequest } from "../oauth/requests.ts";
import { audit } from "../services/audit.ts";

const { mcpConnections } = schema;

export const mcpConnectionsRoutes = new Hono<AppEnv>();

function pendingRequest(c: Context<AppEnv>, value: string) {
  const cfg = c.get("deps").mcp;
  const request = cfg ? readRequest(cfg.secret, value) : null;
  if (!request)
    throw new ProblemError(
      400,
      ProblemCode.validationFailed,
      "Diese Anfrage ist ungültig oder abgelaufen. Starte die Anmeldung im Assistenten neu.",
    );
  return request;
}

mcpConnectionsRoutes.get(routePatterns.mcpConnections, requireMemberLoose, async (c) => {
  const rows = await c
    .get("deps")
    .db.select()
    .from(mcpConnections)
    .where(eq(mcpConnections.userId, c.get("ctx").userId))
    .orderBy(desc(mcpConnections.createdAt));
  return c.json({
    items: rows.map((r) => ({
      id: r.id,
      name: r.clientName,
      scope: r.scope,
      createdAt: iso(r.createdAt),
      lastUsedAt: r.lastUsedAt ? iso(r.lastUsedAt) : null,
    })),
  });
});

mcpConnectionsRoutes.delete(routePatterns.mcpConnectionById, requireMemberLoose, async (c) => {
  const { id } = params(c, IdParam);
  const ctx = c.get("ctx");
  const { db } = c.get("deps");
  const [row] = await db
    .delete(mcpConnections)
    .where(and(eq(mcpConnections.id, id), eq(mcpConnections.userId, ctx.userId)))
    .returning({ name: mcpConnections.clientName });
  if (!row) throw notFound("Verbindung nicht gefunden.");
  await audit(db, {
    accountId: ctx.accountId,
    actorUserId: ctx.userId,
    action: "mcp.disconnected",
    subjectType: "mcp_connection",
    subjectId: id,
    meta: { client: row.name },
    ip: clientIp(c),
  });
  return c.body(null, 204);
});

mcpConnectionsRoutes.get(routePatterns.mcpRequest, requireMember, (c) => {
  const request = pendingRequest(c, query(c, McpRequestQuery).request);
  const url = new URL(request.redirectUri);
  c.header("Cache-Control", "no-store");
  return c.json({
    clientName: request.clientName,
    scope: request.scope,
    redirectTarget: url.host || url.protocol,
  });
});

mcpConnectionsRoutes.post(routePatterns.mcpDecision, requireMember, async (c) => {
  const body = await jsonBody(c, McpDecisionBody);
  const request = pendingRequest(c, body.request);
  const url = new URL(request.redirectUri);
  if (body.allow) {
    // Nie mehr, als der Assistent angefragt hat.
    const scope = request.scope === "read" ? "read" : body.scope;
    url.searchParams.set("code", createCode(c.get("ctx").userId, scope, request));
  } else url.searchParams.set("error", "access_denied");
  if (request.state !== undefined) url.searchParams.set("state", request.state);
  c.header("Cache-Control", "no-store");
  return c.json({ redirectTo: url.href });
});
