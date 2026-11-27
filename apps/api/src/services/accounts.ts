import { createHash } from "node:crypto";
import { QUOTA_DEFAULTS } from "@gng/api-contract";
import { and, count, eq, gt, isNotNull, isNull } from "drizzle-orm";
import { newId } from "../db/ids.ts";
import { type Db, schema } from "../db/index.ts";
import { adminEmails, appOrigins, type Env, env } from "../env.ts";
import { audit } from "./audit.ts";

/** Kopierbarer Einladungslink (erster APP_ORIGIN). */
export const inviteLink = (token: string): string => `${appOrigins(env)[0]}/invitations/${token}`;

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
  const r = await provisionAccountRestricted(db, user, true);
  if (!r) throw new Error("unreachable: allowOwnAccount");
  return r;
}

/**
 * Wie `provisionAccount`, aber mit `allowOwnAccount = false` entsteht kein eigenes Konto, wenn die
 * Einladung nicht angewendet werden kann (z. B. Konto voll): Ergebnis `null` (geschlossene Registrierung).
 */
export async function provisionAccountRestricted(
  db: Db,
  user: { id: string; email: string; name: string },
  allowOwnAccount: boolean,
): Promise<{ accountId: string; role: "owner" | "member" } | null> {
  const [existing] = await db
    .select()
    .from(schema.accountMembers)
    .where(eq(schema.accountMembers.userId, user.id))
    .limit(1);
  if (existing) return { accountId: existing.accountId, role: existing.role };

  const inv = await findOpenInvitation(db, user.email);
  if (inv) {
    const r = await applyInvitation(db, inv, user);
    if (r !== "full") {
      await audit(db, {
        accountId: r.accountId,
        actorUserId: user.id,
        action: "invitation.accepted",
        subjectType: "invitation",
        subjectId: inv.id,
        meta: { via: "signup" },
      });
      return r;
    }
  }
  if (!allowOwnAccount) return null;
  return { accountId: await createOwnAccount(db, user), role: "owner" };
}

export async function findInvitationByToken(db: Db, token: string) {
  const [inv] = await db
    .select()
    .from(schema.invitations)
    .where(eq(schema.invitations.tokenHash, sha256Hex(token)));
  return inv;
}

/**
 * Bindet einen Link ohne feste Adresse beim ersten Gebrauch an `email` (atomar; bis zur Annahme darf
 * sich die Adresse noch ändern, z. B. nach einem Tippfehler). Liefert false, wenn das nicht möglich ist.
 */
export async function bindInvitationEmail(db: Db, invId: string, email: string): Promise<boolean> {
  const res = await db
    .update(schema.invitations)
    .set({ email: email.toLowerCase() })
    .where(
      and(
        eq(schema.invitations.id, invId),
        eq(schema.invitations.emailLocked, false),
        isNull(schema.invitations.acceptedAt),
        gt(schema.invitations.expiresAt, new Date()),
      ),
    )
    .returning({ id: schema.invitations.id });
  return res.length > 0;
}

/**
 * Soll an diese Adresse ein Magic Link geschickt werden? Antwort an den Client ist immer gleich
 * (Enumerationsschutz); hier wird nur entschieden, ob wirklich eine Mail rausgeht:
 * bestehendes Konto/Nutzer, gültige Einladung (per Token oder Adresse) oder Admin-Bootstrap.
 */
export async function mayReceiveMagicLink(
  db: Db,
  e: Pick<Env, "OPEN_SIGNUP" | "ADMIN_EMAILS">,
  email: string,
  inviteToken?: string,
): Promise<boolean> {
  const mail = email.toLowerCase();
  if (inviteToken) {
    const inv = await findInvitationByToken(db, inviteToken);
    if (inv && !inv.acceptedAt && inv.expiresAt > new Date()) {
      if (inv.emailLocked) {
        if (inv.email === mail) return true;
      } else if (await bindInvitationEmail(db, inv.id, mail)) return true;
    }
  }
  const [u] = await db
    .select({ id: schema.user.id, disabledAt: schema.user.disabledAt })
    .from(schema.user)
    .where(eq(schema.user.email, mail))
    .limit(1);
  if (u) {
    // Gesperrte Nutzer/Konten bekommen keinen Link (still, sonst landet der Browser auf einer API-Fehlerseite).
    if (u.disabledAt) return false;
    const [blocked] = await db
      .select({ id: schema.tenantAccount.id })
      .from(schema.accountMembers)
      .innerJoin(schema.tenantAccount, eq(schema.tenantAccount.id, schema.accountMembers.accountId))
      .where(
        and(eq(schema.accountMembers.userId, u.id), isNotNull(schema.tenantAccount.disabledAt)),
      )
      .limit(1);
    return !blocked;
  }
  return isSignupAllowed(db, e, mail);
}
