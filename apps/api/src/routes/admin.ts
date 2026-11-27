/**
 * Instanz-Admin (ADMIN_EMAILS, REQ-ACC-007, ADR-0009): Konten und Nutzer verwalten, Einladungslinks,
 * Sperren, Abmelden erzwingen, Löschung mit Karenzzeit, Einmal-Code zum Anmelden.
 * Jede Aktion schreibt einen Audit-Eintrag (actor = Admin). Destruktives verlangt frische Anmeldung.
 */
import {
  ACCOUNT_LIMITS,
  AdminSignOutBody,
  CreateAdminInvitationBody,
  DeletionBody,
  IdParam,
  ProblemCode,
  QUOTA_DEFAULTS,
} from "@gng/api-contract";
import { and, count, desc, eq, gt, inArray, isNull, max, sql, sum } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { newId } from "../db/ids.ts";
import { schema } from "../db/index.ts";
import { env } from "../env.ts";
import { conflict, notFound, ProblemError, quotaExceeded } from "../errors.ts";
import { iso, jsonBody, params } from "../http.ts";
import { clientIp } from "../middleware/rate-limit.ts";
import { assertFreshAuth, requireAdmin } from "../middleware/session.ts";
import { inviteLink, newInviteToken, sha256Hex } from "../services/accounts.ts";
import { audit } from "../services/audit.ts";
import { formatLoginCode, issueLoginCode } from "../services/login-codes.ts";

const {
  tenantAccount,
  user,
  accountMembers,
  invitations,
  session,
  passkey,
  profiles,
  documents,
  exports: ex,
  dataExports,
  auditLog,
} = schema;

export const adminRoutes = new Hono<AppEnv>();
adminRoutes.use("/admin/*", requireAdmin);

const TextId = z.object({ id: z.string().min(1) });

const selfAction = () =>
  new ProblemError(
    403,
    ProblemCode.adminSelfAction,
    "Diese Aktion ist für das eigene Konto bzw. den eigenen Zugang nicht möglich.",
  );

// ---- Konten

adminRoutes.get("/admin/accounts", async (c) => {
  const { db } = c.get("deps");
  const rows = await db
    .select({
      id: tenantAccount.id,
      name: tenantAccount.name,
      ownerEmail: user.email,
      disabledAt: tenantAccount.disabledAt,
      deletionRequestedAt: tenantAccount.deletionRequestedAt,
      createdAt: tenantAccount.createdAt,
    })
    .from(tenantAccount)
    .innerJoin(user, eq(user.id, tenantAccount.ownerUserId))
    .orderBy(tenantAccount.createdAt);
  const grouped = async (q: Promise<{ accountId: string; n: number | string | null }[]>) =>
    new Map((await q).map((r) => [r.accountId, Number(r.n ?? 0)]));
  const members = await grouped(
    db
      .select({ accountId: accountMembers.accountId, n: count() })
      .from(accountMembers)
      .groupBy(accountMembers.accountId),
  );
  const nProfiles = await grouped(
    db
      .select({ accountId: profiles.accountId, n: count() })
      .from(profiles)
      .groupBy(profiles.accountId),
  );
  const nDocs = await grouped(
    db
      .select({ accountId: documents.accountId, n: count() })
      .from(documents)
      .groupBy(documents.accountId),
  );
  const expBytes = await grouped(
    db
      .select({ accountId: ex.accountId, n: sum(ex.sizeBytes) })
      .from(ex)
      .groupBy(ex.accountId),
  );
  const dataBytes = await grouped(
    db
      .select({ accountId: dataExports.accountId, n: sum(dataExports.sizeBytes) })
      .from(dataExports)
      .groupBy(dataExports.accountId),
  );
  return c.json({
    items: rows.map((r) => ({
      id: r.id,
      name: r.name,
      ownerEmail: r.ownerEmail,
      memberCount: members.get(r.id) ?? 0,
      profileCount: nProfiles.get(r.id) ?? 0,
      documentCount: nDocs.get(r.id) ?? 0,
      storageBytes: (expBytes.get(r.id) ?? 0) + (dataBytes.get(r.id) ?? 0),
      disabledAt: r.disabledAt ? iso(r.disabledAt) : null,
      deletionRequestedAt: r.deletionRequestedAt ? iso(r.deletionRequestedAt) : null,
      createdAt: iso(r.createdAt),
    })),
  });
});

