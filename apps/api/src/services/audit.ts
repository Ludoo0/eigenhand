import { createHash } from "node:crypto";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";

export interface AuditEntry {
  accountId?: string | null;
  actorUserId?: string | null;
  action: string;
  subjectType?: string;
  subjectId?: string;
  /** Nur Metadaten, nie Strich- oder Textinhalte (REQ-ACC-065). */
  meta?: Record<string, unknown>;
  ip?: string;
}

/** Gekürzter Hash der IP (kein Klartext im Log, Spec 09 §6). */
export const hashIp = (ip: string): string =>
  createHash("sha256").update(`gng-ip:${ip}`).digest("hex").slice(0, 16);

/** Schreibt einen Audit-Eintrag; ein Fehler dabei darf die eigentliche Aktion nie scheitern lassen. */
export async function audit(db: Db, e: AuditEntry): Promise<void> {
  try {
    await db.insert(schema.auditLog).values({
      accountId: e.accountId ?? null,
      actorUserId: e.actorUserId ?? null,
      action: e.action,
      subjectType: e.subjectType ?? null,
      subjectId: e.subjectId ?? null,
      meta: e.meta ?? {},
      ipHash: e.ip ? hashIp(e.ip) : null,
    });
  } catch (err) {
    console.error(
      JSON.stringify({ level: "error", msg: "audit failed", action: e.action, err: String(err) }),
    );
  }
}
