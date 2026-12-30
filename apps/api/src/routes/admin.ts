/**
 * Instanz-Admin (ADMIN_EMAILS, REQ-ACC-007, ADR-0009, ADR-0022): Nutzer verwalten, Einladungslinks,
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
} from "@gng/api-contract";
import { and, count, desc, eq, gt, isNull, max, sql, sum } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { newId } from "../db/ids.ts";
import { schema } from "../db/index.ts";
import { appOrigins, env } from "../env.ts";
import { conflict, notFound, ProblemError } from "../errors.ts";
import { iso, jsonBody, params } from "../http.ts";
import { langOfAccount, requestLang } from "../lang.ts";
import { deletionRequestedMail, invitationMail } from "../mail/render.ts";
import { clientIp } from "../middleware/rate-limit.ts";
import { assertFreshAuth, requireAdmin } from "../middleware/session.ts";
import { disconnectAssistants } from "../oauth/tokens.ts";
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
  worksheets,
  auditLog,
} = schema;

export const adminRoutes = new Hono<AppEnv>();
adminRoutes.use("/admin/*", requireAdmin);

const TextId = z.object({ id: z.string().min(1) });

const selfAction = () =>
  new ProblemError(
    403,
    ProblemCode.adminSelfAction,
    "Diese Aktion ist für den eigenen Zugang nicht möglich.",
  );

// ---- Nutzer

adminRoutes.get("/admin/users", async (c) => {
  const { db } = c.get("deps");
  const users = await db.select().from(user).orderBy(user.createdAt);
  // Konto des Nutzers (1:1, ADR-0022) samt Löschantrag.
  const accounts = await db
    .select({
      userId: accountMembers.userId,
      accountId: accountMembers.accountId,
      deletionRequestedAt: tenantAccount.deletionRequestedAt,
    })
    .from(accountMembers)
    .innerJoin(tenantAccount, eq(tenantAccount.id, accountMembers.accountId));
  const grouped = async (q: Promise<{ accountId: string; n: number | string | null }[]>) =>
    new Map((await q).map((r) => [r.accountId, Number(r.n ?? 0)]));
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
  const wsBytes = await grouped(
    db
      .select({ accountId: worksheets.accountId, n: sum(worksheets.sizeBytes) })
      .from(worksheets)
      .groupBy(worksheets.accountId),
  );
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
  const acc = new Map(accounts.map((r) => [r.userId, r]));
  return c.json({
    items: users.map((u) => {
      const a = acc.get(u.id);
      const aid = a?.accountId ?? "";
      return {
        id: u.id,
        email: u.email,
        displayName: u.name,
        passkeyCount: pk.get(u.id) ?? 0,
        activeSessions: se.get(u.id) ?? 0,
        lastLoginAt: lg.get(u.id) ? iso(lg.get(u.id) as Date) : null,
        profileCount: nProfiles.get(aid) ?? 0,
        documentCount: nDocs.get(aid) ?? 0,
        storageBytes:
          (expBytes.get(aid) ?? 0) + (dataBytes.get(aid) ?? 0) + (wsBytes.get(aid) ?? 0),
        disabledAt: u.disabledAt ? iso(u.disabledAt) : null,
        deletionRequestedAt: a?.deletionRequestedAt ? iso(a.deletionRequestedAt) : null,
        createdAt: iso(u.createdAt),
      };
    }),
  });
});

/** Zielnutzer laden; der Admin selbst ist für Sperren, Abmelden, Löschen und Codes ausgeschlossen. */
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
  if (disabled) {
    await db.delete(session).where(eq(session.userId, u.id));
    await disconnectAssistants(db, u.id);
  }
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

/**
 * Löschung des Nutzers mit Karenzzeit (wie die eigene Löschung, REQ-ACC-041); der Worker löscht nach
 * Ablauf endgültig. Bestätigung mit der E-Mail-Adresse des Nutzers, frische Anmeldung nötig.
 */
adminRoutes.post("/admin/users/:id/deletion", async (c) => {
  const body = await jsonBody(c, DeletionBody);
  const admin = c.get("user");
  assertFreshAuth(admin);
  const u = await targetUser(c);
  const { db, sendMail } = c.get("deps");
  const accountId = await accountIdOfUser(c, u.id);
  if (!accountId) throw notFound();
  const [acc] = await db.select().from(tenantAccount).where(eq(tenantAccount.id, accountId));
  if (!acc) throw notFound();
  if (acc.deletionRequestedAt)
    throw new ProblemError(409, ProblemCode.deletionPending, "Die Löschung ist bereits beantragt.");
  if (body.confirmEmail.trim().toLowerCase() !== u.email.trim().toLowerCase())
    throw new ProblemError(400, ProblemCode.validationFailed, "Die E-Mail-Adresse stimmt nicht.", {
      errors: [
        { path: "confirmEmail", message: "Entspricht nicht der E-Mail-Adresse des Nutzers." },
      ],
    });
  const now = new Date();
  await db
    .update(tenantAccount)
    .set({ deletionRequestedAt: now })
    .where(eq(tenantAccount.id, accountId));
  await db.delete(session).where(eq(session.userId, u.id));
  await disconnectAssistants(db, u.id);
  await audit(db, {
    accountId,
    actorUserId: admin.userId,
    action: "admin.user_deletion_requested",
    subjectType: "user",
    meta: { userId: u.id },
    ip: clientIp(c),
  });
  const effectiveAt = new Date(now.getTime() + ACCOUNT_LIMITS.deletionGraceDays * 86_400_000);
  const delMail = deletionRequestedMail(
    { effectiveAt, settingsUrl: `${appOrigins(env)[0]}/settings` },
    await langOfAccount(db, accountId),
  );
  await sendMail(u.email, delMail.subject, delMail.text, delMail.html).catch((err) =>
    console.error("deletion mail failed", String(err)),
  );
  return c.json({ requestedAt: iso(now), effectiveAt: iso(effectiveAt) }, 202);
});