const memberIdsOf = async (c: Context<AppEnv>, accountId: string): Promise<string[]> =>
  (
    await c
      .get("deps")
      .db.select({ id: accountMembers.userId })
      .from(accountMembers)
      .where(eq(accountMembers.accountId, accountId))
  ).map((m) => m.id);

async function setAccountDisabled(c: Context<AppEnv>, disabled: boolean) {
  const { id } = params(c, IdParam);
  const admin = c.get("user");
  const { db } = c.get("deps");
  const [acc] = await db.select().from(tenantAccount).where(eq(tenantAccount.id, id));
  if (!acc) throw notFound();
  const memberIds = await memberIdsOf(c, id);
  if (disabled && memberIds.includes(admin.userId)) throw selfAction();
  await db
    .update(tenantAccount)
    .set({ disabledAt: disabled ? new Date() : null })
    .where(eq(tenantAccount.id, id));
  // Sperre wirkt sofort: laufende Sessions enden.
  if (disabled && memberIds.length > 0)
    await db.delete(session).where(inArray(session.userId, memberIds));
  await audit(db, {
    accountId: id,
    actorUserId: admin.userId,
    action: disabled ? "admin.account_disabled" : "admin.account_enabled",
    ip: clientIp(c),
  });
  return c.body(null, 204);
}

adminRoutes.post("/admin/accounts/:id/disable", (c) => setAccountDisabled(c, true));
adminRoutes.post("/admin/accounts/:id/enable", (c) => setAccountDisabled(c, false));

/** Löschung mit Karenzzeit (wie beim Owner, REQ-ACC-041); der Worker löscht nach Ablauf endgültig. */
adminRoutes.post("/admin/accounts/:id/deletion", async (c) => {
  const { id } = params(c, IdParam);
  const body = await jsonBody(c, DeletionBody);
  const admin = c.get("user");
  assertFreshAuth(admin);
  const { db, sendMail } = c.get("deps");
  const [acc] = await db.select().from(tenantAccount).where(eq(tenantAccount.id, id));
  if (!acc) throw notFound();
  const memberIds = await memberIdsOf(c, id);
  if (memberIds.includes(admin.userId)) throw selfAction();
  if (acc.deletionRequestedAt)
    throw new ProblemError(409, ProblemCode.deletionPending, "Die Löschung ist bereits beantragt.");
  if (body.confirmName.trim().toLowerCase() !== acc.name.trim().toLowerCase())
    throw new ProblemError(400, ProblemCode.validationFailed, "Der Kontoname stimmt nicht.", {
      errors: [{ path: "confirmName", message: "Entspricht nicht dem Kontonamen." }],
    });
  const now = new Date();
  await db.update(tenantAccount).set({ deletionRequestedAt: now }).where(eq(tenantAccount.id, id));
  if (memberIds.length > 0) await db.delete(session).where(inArray(session.userId, memberIds));
  await audit(db, {
    accountId: id,
    actorUserId: admin.userId,
    action: "admin.account_deletion_requested",
    ip: clientIp(c),
  });
  const effectiveAt = new Date(now.getTime() + ACCOUNT_LIMITS.deletionGraceDays * 86_400_000);
  const [owner] = await db
    .select({ email: user.email })
    .from(user)
    .where(eq(user.id, acc.ownerUserId));
  if (owner)
    await sendMail(
      owner.email,
      "Löschung deines Kontos beantragt",
      `Dein Konto wird am ${iso(effectiveAt).slice(0, 10)} endgültig gelöscht.\nBis dahin kannst du dich anmelden und die Löschung in den Einstellungen zurücknehmen.\n`,
    ).catch((err) => console.error("deletion mail failed", String(err)));
  return c.json({ requestedAt: iso(now), effectiveAt: iso(effectiveAt) }, 202);
});

