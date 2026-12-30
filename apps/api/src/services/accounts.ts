import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { and, eq, gt, isNotNull, isNull } from "drizzle-orm";
import { newId } from "../db/ids.ts";
import { type Db, schema } from "../db/index.ts";
import { adminEmails, appOrigins, type Env, env } from "../env.ts";
import { type Lang, localeOf } from "../lang.ts";
import { audit } from "./audit.ts";

/** Kopierbarer Einladungslink (erster APP_ORIGIN). */
export const inviteLink = (token: string): string => `${appOrigins(env)[0]}/invitations/${token}`;

export const sha256Hex = (s: string): string => createHash("sha256").update(s).digest("hex");

/** Neues Einmal-Token (256 Bit Zufall); in der DB steht nur der SHA-256 (REQ-ACC-004). */
export const newInviteToken = (): string =>
  `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");

/** Wie die Einladung angenommen wird (Audit `via`); das Registrierungs-Plugin setzt "form" (ADR-0024). */
export const invitationVia = new AsyncLocalStorage<"form">();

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
  lang: Lang,
  invitationId?: string,
): Promise<string> {
  const accountId = newId();
  const label = user.name || user.email.split("@")[0] || "Familie";
  await db.transaction(async (tx) => {
    await tx.insert(schema.tenantAccount).values({
      id: accountId,
      name: lang === "de" ? `Konto von ${label}` : `Account of ${label}`,
      ownerUserId: user.id,
      locale: localeOf(lang),
    });
    await tx.insert(schema.accountMembers).values({ accountId, userId: user.id, role: "owner" });
    if (invitationId)
      await tx
        .update(schema.invitations)
        .set({ acceptedAt: new Date() })
        .where(eq(schema.invitations.id, invitationId));
  });
  return accountId;
}

/**
 * Nimmt eine Einladung für den Nutzer an: Es entsteht genau ein eigenes Konto (owner), ADR-0022.
 * Einen Mitglieder-Zweig gibt es nicht mehr.
 */
export async function applyInvitation(
  db: Db,
  inv: InvitationRow,
  user: { id: string; email: string; name: string },
  lang: Lang = "de",
): Promise<{ accountId: string }> {
  return { accountId: await createOwnAccount(db, user, lang, inv.id) };
}

/**
 * Legt nach der ersten Anmeldung das eigene Konto an (Owner) oder nimmt eine offene Einladung an.
 * Idempotent: hat der Nutzer schon ein Konto, passiert nichts.
 */
export async function provisionAccount(
  db: Db,
  user: { id: string; email: string; name: string },
): Promise<{ accountId: string }> {
  const r = await provisionAccountRestricted(db, user, true);
  if (!r) throw new Error("unreachable: allowOwnAccount");
  return r;
}

/**
 * Wie `provisionAccount`, aber mit `allowOwnAccount = false` entsteht ohne offene Einladung kein
 * Konto: Ergebnis `null` (geschlossene Registrierung).
 */
export async function provisionAccountRestricted(
  db: Db,
  user: { id: string; email: string; name: string },
  allowOwnAccount: boolean,
  /** Sprache eines neuen Kontos; bestehende Konten bleiben unverändert. */
  lang: Lang = "de",
): Promise<{ accountId: string } | null> {
  const [existing] = await db
    .select()
    .from(schema.accountMembers)
    .where(eq(schema.accountMembers.userId, user.id))
    .limit(1);
  if (existing) return { accountId: existing.accountId };

  const inv = await findOpenInvitation(db, user.email);
  if (inv) {
    const r = await applyInvitation(db, inv, user, lang);
    await audit(db, {
      accountId: r.accountId,
      actorUserId: user.id,
      action: "invitation.accepted",
      subjectType: "invitation",
      subjectId: inv.id,
      meta: { via: invitationVia.getStore() ?? "signup" },
    });
    return r;
  }
  if (!allowOwnAccount) return null;
  return { accountId: await createOwnAccount(db, user, lang) };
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