adminRoutes.delete("/admin/users/:id/deletion", async (c) => {
  const { id } = params(c, TextId);
  const { db } = c.get("deps");
  const accountId = await accountIdOfUser(c, id);
  if (!accountId) throw notFound();
  const res = await db
    .update(tenantAccount)
    .set({ deletionRequestedAt: null })
    .where(
      and(eq(tenantAccount.id, accountId), sql`${tenantAccount.deletionRequestedAt} is not null`),
    )
    .returning({ id: tenantAccount.id });
  if (res.length === 0) throw notFound();
  await audit(db, {
    accountId,
    actorUserId: c.get("user").userId,
    action: "admin.user_deletion_cancelled",
    subjectType: "user",
    meta: { userId: id },
    ip: clientIp(c),
  });
  return c.body(null, 204);
});

/** Abmelden erzwingen; mit `resetPasskeys` zusätzlich alle Passkeys löschen (frische Anmeldung nötig). */
adminRoutes.post("/admin/users/:id/sign-out", async (c) => {
  const body = await jsonBody(c, AdminSignOutBody);
  const admin = c.get("user");
  if (body.resetPasskeys) assertFreshAuth(admin);
  const u = await targetUser(c);
  const { db } = c.get("deps");
  await db.delete(session).where(eq(session.userId, u.id));
  // Auch verbundene KI-Assistenten verlieren den Zugriff (ADR-0026).
  await disconnectAssistants(db, u.id);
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

const adminInvitationOut = (i: InvRow, invitedByEmail: string | null, link?: string) => ({
  id: i.id,
  email: i.email === "" ? null : i.email,
  invitedByEmail,
  expiresAt: iso(i.expiresAt),
  acceptedAt: i.acceptedAt ? iso(i.acceptedAt) : null,
  ...(link ? { link } : {}),
});

/** Alle offenen Einladungen (Admin-Links für neue Nutzer, ADR-0022). */
adminRoutes.get("/admin/invitations", async (c) => {
  const { db } = c.get("deps");
  const rows = await db
    .select({ inv: invitations, invitedByEmail: user.email })
    .from(invitations)
    .leftJoin(user, eq(user.id, invitations.invitedByUserId))
    .where(and(isNull(invitations.acceptedAt), gt(invitations.expiresAt, new Date())))
    .orderBy(desc(invitations.createdAt));
  return c.json({ items: rows.map((r) => adminInvitationOut(r.inv, r.invitedByEmail)) });
});

/**
 * Einmal-Link (7 Tage) für einen neuen Nutzer mit eigenem Konto. Mit E-Mail gilt er nur für diese
 * Adresse und wird (außer `sendMail: false`) auch per Mail verschickt.
 */
adminRoutes.post("/admin/invitations", async (c) => {
  const body = await jsonBody(c, CreateAdminInvitationBody);
  const admin = c.get("user");
  const { db, sendMail } = c.get("deps");
  const email = body.email?.toLowerCase() ?? null;

  if (email) {
    const [existing] = await db
      .select({ id: user.id })
      .from(user)
      .innerJoin(accountMembers, eq(accountMembers.userId, user.id))
      .where(eq(user.email, email))
      .limit(1);
    if (existing)
      throw conflict(ProblemCode.invitationAlreadyMember, "Diese Person hat schon einen Zugang.");
    // Alte offene Einladungen derselben Adresse ersetzen.
    await db
      .delete(invitations)
      .where(and(eq(invitations.email, email), isNull(invitations.acceptedAt)));
  }

  const token = newInviteToken();
  const [row] = await db
    .insert(invitations)
    .values({
      id: newId(),
      accountId: null,
      kind: "account",
      invitedByUserId: admin.userId,
      email: email ?? "",
      emailLocked: email !== null,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + ACCOUNT_LIMITS.invitationTtlDays * 86_400_000),
    })
    .returning();
  if (!row) throw new Error("insert failed");
  const link = inviteLink(token);
  if (email && body.sendMail !== false) {
    const mail = invitationMail(
      { link, ttlDays: ACCOUNT_LIMITS.invitationTtlDays },
      body.lang ?? requestLang(c.req.raw.headers),
    );
    await sendMail(email, mail.subject, mail.text, mail.html);
  }
  await audit(db, {
    actorUserId: admin.userId,
    action: "admin.account_invitation_created",
    subjectType: "invitation",
    subjectId: row.id,
    meta: { bound: email !== null },
    ip: clientIp(c),
  });
  c.header("cache-control", "no-store");
  return c.json(adminInvitationOut(row, admin.email, link), 201);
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
