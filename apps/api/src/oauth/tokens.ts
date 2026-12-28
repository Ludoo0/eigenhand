/**
 * Zugriffs-Tokens sind kurzlebig, Refresh-Tokens werden bei jeder Nutzung ersetzt. In der DB stehen nur
 * SHA-256-Hashes; an den Präfixen erkennt man ein versehentlich veröffentlichtes Token.
 */
import { randomBytes } from "node:crypto";
import type { McpScope } from "@gng/api-contract";
import type { OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { and, eq, gt, isNull, lte, notExists } from "drizzle-orm";
import { newId } from "../db/ids.ts";
import { type Db, schema } from "../db/index.ts";
import { discardCodes } from "./requests.ts";
import { sha256 } from "./signed.ts";

const { mcpConnections, mcpTokens, user } = schema;
type Connection = typeof mcpConnections.$inferSelect;
type Kind = "access" | "refresh";
type Tx = Pick<Db, "insert">;

const PREFIX: Record<Kind, string> = { access: "eha_", refresh: "ehr_" };
export const ACCESS_TTL_MS = 3_600_000;
export const REFRESH_TTL_MS = 90 * 86_400_000;
/**
 * So lange gilt ein ersetztes Refresh-Token noch: Mehrere Sitzungen eines Assistenten teilen sich die
 * Anmeldung und können gleichzeitig erneuern.
 */
export const REUSE_GRACE_MS = 60_000;
/** `last_used_at` wird höchstens so oft geschrieben. */
const LAST_USED_RESOLUTION_MS = 60_000;

/** `write` schließt Lesen ein. */
export const toScopes = (scope: McpScope): McpScope[] =>
  scope === "write" ? ["read", "write"] : ["read"];

async function issueTokens(tx: Tx, connection: Connection, now: Date): Promise<OAuthTokens> {
  const create = async (kind: Kind, ttl: number) => {
    const token = `${PREFIX[kind]}${randomBytes(32).toString("base64url")}`;
    await tx.insert(mcpTokens).values({
      tokenHash: sha256(token),
      connectionId: connection.id,
      kind,
      expiresAt: new Date(now.getTime() + ttl),
    });
    return token;
  };
  return {
    access_token: await create("access", ACCESS_TTL_MS),
    refresh_token: await create("refresh", REFRESH_TTL_MS),
    token_type: "Bearer",
    expires_in: ACCESS_TTL_MS / 1000,
    scope: toScopes(connection.scope).join(" "),
  };
}

/** Legt eine Verbindung an; eine ältere desselben Clients wird ersetzt. */
export async function createConnection(
  db: Db,
  data: { userId: string; clientHash: string; clientName: string; scope: McpScope },
  now = new Date(),
): Promise<{ connectionId: string; tokens: OAuthTokens }> {
  return db.transaction(async (tx) => {
    await tx
      .delete(mcpConnections)
      .where(
        and(eq(mcpConnections.userId, data.userId), eq(mcpConnections.clientHash, data.clientHash)),
      );
    const [connection] = await tx
      .insert(mcpConnections)
      .values({ id: newId(), ...data })
      .returning();
    if (!connection) throw new Error("insert failed");
    return { connectionId: connection.id, tokens: await issueTokens(tx, connection, now) };
  });
}

/** Gültiges Token samt Verbindung; gesperrte Nutzer haben keine gültigen Tokens. */
async function findToken(db: Db, token: string, now: Date, kind?: Kind) {
  const [row] = await db
    .select({
      token: mcpTokens,
      connection: mcpConnections,
      user: { id: user.id, email: user.email, name: user.name },
    })
    .from(mcpTokens)
    .innerJoin(mcpConnections, eq(mcpConnections.id, mcpTokens.connectionId))
    .innerJoin(user, eq(user.id, mcpConnections.userId))
    .where(
      and(
        eq(mcpTokens.tokenHash, sha256(token)),
        gt(mcpTokens.expiresAt, now),
        isNull(user.disabledAt),
        kind ? eq(mcpTokens.kind, kind) : undefined,
      ),
    );
  return row ?? null;
}

/** Tauscht ein Refresh-Token gegen ein neues Paar; null = ungültig. */
export async function refreshTokens(
  db: Db,
  token: string,
  clientHash: string,
  now = new Date(),
): Promise<OAuthTokens | null> {
  const found = await findToken(db, token, now, "refresh");
  if (!found || found.connection.clientHash !== clientHash) return null;
  const { token: row, connection } = found;
  // Ein längst ersetztes Token taucht wieder auf: womöglich gestohlen, darum endet die ganze Verbindung.
  if (row.usedAt && now.getTime() - row.usedAt.getTime() > REUSE_GRACE_MS) {
    console.warn(
      JSON.stringify({ level: "warn", msg: "mcp refresh token reused", connection: connection.id }),
    );
    await db.delete(mcpConnections).where(eq(mcpConnections.id, connection.id));
    return null;
  }
  return db.transaction(async (tx) => {
    await tx
      .update(mcpTokens)
      .set({ usedAt: now })
      .where(and(eq(mcpTokens.tokenHash, row.tokenHash), isNull(mcpTokens.usedAt)));
    return issueTokens(tx, connection, now);
  });
}

/** Verbindung und Nutzer zu einem Zugriffs-Token oder null. */
export async function verifyAccess(db: Db, token: string, now = new Date()) {
  const found = await findToken(db, token, now, "access");
  if (!found) return null;
  const last = found.connection.lastUsedAt;
  if (!last || now.getTime() - last.getTime() > LAST_USED_RESOLUTION_MS)
    await db
      .update(mcpConnections)
      .set({ lastUsedAt: now })
      .where(eq(mcpConnections.id, found.connection.id));
  return { connection: found.connection, user: found.user };
}

/** Beendet die Verbindung, zu der ein Token gehört (Abmelden im Assistenten). */
export async function revokeByToken(db: Db, token: string, clientHash: string): Promise<void> {
  const found = await findToken(db, token, new Date());
  if (found?.connection.clientHash === clientHash)
    await db.delete(mcpConnections).where(eq(mcpConnections.id, found.connection.id));
}

/**
 * Trennt alle Assistenten einer Person und verwirft offene Codes. Gehört überall dazu, wo alle ihre
 * Sitzungen enden: Sperren, Abmelden durch den Admin, Löschantrag (REQ-ACC-041).
 */
export async function disconnectAssistants(db: Db, userId: string): Promise<void> {
  discardCodes(userId);
  await db.delete(mcpConnections).where(eq(mcpConnections.userId, userId));
}

/** Aufräumen: abgelaufene Tokens und Verbindungen, die ohne Token nie wieder nutzbar sind. */
export async function cleanupMcpTokens(
  db: Db,
  now: Date,
): Promise<{ mcpTokens: number; mcpConnections: number }> {
  const t = await db
    .delete(mcpTokens)
    .where(lte(mcpTokens.expiresAt, now))
    .returning({ h: mcpTokens.tokenHash });
  const c = await db
    .delete(mcpConnections)
    .where(
      notExists(
        db
          .select({ h: mcpTokens.tokenHash })
          .from(mcpTokens)
          .where(eq(mcpTokens.connectionId, mcpConnections.id)),
      ),
    )
    .returning({ id: mcpConnections.id });
  return { mcpTokens: t.length, mcpConnections: c.length };
}
