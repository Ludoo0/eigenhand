import {
  ACCOUNT_LIMITS,
  CreateInvitationBody,
  IdParam,
  InvitationTokenParam,
  PatchMeBody,
  PatchMemberBody,
  ProblemCode,
  QUOTA_DEFAULTS,
  RATE_LIMITS,
  SessionIdParam,
  type Theme,
  UserIdParam,
} from "@gng/api-contract";
import { and, count, eq, gt, isNull, ne } from "drizzle-orm";
import { type Context, Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { newId } from "../db/ids.ts";
import { schema } from "../db/index.ts";
import { conflict, forbidden, notFound, ProblemError, quotaExceeded } from "../errors.ts";
import { iso, jsonBody, params } from "../http.ts";
import { clientIp, enforceRateLimit } from "../middleware/rate-limit.ts";
import {
  freshUntil,
  isAdminEmail,
  requireFreshAuth,
  requireMember,
  requireMemberLoose,
  requireOwner,
  requireSession,
} from "../middleware/session.ts";
import { inAccount } from "../scope.ts";
import {
  applyInvitation,
  bindInvitationEmail,
  findInvitationByToken,
  inviteLink,
  newInviteToken,
  sha256Hex,
} from "../services/accounts.ts";
import { audit } from "../services/audit.ts";
import { ipHint, shortDevice } from "../services/sessions.ts";
import { latestConsents } from "./privacy.ts";

const { user, tenantAccount, accountMembers, invitations, session } = schema;

export const MAX_MEMBERS = QUOTA_DEFAULTS.members;
export const DOCUMENT_QUOTA = QUOTA_DEFAULTS.documents;

export const meRoutes = new Hono<AppEnv>();

async function meBody(c: Context<AppEnv>) {
  const ctx = c.get("ctx");
  const [acc] = await c
    .get("deps")
    .db.select({ locale: tenantAccount.locale })
    .from(tenantAccount)
    .where(eq(tenantAccount.id, ctx.accountId));
  const [u] = await c
    .get("deps")
    .db.select({ theme: user.theme })
    .from(user)
    .where(eq(user.id, ctx.userId));
  const theme = u?.theme ?? "system";
  const fresh = freshUntil(ctx);
  return {
    userId: ctx.userId,
    email: ctx.email,
    displayName: ctx.name,
    locale: acc?.locale ?? "de-DE",
    theme: theme as Theme,
    accountId: ctx.accountId,
    role: ctx.role,
    consents: await latestConsents(c.get("deps").db, ctx.accountId),
    isAdmin: isAdminEmail(c, ctx.email),
    freshUntil: fresh ? iso(fresh) : null,
  };
}

meRoutes.get("/me", requireMemberLoose, async (c) => c.json(await meBody(c)));

meRoutes.patch("/me", requireMemberLoose, async (c) => {
  const body = await jsonBody(c, PatchMeBody);
  const { db } = c.get("deps");
  const ctx = c.get("ctx");
  if (body.displayName !== undefined || body.theme !== undefined)
    await db
      .update(user)
      .set({
        ...(body.displayName !== undefined && { name: body.displayName }),
        ...(body.theme !== undefined && { theme: body.theme }),
      })
      .where(eq(user.id, ctx.userId));
  if (body.locale !== undefined && ctx.role === "owner")
    await db
      .update(tenantAccount)
      .set({ locale: body.locale })
      .where(eq(tenantAccount.id, ctx.accountId));
  if (body.displayName !== undefined) c.set("ctx", { ...ctx, name: body.displayName });
  return c.json(await meBody(c));
});

// ---- Sessions (REQ-ACC-012)

meRoutes.get("/me/sessions", requireMemberLoose, async (c) => {
  const ctx = c.get("ctx");
  const rows = await c
    .get("deps")
    .db.select()
    .from(session)
    .where(and(eq(session.userId, ctx.userId), gt(session.expiresAt, new Date())))
    .orderBy(session.createdAt);
  return c.json({
    items: rows.map((s) => ({
      id: s.id,
      createdAt: iso(s.createdAt),
      expiresAt: iso(s.expiresAt),
      device: shortDevice(s.userAgent),
      ipHint: ipHint(s.ipAddress),
      current: s.id === ctx.sessionId,
    })),
  });
});

meRoutes.delete("/me/sessions", requireMemberLoose, async (c) => {
  const ctx = c.get("ctx");
  const { db } = c.get("deps");
  await db
    .delete(session)
    .where(
      and(
        eq(session.userId, ctx.userId),
        ...(ctx.sessionId ? [ne(session.id, ctx.sessionId)] : []),
      ),
    );
  await audit(db, {
    accountId: ctx.accountId,
    actorUserId: ctx.userId,
    action: "session.revoke_others",
    ip: clientIp(c),
  });
  return c.body(null, 204);
});

meRoutes.delete("/me/sessions/:id", requireMemberLoose, async (c) => {
  const { id } = params(c, SessionIdParam);
  const ctx = c.get("ctx");
  const { db } = c.get("deps");
  // Nur eigene Sessions: fremde IDs verhalten sich wie unbekannte (404).
  const res = await db
    .delete(session)
    .where(and(eq(session.id, id), eq(session.userId, ctx.userId)))
    .returning({ id: session.id });
  if (res.length === 0) throw notFound();
  await audit(db, {
    accountId: ctx.accountId,
    actorUserId: ctx.userId,
    action: "session.revoke",
    ip: clientIp(c),
  });
  return c.body(null, 204);
});

// ---- Konto, Mitglieder, Einladungen

const invitationOut = (i: typeof invitations.$inferSelect, link?: string) => ({
  id: i.id,
  // Link ohne feste Adresse: leer, solange er sich an niemanden gebunden hat.
  email: i.email === "" ? null : i.email,
  ...(link ? { link } : {}),
  role: i.role,
  kind: i.kind,
  expiresAt: iso(i.expiresAt),
  acceptedAt: i.acceptedAt ? iso(i.acceptedAt) : null,
});

const memberRows = (c: Context<AppEnv>, accountId: string) =>
  c
    .get("deps")
    .db.select({
      userId: user.id,
      email: user.email,
      displayName: user.name,
      role: accountMembers.role,
      createdAt: accountMembers.createdAt,
    })
    .from(accountMembers)
    .innerJoin(user, eq(user.id, accountMembers.userId))
    .where(eq(accountMembers.accountId, accountId))
    .orderBy(accountMembers.createdAt);

const memberOut = (m: Awaited<ReturnType<typeof memberRows>>[number]) => ({
  ...m,
  createdAt: iso(m.createdAt),
});

/** Gespeicherter Speicherverbrauch des Kontos (Exporte + Datenexporte), REQ-API-043. */
export async function storageUsed(
  db: AppEnv["Variables"]["deps"]["db"],
  accountId: string,
): Promise<number> {
  const a = await db
    .select({ size: schema.exports.sizeBytes })
    .from(schema.exports)
    .where(inAccount(schema.exports, accountId));
  const b = await db
    .select({ size: schema.dataExports.sizeBytes })
    .from(schema.dataExports)
    .where(inAccount(schema.dataExports, accountId));
  const c = await db
    .select({ size: schema.worksheets.sizeBytes })
    .from(schema.worksheets)
    .where(inAccount(schema.worksheets, accountId));
  return [...a, ...b, ...c].reduce((s, r) => s + (r.size ?? 0), 0);
}

meRoutes.get("/account", requireMemberLoose, async (c) => {
  const { db } = c.get("deps");
  const ctx = c.get("ctx");
  const [acc] = await db.select().from(tenantAccount).where(eq(tenantAccount.id, ctx.accountId));
  if (!acc) throw notFound();
  const members = await memberRows(c, ctx.accountId);
  const invs =
    ctx.role === "owner"
      ? await db
          .select()
          .from(invitations)
          .where(inAccount(invitations, ctx.accountId, isNull(invitations.acceptedAt)))
      : [];
  const [{ n: nProfiles } = { n: 0 }] = await db
    .select({ n: count() })
    .from(schema.profiles)
    .where(inAccount(schema.profiles, ctx.accountId));
  const [{ n: nDocs } = { n: 0 }] = await db
    .select({ n: count() })
    .from(schema.documents)
    .where(inAccount(schema.documents, ctx.accountId));
  return c.json({
    id: acc.id,
    name: acc.name,
    ownerUserId: acc.ownerUserId,
    locale: acc.locale,
    members: members.map(memberOut),
    invitations: invs.map((i) => invitationOut(i)),
    quota: {
      profiles: { used: nProfiles, limit: acc.quotaProfiles },
      documents: { used: nDocs, limit: DOCUMENT_QUOTA },
      storageBytes: { used: await storageUsed(db, ctx.accountId), limit: acc.quotaStorageBytes },
      members: { used: members.length, limit: MAX_MEMBERS },
    },
    deletionRequestedAt: acc.deletionRequestedAt ? iso(acc.deletionRequestedAt) : null,
    createdAt: iso(acc.createdAt),
  });
});

meRoutes.get("/account/members", requireMember, async (c) =>
  c.json({ items: (await memberRows(c, c.get("ctx").accountId)).map(memberOut) }),
);

/** Rolle ändern; `owner` überträgt die Inhaberschaft (genau ein Owner je Konto, REQ-ACC-003). */
meRoutes.patch(
  "/account/members/:userId",
  requireMember,
  requireOwner,
  requireFreshAuth,
  async (c) => {
    const { userId } = params(c, UserIdParam);
    const body = await jsonBody(c, PatchMemberBody);
    const ctx = c.get("ctx");
    const { db } = c.get("deps");
    const [target] = await db
      .select()
      .from(accountMembers)
      .where(and(eq(accountMembers.accountId, ctx.accountId), eq(accountMembers.userId, userId)));
    if (!target) throw notFound();
    if (body.role === "owner" && userId !== ctx.userId) {
      await db.transaction(async (tx) => {
        await tx
          .update(accountMembers)
          .set({ role: "member" })
          .where(
            and(eq(accountMembers.accountId, ctx.accountId), eq(accountMembers.userId, ctx.userId)),
          );
        await tx
          .update(accountMembers)
          .set({ role: "owner" })
          .where(
            and(eq(accountMembers.accountId, ctx.accountId), eq(accountMembers.userId, userId)),
          );
        await tx
          .update(tenantAccount)
          .set({ ownerUserId: userId })
          .where(eq(tenantAccount.id, ctx.accountId));
      });
      await audit(db, {
        accountId: ctx.accountId,
        actorUserId: ctx.userId,
        action: "member.owner_transferred",
        ip: clientIp(c),
      });
    } else if (body.role === "member" && target.role === "owner")
      // Es muss einen Owner geben: erst die Inhaberschaft übertragen.
      throw new ProblemError(
        422,
        ProblemCode.validationFailed,
        "Der Inhaber kann seine Rolle nur durch Übertragen der Inhaberschaft abgeben.",
      );
    const m = (await memberRows(c, ctx.accountId)).find((x) => x.userId === userId);
    if (!m) throw notFound();
    return c.json(memberOut(m));
  },
);

meRoutes.get("/account/invitations", requireMember, requireOwner, async (c) => {
  const rows = await c
    .get("deps")
    .db.select()
    .from(invitations)
    .where(inAccount(invitations, c.get("ctx").accountId))
    .orderBy(invitations.expiresAt);
  return c.json({ items: rows.map((i) => invitationOut(i)) });
});

meRoutes.post("/account/invitations", requireMember, requireOwner, async (c) => {
  const body = await jsonBody(c, CreateInvitationBody);
  const ctx = c.get("ctx");
  const { db, sendMail } = c.get("deps");
  // Ohne E-Mail: kopierbarer Einmal-Link, der sich an die erste Person bindet.
  const email = body.email?.toLowerCase() ?? null;
  const members = await memberRows(c, ctx.accountId);
  if (email && members.some((m) => m.email.toLowerCase() === email))
    throw conflict(ProblemCode.invitationAlreadyMember, "Diese Person ist schon Mitglied.");
  const open = await db
    .select({ id: invitations.id })
    .from(invitations)
    .where(
      inAccount(
        invitations,
        ctx.accountId,
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    );
  if (members.length + open.length >= MAX_MEMBERS)
    throw quotaExceeded(
      "members",
      members.length + open.length,
      MAX_MEMBERS,
      "Höchstens 4 Mitglieder pro Konto.",
    );

  const token = newInviteToken();
  const [row] = await db
    .insert(invitations)
    .values({
      id: newId(),
      accountId: ctx.accountId,
      kind: "member",
      invitedByUserId: ctx.userId,
      email: email ?? "",
      emailLocked: email !== null,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + ACCOUNT_LIMITS.invitationTtlDays * 86_400_000),
    })
    .returning();
  if (!row) throw new Error("insert failed");
  const link = inviteLink(token);
  if (email)
    await sendMail(
      email,
      "Einladung",
      `Du wurdest eingeladen. Link (${ACCOUNT_LIMITS.invitationTtlDays} Tage gültig):\n\n${link}\n`,
    );
  await audit(db, {
    accountId: ctx.accountId,
    actorUserId: ctx.userId,
    action: "invitation.created",
    subjectType: "invitation",
    subjectId: row.id,
    ip: clientIp(c),
  });
  return c.json(invitationOut(row, email ? undefined : link), 201);
});

/** Öffentliche Kurzinfo zu einem Einladungs-Token (Annahme-Seite vor der Anmeldung). */
meRoutes.get("/invitations/:token", async (c) => {
  const { token } = params(c, InvitationTokenParam);
  enforceRateLimit(c, RATE_LIMITS.invitationLookupPerIp, clientIp(c));
  const { db } = c.get("deps");
  const inv = await findInvitationByToken(db, token);
  if (!inv || inv.acceptedAt || inv.expiresAt < new Date())
    throw new ProblemError(
      404,
      ProblemCode.invitationInvalid,
      "Einladung ungültig oder abgelaufen.",
    );
  let accountName: string | null = null;
  if (inv.accountId) {
    const [acc] = await db
      .select({ name: tenantAccount.name })
      .from(tenantAccount)
      .where(eq(tenantAccount.id, inv.accountId));
    accountName = acc?.name ?? null;
  }
  return c.json({
    kind: inv.kind,
    accountName,
    email: inv.emailLocked ? inv.email : null,
    expiresAt: iso(inv.expiresAt),
  });
});

meRoutes.delete("/account/invitations/:id", requireMember, requireOwner, async (c) => {
  const { id } = params(c, IdParam);
  const ctx = c.get("ctx");
  const res = await c
    .get("deps")
    .db.delete(invitations)
    .where(inAccount(invitations, ctx.accountId, eq(invitations.id, id)))
    .returning({ id: invitations.id });
  if (res.length === 0) throw notFound();
  return c.body(null, 204);
});

meRoutes.post("/invitations/:token/accept", requireSession, async (c) => {
  const { token } = params(c, InvitationTokenParam);
  const u = c.get("user");
  const { db } = c.get("deps");
  const [inv] = await db
    .select()
    .from(invitations)
    .where(eq(invitations.tokenHash, sha256Hex(token)));
  const invalid = () =>
    new ProblemError(404, ProblemCode.invitationInvalid, "Einladung ungültig oder abgelaufen.");
  if (!inv) throw invalid();
  const mail = u.email.toLowerCase();
  // Link ohne feste Adresse: bindet sich an die erste Person, die ihn einlöst.
  if (inv.email !== mail && !inv.emailLocked && !inv.acceptedAt && inv.expiresAt >= new Date()) {
    if (!(await bindInvitationEmail(db, inv.id, mail))) throw invalid();
    inv.email = mail;
  }
  if (inv.email !== mail) throw invalid();
  const existing = await db
    .select()
    .from(accountMembers)
    .where(eq(accountMembers.userId, u.userId));
  if (inv.acceptedAt) {
    // Idempotent: Beim ersten Login tritt die Person automatisch bei und verbraucht das Token.
    // Öffnet sie danach den Link, ist das ein Erfolg, solange die Mitgliedschaft besteht.
    const mine = inv.accountId
      ? existing.find((m) => m.accountId === inv.accountId)
      : existing.find((m) => m.role === "owner");
    if (!mine) throw invalid();
    return c.json({ accountId: mine.accountId, role: mine.role });
  }
  if (inv.expiresAt < new Date()) throw invalid();
  if (inv.accountId && existing.some((m) => m.accountId === inv.accountId))
    return c.json({
      accountId: inv.accountId,
      role: existing.find((m) => m.accountId === inv.accountId)?.role,
    });
  if (existing.length > 0)
    throw conflict(ProblemCode.invitationAlreadyMember, "Bereits Mitglied eines Kontos.");
  const r = await applyInvitation(db, inv, { id: u.userId, email: u.email, name: u.name });
  if (r === "full")
    throw quotaExceeded("members", MAX_MEMBERS, MAX_MEMBERS, "Das Konto hat schon 4 Mitglieder.");
  await audit(db, {
    accountId: r.accountId,
    actorUserId: u.userId,
    action: "invitation.accepted",
    subjectType: "invitation",
    subjectId: inv.id,
    ip: clientIp(c),
  });
  return c.json({ accountId: r.accountId, role: r.role });
});

meRoutes.delete(
  "/account/members/:userId",
  requireMember,
  requireOwner,
  requireFreshAuth,
  async (c) => {
    const { userId } = params(c, UserIdParam);
    const ctx = c.get("ctx");
    if (userId === ctx.userId) throw forbidden("Der Inhaber kann sich nicht selbst entfernen.");
    const { db } = c.get("deps");
    const res = await db
      .delete(accountMembers)
      .where(and(eq(accountMembers.accountId, ctx.accountId), eq(accountMembers.userId, userId)))
      .returning({ u: accountMembers.userId });
    if (res.length === 0) throw notFound();
    // Entferntes Mitglied verliert sofort alle Sessions.
    await db.delete(session).where(eq(session.userId, userId));
    await audit(db, {
      accountId: ctx.accountId,
      actorUserId: ctx.userId,
      action: "member.removed",
      ip: clientIp(c),
    });
    return c.body(null, 204);
  },
);
