/** Instanz-Admin (ADMIN_EMAILS, REQ-ACC-007, ADR-0009): Konten ansehen/sperren, Konto-Einladungen. */
import {
  ACCOUNT_LIMITS,
  CreateAccountInvitationBody,
  IdParam,
  ProblemCode,
} from "@gng/api-contract";
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { newId } from "../db/ids.ts";
import { schema } from "../db/index.ts";
import { appOrigins, env } from "../env.ts";
import { conflict, forbidden, notFound } from "../errors.ts";
import { iso, jsonBody, params } from "../http.ts";
import { clientIp } from "../middleware/rate-limit.ts";
import { requireAdmin } from "../middleware/session.ts";
import { newInviteToken, sha256Hex } from "../services/accounts.ts";
import { audit } from "../services/audit.ts";

const { tenantAccount, user, accountMembers, invitations, session } = schema;

export const adminRoutes = new Hono<AppEnv>();
adminRoutes.use("/admin/*", requireAdmin);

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
  const counts = await db
    .select({ accountId: accountMembers.accountId, n: count() })
    .from(accountMembers)
    .groupBy(accountMembers.accountId);
  const byAcc = new Map(counts.map((r) => [r.accountId, r.n]));
  return c.json({
    items: rows.map((r) => ({
      id: r.id,
      name: r.name,
      ownerEmail: r.ownerEmail,
      memberCount: byAcc.get(r.id) ?? 0,
      disabledAt: r.disabledAt ? iso(r.disabledAt) : null,
      deletionRequestedAt: r.deletionRequestedAt ? iso(r.deletionRequestedAt) : null,
      createdAt: iso(r.createdAt),
    })),
  });
});

/** Einladung für ein NEUES Konto; die Person legt es beim ersten Login an (kind = account). */
adminRoutes.post("/admin/invitations", async (c) => {
  const body = await jsonBody(c, CreateAccountInvitationBody);
  const admin = c.get("user");
  const { db, sendMail } = c.get("deps");
  const email = body.email.toLowerCase();
  const [existing] = await db
    .select({ id: user.id })
    .from(user)
    .innerJoin(accountMembers, eq(accountMembers.userId, user.id))
    .where(eq(user.email, email))
    .limit(1);
  if (existing)
    throw conflict(ProblemCode.invitationAlreadyMember, "Diese Person hat schon ein Konto.");
  // Alte offene Konto-Einladungen derselben Adresse ersetzen.
  await db
    .delete(invitations)
    .where(
      and(
        eq(invitations.email, email),
        eq(invitations.kind, "account"),
        isNull(invitations.acceptedAt),
      ),
    );
  const token = newInviteToken();
  const [row] = await db
    .insert(invitations)
    .values({
      id: newId(),
      accountId: null,
      kind: "account",
      invitedByUserId: admin.userId,
      email,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + ACCOUNT_LIMITS.invitationTtlDays * 86_400_000),
    })
    .returning();
  if (!row) throw new Error("insert failed");
  await sendMail(
    email,
    "Einladung",
    `Du wurdest eingeladen, ein Konto anzulegen. Link (${ACCOUNT_LIMITS.invitationTtlDays} Tage gültig):\n\n${appOrigins(env)[0]}/invitations/${token}\n`,
  );
  await audit(db, {
    actorUserId: admin.userId,
    action: "admin.account_invitation_created",
    subjectType: "invitation",
    subjectId: row.id,
    ip: clientIp(c),
  });
  return c.json(
    {
      id: row.id,
      email: row.email,
      role: row.role,
      kind: row.kind,
      expiresAt: iso(row.expiresAt),
      acceptedAt: null,
    },
    201,
  );
});

async function setDisabled(c: import("hono").Context<AppEnv>, disabled: boolean) {
  const { id } = params(c, IdParam);
  const admin = c.get("user");
  const { db } = c.get("deps");
  const [acc] = await db.select().from(tenantAccount).where(eq(tenantAccount.id, id));
  if (!acc) throw notFound();
  const memberIds = (
    await db
      .select({ id: accountMembers.userId })
      .from(accountMembers)
      .where(eq(accountMembers.accountId, id))
  ).map((m) => m.id);
  if (disabled && memberIds.includes(admin.userId))
    throw forbidden("Das eigene Konto kann nicht deaktiviert werden.");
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

adminRoutes.post("/admin/accounts/:id/disable", (c) => setDisabled(c, true));
adminRoutes.post("/admin/accounts/:id/enable", (c) => setDisabled(c, false));
