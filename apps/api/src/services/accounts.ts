import { createHash } from "node:crypto";
import { QUOTA_DEFAULTS } from "@gng/api-contract";
import { and, count, eq, gt, isNull } from "drizzle-orm";
import { newId } from "../db/ids.ts";
import { type Db, schema } from "../db/index.ts";
import { adminEmails, type Env } from "../env.ts";

export const sha256Hex = (s: string): string => createHash("sha256").update(s).digest("hex");

/** Neues Einmal-Token (256 Bit Zufall); in der DB steht nur der SHA-256 (REQ-ACC-004). */
export const newInviteToken = (): string =>
  `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");

export type InvitationRow = typeof schema.invitations.$inferSelect;

/** Offene Einladung für diese E-Mail (noch nicht angenommen, nicht abgelaufen). */
export async function findOpenInvitation(db: Db, email: string) {
  const [inv] = await db
    .select()
    .from(schema.invitations)
    .where(
      and(
        eq(schema.invitations.email, email.toLowerCase()),
        isNull(schema.invitations.acceptedAt),
        gt(schema.invitations.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return inv;
}

/** Darf diese E-Mail ein Konto anlegen? (Dev: OPEN_SIGNUP; sonst Admin oder Einladung, ADR-0009). */
export async function isSignupAllowed(
  db: Db,
  e: Pick<Env, "OPEN_SIGNUP" | "ADMIN_EMAILS">,
  email: string,
): Promise<boolean> {
  if (e.OPEN_SIGNUP) return true;
  if (adminEmails(e).includes(email.toLowerCase())) return true;
  return (await findOpenInvitation(db, email)) !== undefined;
}

async function createOwnAccount(
  db: Db,
  user: { id: string; email: string; name: string },
  invitationId?: string,
): Promise<string> {
  const accountId = newId();
  const label = user.name || user.email.split("@")[0] || "Familie";
  await db.transaction(async (tx) => {
    await tx
      .insert(schema.tenantAccount)
      .values({ id: accountId, name: `Konto von ${label}`, ownerUserId: user.id });
    await tx.insert(schema.accountMembers).values({ accountId, userId: user.id, role: "owner" });
    if (invitationId)
      await tx
        .update(schema.invitations)
        .set({ acceptedAt: new Date() })
        .where(eq(schema.invitations.id, invitationId));
  });
  return accountId;
}

/** Nimmt eine Einladung für den Nutzer an: Mitglied im Konto (member) oder neues Konto (account). */
export async function applyInvitation(
  db: Db,
  inv: InvitationRow,
  user: { id: string; email: string; name: string },
): Promise<{ accountId: string; role: "owner" | "member" } | "full"> {
  if (inv.kind === "account" || !inv.accountId)
    return { accountId: await createOwnAccount(db, user, inv.id), role: "owner" };
  const accountId = inv.accountId;
  const [{ n } = { n: 0 }] = await db
    .select({ n: count() })
    .from(schema.accountMembers)
    .where(eq(schema.accountMembers.accountId, accountId));
  if (n >= QUOTA_DEFAULTS.members) return "full";
  await db.transaction(async (tx) => {
    await tx.insert(schema.accountMembers).values({ accountId, userId: user.id, role: "member" });
    await tx
      .update(schema.invitations)
      .set({ acceptedAt: new Date() })
      .where(eq(schema.invitations.id, inv.id));
  });
  return { accountId, role: "member" };
}

/**
 * Legt nach der ersten Anmeldung ein Konto an (Owner) oder nimmt eine offene Einladung an.
 * Idempotent: hat der Nutzer schon eine Mitgliedschaft, passiert nichts.
 */
export async function provisionAccount(
  db: Db,
  user: { id: string; email: string; name: string },
): Promise<{ accountId: string; role: "owner" | "member" }> {
  const [existing] = await db
    .select()
    .from(schema.accountMembers)
    .where(eq(schema.accountMembers.userId, user.id))
    .limit(1);
  if (existing) return { accountId: existing.accountId, role: existing.role };

  const inv = await findOpenInvitation(db, user.email);
  if (inv) {
    const r = await applyInvitation(db, inv, user);
    if (r !== "full") return r;
  }
  return { accountId: await createOwnAccount(db, user), role: "owner" };
}