adminRoutes.delete("/admin/accounts/:id/deletion", async (c) => {
  const { id } = params(c, IdParam);
  const { db } = c.get("deps");
  const res = await db
    .update(tenantAccount)
    .set({ deletionRequestedAt: null })
    .where(and(eq(tenantAccount.id, id), sql`${tenantAccount.deletionRequestedAt} is not null`))
    .returning({ id: tenantAccount.id });
  if (res.length === 0) throw notFound();
  await audit(db, {
    accountId: id,
    actorUserId: c.get("user").userId,
    action: "admin.account_deletion_cancelled",
    ip: clientIp(c),
  });
  return c.body(null, 204);
});

// ---- Nutzer

adminRoutes.get("/admin/users", async (c) => {
  const { db } = c.get("deps");
  const users = await db.select().from(user).orderBy(user.createdAt);
  const memberships = await db
    .select({
      userId: accountMembers.userId,
      accountId: accountMembers.accountId,
      accountName: tenantAccount.name,
      role: accountMembers.role,
    })
    .from(accountMembers)
    .innerJoin(tenantAccount, eq(tenantAccount.id, accountMembers.accountId));
  const passkeys = await db
    .select({ userId: passkey.userId, n: count() })
    .from(passkey)
    .groupBy(passkey.userId);
  const sessions = await db
    .select({ userId: session.userId, n: count() })
    .from(session)
    .where(gt(session.expiresAt, new Date()))
    .groupBy(session.userId);
  const logins = await db
    .select({ userId: auditLog.actorUserId, at: max(auditLog.createdAt) })
    .from(auditLog)
    .where(eq(auditLog.action, "auth.login"))
    .groupBy(auditLog.actorUserId);
  const pk = new Map(passkeys.map((r) => [r.userId, r.n]));
  const se = new Map(sessions.map((r) => [r.userId, r.n]));
  const lg = new Map(logins.map((r) => [r.userId, r.at]));
  return c.json({
    items: users.map((u) => ({
      id: u.id,
      email: u.email,
      displayName: u.name,
      accounts: memberships
        .filter((m) => m.userId === u.id)
        .map(({ accountId, accountName, role }) => ({ accountId, accountName, role })),
      passkeyCount: pk.get(u.id) ?? 0,
      activeSessions: se.get(u.id) ?? 0,
      lastLoginAt: lg.get(u.id) ? iso(lg.get(u.id) as Date) : null,
      disabledAt: u.disabledAt ? iso(u.disabledAt) : null,
      createdAt: iso(u.createdAt),
    })),
  });
});

/** Zielnutzer laden; der Admin selbst ist für Sperren, Abmelden und Codes ausgeschlossen. */
async function targetUser(c: Context<AppEnv>) {
  const { id } = params(c, TextId);
  if (id === c.get("user").userId) throw selfAction();
  const [u] = await c.get("deps").db.select().from(user).where(eq(user.id, id));
  if (!u) throw notFound();
  return u;
}

const accountIdOfUser = async (c: Context<AppEnv>, userId: string) =>
  (
    await c
      .get("deps")
      .db.select({ a: accountMembers.accountId })
      .from(accountMembers)
      .where(eq(accountMembers.userId, userId))
      .limit(1)
  )[0]?.a ?? null;

async function setUserDisabled(c: Context<AppEnv>, disabled: boolean) {
  const u = await targetUser(c);
  const { db } = c.get("deps");
  await db
    .update(user)
    .set({ disabledAt: disabled ? new Date() : null })
    .where(eq(user.id, u.id));
  if (disabled) await db.delete(session).where(eq(session.userId, u.id));
  await audit(db, {
    accountId: await accountIdOfUser(c, u.id),
    actorUserId: c.get("user").userId,
    action: disabled ? "admin.user_disabled" : "admin.user_enabled",
    subjectType: "user",
    meta: { userId: u.id },
    ip: clientIp(c),
  });
  return c.body(null, 204);
}

adminRoutes.post("/admin/users/:id/disable", (c) => setUserDisabled(c, true));
adminRoutes.post("/admin/users/:id/enable", (c) => setUserDisabled(c, false));

