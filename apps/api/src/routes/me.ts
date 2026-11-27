import {
  ConsentBody,
  CreateInvitationBody,
  IdParam,
  PatchMeBody,
  ProblemCode,
  type Theme,
} from "@gng/api-contract";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { newId } from "../db/ids.ts";
import { schema } from "../db/index.ts";
import { appOrigins, env } from "../env.ts";
import { conflict, forbidden, notFound, ProblemError } from "../errors.ts";
import { iso, jsonBody, params } from "../http.ts";
import { requireMember, requireOwner, requireSession } from "../middleware/session.ts";
import { inAccount } from "../scope.ts";
import { sha256Hex } from "../services/accounts.ts";

const { user, tenantAccount, accountMembers, consents, invitations } = schema;

export const MAX_MEMBERS = 4;
export const DOCUMENT_QUOTA = 500;
const INVITE_DAYS = 7;

export const meRoutes = new Hono<AppEnv>();

async function latestConsents(c: Context<AppEnv>, accountId: string) {
  const rows = await c
    .get("deps")
    .db.select()
    .from(consents)
    .where(inAccount(consents, accountId))
    .orderBy(desc(consents.createdAt));
  const seen = new Set<string>();
  const out = [];
  for (const r of rows) {
    const k = `${r.kind}|${r.profileId ?? ""}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      kind: r.kind,
      version: r.version,
      granted: r.granted,
      profileId: r.profileId,
      createdAt: iso(r.createdAt),
    });
  }
  return out;
}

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
  return {
    userId: ctx.userId,
    email: ctx.email,
    displayName: ctx.name,
    locale: acc?.locale ?? "de-DE",
    theme: theme as Theme,
    accountId: ctx.accountId,
    role: ctx.role,
    consents: await latestConsents(c, ctx.accountId),
  };
}

meRoutes.get("/me", requireMember, async (c) => c.json(await meBody(c)));

meRoutes.patch("/me", requireMember, async (c) => {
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

meRoutes.get("/account", requireMember, async (c) => {
  const { db } = c.get("deps");
  const ctx = c.get("ctx");
  const [acc] = await db.select().from(tenantAccount).where(eq(tenantAccount.id, ctx.accountId));
  if (!acc) throw notFound();
  const members = await db
    .select({
      userId: user.id,
      email: user.email,
      displayName: user.name,
      role: accountMembers.role,
      createdAt: accountMembers.createdAt,
    })
    .from(accountMembers)
    .innerJoin(user, eq(user.id, accountMembers.userId))
    .where(eq(accountMembers.accountId, ctx.accountId));
  const invs = await db
    .select()
    .from(invitations)
    .where(inAccount(invitations, ctx.accountId, isNull(invitations.acceptedAt)));
  const [{ n: nProfiles } = { n: 0 }] = await db
    .select({ n: count() })
    .from(schema.profiles)
    .where(inAccount(schema.profiles, ctx.accountId));
  const [{ n: nDocs } = { n: 0 }] = await db
    .select({ n: count() })
    .from(schema.documents)
    .where(inAccount(schema.documents, ctx.accountId));
  const storage = await db
    .select({ size: schema.exports.sizeBytes })
    .from(schema.exports)
    .where(inAccount(schema.exports, ctx.accountId));
  return c.json({
    id: acc.id,
    name: acc.name,
    ownerUserId: acc.ownerUserId,
    locale: acc.locale,
    members: members.map((m) => ({ ...m, createdAt: iso(m.createdAt) })),
    invitations: invs.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      expiresAt: iso(i.expiresAt),
      acceptedAt: i.acceptedAt ? iso(i.acceptedAt) : null,
    })),
    quota: {
      profiles: { used: nProfiles, limit: acc.quotaProfiles },
      documents: { used: nDocs, limit: DOCUMENT_QUOTA },
      storageBytes: {
        used: storage.reduce((a, r) => a + (r.size ?? 0), 0),
        limit: acc.quotaStorageBytes,
      },
    },
    deletionRequestedAt: acc.deletionRequestedAt ? iso(acc.deletionRequestedAt) : null,
    createdAt: iso(acc.createdAt),
  });
});

// ---- Einwilligungen

const consentOut = (r: typeof consents.$inferSelect) => ({
  id: r.id,
  kind: r.kind,
  version: r.version,
  granted: r.granted,
  profileId: r.profileId,
  grantedByUserId: r.grantedByUserId,
  createdAt: iso(r.createdAt),
});

meRoutes.get("/account/consents", requireMember, async (c) => {
  const rows = await c
    .get("deps")
    .db.select()
    .from(consents)
    .where(inAccount(consents, c.get("ctx").accountId))
    .orderBy(desc(consents.createdAt));
  return c.json({ items: rows.map(consentOut) });
});

meRoutes.post("/account/consents", requireMember, requireOwner, async (c) => {
  const body = await jsonBody(c, ConsentBody);
  const ctx = c.get("ctx");
  const { db } = c.get("deps");
  if (body.profileId) {
    const [p] = await db
      .select({ id: schema.profiles.id })
      .from(schema.profiles)
      .where(inAccount(schema.profiles, ctx.accountId, eq(schema.profiles.id, body.profileId)));
    if (!p) throw notFound("Profil nicht gefunden.");
  }
  const [row] = await db
    .insert(consents)
    .values({
      id: newId(),
      accountId: ctx.accountId,
      profileId: body.profileId ?? null,
      kind: body.kind,
      version: body.version,
      granted: body.granted,
      grantedByUserId: ctx.userId,
    })
    .returning();
  if (!row) throw new Error("insert failed");
  return c.json(consentOut(row), 201);
});

// ---- Einladungen und Mitglieder (Kern in Phase 1, Härtung/UI in Phase 4)

meRoutes.post("/account/invitations", requireMember, requireOwner, async (c) => {
  const body = await jsonBody(c, CreateInvitationBody);
  const ctx = c.get("ctx");
  const { db, sendMail } = c.get("deps");
  const email = body.email.toLowerCase();
  const [{ n } = { n: 0 }] = await db
    .select({ n: count() })
    .from(accountMembers)
    .where(eq(accountMembers.accountId, ctx.accountId));
  if (n >= MAX_MEMBERS)
    throw new ProblemError(422, ProblemCode.quotaExceeded, "Höchstens 4 Mitglieder pro Konto.");

  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
  const [row] = await db
    .insert(invitations)
    .values({
      id: newId(),
      accountId: ctx.accountId,
      email,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
    })
    .returning();
  if (!row) throw new Error("insert failed");
  await sendMail(
    email,
    "Einladung",
    `Du wurdest eingeladen. Link (7 Tage gültig):\n\n${appOrigins(env)[0]}/invite/${token}\n`,
  );
  return c.json(
    {
      id: row.id,
      email: row.email,
      role: row.role,
      expiresAt: iso(row.expiresAt),
      acceptedAt: null,
    },
    201,
  );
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
  const { token } = params(c, z.object({ token: z.string().min(16).max(256) }));
  const u = c.get("user");
  const { db } = c.get("deps");
  const [inv] = await db
    .select()
    .from(invitations)
    .where(and(eq(invitations.tokenHash, sha256Hex(token)), isNull(invitations.acceptedAt)));
  if (!inv || inv.expiresAt < new Date() || inv.email !== u.email.toLowerCase())
    throw new ProblemError(
      404,
      ProblemCode.invitationInvalid,
      "Einladung ungültig oder abgelaufen.",
    );
  const existing = await db
    .select()
    .from(accountMembers)
    .where(eq(accountMembers.userId, u.userId));
  if (existing.some((m) => m.accountId === inv.accountId))
    return c.json({ accountId: inv.accountId });
  if (existing.length > 0)
    throw conflict(ProblemCode.invitationAlreadyMember, "Bereits Mitglied eines Kontos.");
  await db.transaction(async (tx) => {
    await tx
      .insert(accountMembers)
      .values({ accountId: inv.accountId, userId: u.userId, role: "member" });
    await tx.update(invitations).set({ acceptedAt: new Date() }).where(eq(invitations.id, inv.id));
  });
  return c.json({ accountId: inv.accountId });
});

meRoutes.delete("/account/members/:userId", requireMember, requireOwner, async (c) => {
  const { userId } = params(c, z.object({ userId: z.string().min(1) }));
  const ctx = c.get("ctx");
  if (userId === ctx.userId) throw forbidden("Der Inhaber kann sich nicht selbst entfernen.");
  const res = await c
    .get("deps")
    .db.delete(accountMembers)
    .where(and(eq(accountMembers.accountId, ctx.accountId), eq(accountMembers.userId, userId)))
    .returning({ u: accountMembers.userId });
  if (res.length === 0) throw notFound();
  return c.body(null, 204);
});
