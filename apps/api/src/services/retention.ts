/** Aufräumen abgelaufener Tokens, Sessions und Einladungen (ADR-0017 §4, REQ-ACC-050). */
import { and, isNotNull, lt, or, sql } from "drizzle-orm";
import { type Db, schema } from "../db/index.ts";
import { cleanupMcpTokens } from "../oauth/tokens.ts";

const { verification, loginCodes, session, invitations } = schema;

/** Einladungen bleiben nach Ablauf bzw. Annahme noch so lange im Admin-Bereich sichtbar. */
export const INVITATION_RETENTION_DAYS = 30;

export interface TokenCleanupCounts {
  verifications: number;
  loginCodes: number;
  sessions: number;
  invitations: number;
  mcpTokens: number;
  mcpConnections: number;
}

/**
 * Löscht:
 * - `verification` (Magic Links, Passkey-Challenges) mit `expires_at` < jetzt,
 * - Einmal-Codes, die abgelaufen oder benutzt sind,
 * - Sessions mit `expires_at` < jetzt,
 * - Einladungen, deren Status (angenommen am bzw. abgelaufen am) älter als 30 Tage ist
 *   (widerrufene Einladungen werden schon beim Widerruf gelöscht),
 * - abgelaufene MCP-Tokens und Verbindungen ohne gültiges Token (ADR-0026).
 */
export async function cleanupExpiredTokens(
  db: Db,
  now: Date = new Date(),
  invitationRetentionDays = INVITATION_RETENTION_DAYS,
): Promise<TokenCleanupCounts> {
  const v = await db
    .delete(verification)
    .where(lt(verification.expiresAt, now))
    .returning({ id: verification.id });
  const l = await db
    .delete(loginCodes)
    .where(or(lt(loginCodes.expiresAt, now), isNotNull(loginCodes.usedAt)))
    .returning({ id: loginCodes.id });
  const s = await db
    .delete(session)
    .where(lt(session.expiresAt, now))
    .returning({ id: session.id });
  const cutoff = new Date(now.getTime() - invitationRetentionDays * 86_400_000);
  const i = await db
    .delete(invitations)
    .where(
      and(
        sql`coalesce(${invitations.acceptedAt}, ${invitations.expiresAt}) < ${cutoff.toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: invitations.id });
  return {
    verifications: v.length,
    loginCodes: l.length,
    sessions: s.length,
    invitations: i.length,
    ...(await cleanupMcpTokens(db, now)),
  };
}