/** Abmelden erzwingen; mit `resetPasskeys` zusätzlich alle Passkeys löschen (frische Anmeldung nötig). */
adminRoutes.post("/admin/users/:id/sign-out", async (c) => {
  const body = await jsonBody(c, AdminSignOutBody);
  const admin = c.get("user");
  if (body.resetPasskeys) assertFreshAuth(admin);
  const u = await targetUser(c);
  const { db } = c.get("deps");
  await db.delete(session).where(eq(session.userId, u.id));
  let removedPasskeys = 0;
  if (body.resetPasskeys)
    removedPasskeys = (
      await db.delete(passkey).where(eq(passkey.userId, u.id)).returning({ id: passkey.id })
    ).length;
  await audit(db, {
    accountId: await accountIdOfUser(c, u.id),
    actorUserId: admin.userId,
    action: body.resetPasskeys ? "admin.user_signed_out_passkeys_reset" : "admin.user_signed_out",
    subjectType: "user",
    meta: { userId: u.id, removedPasskeys },
    ip: clientIp(c),
  });
  return c.body(null, 204);
});

/**
 * Einmal-Code und Link zum Anmelden (15 Minuten, einmal einlösbar). Klartext nur in dieser Antwort;
 * die Sitzung nach dem Einlösen ist nicht „frisch“ (siehe login-code-plugin.ts).
 */
adminRoutes.post("/admin/users/:id/login-code", async (c) => {
  const admin = c.get("user");
  assertFreshAuth(admin);
  const u = await targetUser(c);
  const { db } = c.get("deps");
  if (u.disabledAt)
    throw new ProblemError(403, ProblemCode.accountDisabled, "Dieser Zugang ist gesperrt.");
  const { code, expiresAt } = await issueLoginCode(db, env.BETTER_AUTH_SECRET, u.id, admin.userId);
  await audit(db, {
    accountId: await accountIdOfUser(c, u.id),
    actorUserId: admin.userId,
    action: "admin.login_code_issued",
    subjectType: "user",
    meta: { userId: u.id },
    ip: clientIp(c),
  });
  c.header("cache-control", "no-store");
  const origin = new URL(inviteLink("x")).origin;
  return c.json(
    {
      code: formatLoginCode(code),
      link: `${origin}/login?code=${code}`,
      expiresAt: iso(expiresAt),
    },
    201,
  );
});

// ---- Einladungen

type InvRow = typeof invitations.$inferSelect;

const adminInvitationOut = (
  i: InvRow,
  accountName: string | null,
  invitedByEmail: string | null,
  link?: string,
) => ({
  id: i.id,
  kind: i.kind,
  email: i.email === "" ? null : i.email,
  accountId: i.accountId,
  accountName,
  invitedByEmail,
  expiresAt: iso(i.expiresAt),
  acceptedAt: i.acceptedAt ? iso(i.acceptedAt) : null,
  ...(link ? { link } : {}),
});

/** Alle offenen Einladungen: Admin-Links und Owner-Einladungen. */
adminRoutes.get("/admin/invitations", async (c) => {
  const { db } = c.get("deps");
  const rows = await db
    .select({
      inv: invitations,
      accountName: tenantAccount.name,
      invitedByEmail: user.email,
    })
    .from(invitations)
    .leftJoin(tenantAccount, eq(tenantAccount.id, invitations.accountId))
    .leftJoin(user, eq(user.id, invitations.invitedByUserId))
    .where(and(isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())))
    .orderBy(desc(invitations.createdAt));
  return c.json({
    items: rows.map((r) => adminInvitationOut(r.inv, r.accountName, r.invitedByEmail)),
  });
});

/**
 * Einmal-Link (7 Tage) für ein neues Konto (Owner) oder als Mitglied in einem bestehenden Konto.
 * Mit E-Mail gilt er nur für diese Adresse und wird (außer `sendMail: false`) auch per Mail verschickt.
 */
