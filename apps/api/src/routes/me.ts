import {
  InvitationTokenParam,
  PatchMeBody,
  ProblemCode,
  QUOTA_DEFAULTS,
  RATE_LIMITS,
  SessionIdParam,
  type Theme,
} from "@gng/api-contract";
import { and, count, eq, gt, ne } from "drizzle-orm";
import { type Context, Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { schema } from "../db/index.ts";
import { conflict, notFound, ProblemError } from "../errors.ts";
import { iso, jsonBody, params } from "../http.ts";
import { clientIp, enforceRateLimit } from "../middleware/rate-limit.ts";
import {
  freshUntil,
  isAdminEmail,
  requireMemberLoose,
  requireSession,
} from "../middleware/session.ts";
import { inAccount } from "../scope.ts";
import {
  applyInvitation,
  bindInvitationEmail,
  findInvitationByToken,
  sha256Hex,
} from "../services/accounts.ts";
import { audit } from "../services/audit.ts";
import { ipHint, shortDevice } from "../services/sessions.ts";
import { latestConsents } from "./privacy.ts";

const { user, tenantAccount, accountMembers, invitations, session } = schema;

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
  if (body.locale !== undefined)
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

// ---- Konto, Einladung annehmen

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
    locale: acc.locale,
    quota: {
      profiles: { used: nProfiles, limit: acc.quotaProfiles },
      documents: { used: nDocs, limit: DOCUMENT_QUOTA },
      storageBytes: { used: await storageUsed(db, ctx.accountId), limit: acc.quotaStorageBytes },
    },
    deletionRequestedAt: acc.deletionRequestedAt ? iso(acc.deletionRequestedAt) : null,
    createdAt: iso(acc.createdAt),
  });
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
  return c.json({
    email: inv.emailLocked ? inv.email : null,
    emailLocked: inv.emailLocked,
    expiresAt: iso(inv.expiresAt),
  });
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
  const [existing] = await db
    .select({ accountId: accountMembers.accountId })
    .from(accountMembers)
    .where(eq(accountMembers.userId, u.userId));
  if (inv.acceptedAt) {
    // Idempotent: Beim ersten Login legt die Person automatisch ihr Konto an und verbraucht das Token.
    // Öffnet sie danach den Link, ist das ein Erfolg, solange das Konto besteht.
    if (!existing) throw invalid();
    return c.json({ ok: true });
  }
  if (inv.expiresAt < new Date()) throw invalid();
  // Ein Nutzer hat genau ein Konto (ADR-0022): eine zweite Einladung ist nicht annehmbar.
  if (existing)
    throw conflict(ProblemCode.invitationAlreadyMember, "Diese Person hat schon ein Konto.");
  const r = await applyInvitation(db, inv, { id: u.userId, email: u.email, name: u.name });
  await audit(db, {
    accountId: r.accountId,
    actorUserId: u.userId,
    action: "invitation.accepted",
    subjectType: "invitation",
    subjectId: inv.id,
    ip: clientIp(c),
  });
  return c.json({ ok: true });
});