adminRoutes.post("/admin/invitations", async (c) => {
  const body = await jsonBody(c, CreateAdminInvitationBody);
  const admin = c.get("user");
  const { db, sendMail } = c.get("deps");
  const email = body.email?.toLowerCase() ?? null;
  const accountId = body.accountId ?? null;
  let accountName: string | null = null;

  if (accountId) {
    const [acc] = await db.select().from(tenantAccount).where(eq(tenantAccount.id, accountId));
    if (!acc) throw notFound("Konto nicht gefunden.");
    accountName = acc.name;
    const [{ n: members } = { n: 0 }] = await db
      .select({ n: count() })
      .from(accountMembers)
      .where(eq(accountMembers.accountId, accountId));
    const [{ n: open } = { n: 0 }] = await db
      .select({ n: count() })
      .from(invitations)
      .where(
        and(
          eq(invitations.accountId, accountId),
          isNull(invitations.acceptedAt),
          gt(invitations.expiresAt, new Date()),
        ),
      );
    if (members + open >= QUOTA_DEFAULTS.members)
      throw quotaExceeded(
        "members",
        members + open,
        QUOTA_DEFAULTS.members,
        "Höchstens 4 Mitglieder pro Konto.",
      );
    if (email) {
      const [already] = await db
        .select({ id: user.id })
        .from(user)
        .innerJoin(accountMembers, eq(accountMembers.userId, user.id))
        .where(and(eq(user.email, email), eq(accountMembers.accountId, accountId)))
        .limit(1);
      if (already)
        throw conflict(ProblemCode.invitationAlreadyMember, "Diese Person ist schon Mitglied.");
    }
  } else if (email) {
    const [existing] = await db
      .select({ id: user.id })
      .from(user)
      .innerJoin(accountMembers, eq(accountMembers.userId, user.id))
      .where(eq(user.email, email))
      .limit(1);
    if (existing)
      throw conflict(ProblemCode.invitationAlreadyMember, "Diese Person hat schon ein Konto.");
  }
  if (email)
    // Alte offene Einladungen derselben Adresse für dasselbe Ziel ersetzen.
    await db
      .delete(invitations)
      .where(
        and(
          eq(invitations.email, email),
          accountId ? eq(invitations.accountId, accountId) : eq(invitations.kind, "account"),
          isNull(invitations.acceptedAt),
        ),
      );

  const token = newInviteToken();
  const [row] = await db
    .insert(invitations)
    .values({
      id: newId(),
      accountId,
      kind: accountId ? "member" : "account",
      invitedByUserId: admin.userId,
      email: email ?? "",
      emailLocked: email !== null,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + ACCOUNT_LIMITS.invitationTtlDays * 86_400_000),
    })
    .returning();
  if (!row) throw new Error("insert failed");
  const link = inviteLink(token);
  if (email && body.sendMail !== false)
    await sendMail(
      email,
      "Einladung",
      `Du wurdest eingeladen${accountId ? "" : ", ein Konto anzulegen"}. Link (${ACCOUNT_LIMITS.invitationTtlDays} Tage gültig):\n\n${link}\n`,
    );
  await audit(db, {
    accountId,
    actorUserId: admin.userId,
    action: "admin.account_invitation_created",
    subjectType: "invitation",
    subjectId: row.id,
    meta: { kind: row.kind, bound: email !== null },
    ip: clientIp(c),
  });
  c.header("cache-control", "no-store");
  return c.json(adminInvitationOut(row, accountName, admin.email, link), 201);
});

adminRoutes.delete("/admin/invitations/:id", async (c) => {
  const { id } = params(c, IdParam);
  const { db } = c.get("deps");
  const res = await db
    .delete(invitations)
    .where(and(eq(invitations.id, id), isNull(invitations.acceptedAt)))
    .returning({ id: invitations.id, accountId: invitations.accountId });
  const row = res[0];
  if (!row) throw notFound();
  await audit(db, {
    accountId: row.accountId,
    actorUserId: c.get("user").userId,
    action: "admin.invitation_revoked",
    subjectType: "invitation",
    subjectId: row.id,
    ip: clientIp(c),
  });
  return c.body(null, 204);
});
