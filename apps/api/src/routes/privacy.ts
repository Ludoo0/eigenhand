/** Einwilligungen, Datenexport (Art. 15/20) und Kontolöschung (Art. 17), Spec 09 §4–5. */
import { ACCOUNT_LIMITS, ConsentBody, DeletionBody, ProblemCode } from "@gng/api-contract";
import { desc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { openObject } from "../crypto/index.ts";
import { newId } from "../db/ids.ts";
import { type Db, schema } from "../db/index.ts";
import { forbidden, notFound, ProblemError } from "../errors.ts";
import { iso, jsonBody } from "../http.ts";
import { clientIp } from "../middleware/rate-limit.ts";
import {
  assertFreshAuth,
  requireFreshAuth,
  requireMemberLoose,
  requireOwner,
} from "../middleware/session.ts";
import { inAccount } from "../scope.ts";
import { audit } from "../services/audit.ts";
import { currentConsentStatus, currentVersion, USER_LEVEL_KINDS } from "../services/consents.ts";
import { enqueueJob } from "../services/jobs.ts";
import { getProfileOr404 } from "./profiles.ts";

const { consents, tenantAccount, dataExports, session, accountMembers } = schema;

export const privacyRoutes = new Hono<AppEnv>();

/** Aktuellster Eintrag je Art und Profil. */
export async function latestConsents(db: Db, accountId: string) {
  const rows = await db
    .select()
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

const consentOut = (r: typeof consents.$inferSelect) => ({
  id: r.id,
  kind: r.kind,
  version: r.version,
  granted: r.granted,
  profileId: r.profileId,
  grantedByUserId: r.grantedByUserId,
  createdAt: iso(r.createdAt),
});

// Für alle Mitglieder (terms/privacy je Person); die Profil-Einträge sind kontoweit, der Owner verwaltet sie.
privacyRoutes.get("/account/consents/current", requireMemberLoose, async (c) => {
  const ctx = c.get("ctx");
  return c.json({ items: await currentConsentStatus(c.get("deps").db, ctx.accountId, ctx.userId) });
});

privacyRoutes.get("/account/consents", requireMemberLoose, async (c) => {
  const rows = await c
    .get("deps")
    .db.select()
    .from(consents)
    .where(inAccount(consents, c.get("ctx").accountId))
    .orderBy(desc(consents.createdAt));
  return c.json({ items: rows.map(consentOut) });
});

/**
 * Erteilen/Widerrufen. Nutzungsbedingungen und Datenschutz bestätigt jede Person selbst (auch Mitglieder);
 * profilbezogene Einwilligungen (Probenspeicherung, Verbesserung) nur der Owner: sie betreffen Daten des
 * ganzen Kontos und ihr Widerruf löscht Proben per Job (REQ-ACC-002/003, REQ-ACC-031). Ein Widerruf
 * verlangt frische Anmeldung (REQ-ACC-013).
 */
privacyRoutes.post("/account/consents", requireMemberLoose, async (c) => {
  const body = await jsonBody(c, ConsentBody);
  const ctx = c.get("ctx");
  const { db } = c.get("deps");
  const userLevel = (USER_LEVEL_KINDS as readonly string[]).includes(body.kind);
  if (!userLevel && ctx.role !== "owner") throw forbidden("Nur der Kontoinhaber darf das.");

  if (userLevel) {
    if (!body.granted)
      throw new ProblemError(
        422,
        ProblemCode.validationFailed,
        "Nutzungsbedingungen und Datenschutz lassen sich nur durch Löschen des Kontos widerrufen.",
      );
    if (body.version !== currentVersion(body.kind))
      throw new ProblemError(
        422,
        ProblemCode.validationFailed,
        "Diese Version ist nicht mehr aktuell. Bitte lade die Seite neu.",
      );
  } else {
    if (!body.profileId)
      throw new ProblemError(400, ProblemCode.validationFailed, "Ein Profil ist nötig.");
    if (!body.granted) assertFreshAuth(ctx);
  }
  if (body.profileId) await getProfileOr404(db, ctx.accountId, body.profileId);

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
  await audit(db, {
    accountId: ctx.accountId,
    actorUserId: ctx.userId,
    action: body.granted ? "consent.granted" : "consent.revoked",
    subjectType: "consent",
    subjectId: row.id,
    meta: { kind: body.kind, version: body.version },
    ip: clientIp(c),
  });
  if (!body.granted && body.kind === "handwriting_storage" && body.profileId)
    await enqueueJob(c.get("deps"), {
      accountId: ctx.accountId,
      kind: "profile.purge_samples",
      subjectType: "profile",
      subjectId: body.profileId,
      data: { profileId: body.profileId },
    });
  return c.json(consentOut(row), 201);
});

// ---- Datenexport

const dataExportOut = (r: typeof dataExports.$inferSelect) => {
  const now = new Date();
  const expired =
    r.status === "expired" ||
    (r.status === "ready" && !!r.downloadExpiresAt && r.downloadExpiresAt < now);
  return {
    id: r.id,
    status: expired ? ("expired" as const) : r.status,
    jobId: r.jobId,
    sizeBytes: r.sizeBytes,
    downloadExpiresAt: r.downloadExpiresAt ? iso(r.downloadExpiresAt) : null,
    deleteAt: r.deleteAt ? iso(r.deleteAt) : null,
    createdAt: iso(r.createdAt),
  };
};

/** Hängen gebliebene Jobs blockieren nicht ewig: nach 2 Stunden gilt ein Export als abgebrochen. */
const STALE_MS = 2 * 3_600_000;

async function latestDataExport(db: Db, accountId: string) {
  const [r] = await db
    .select()
    .from(dataExports)
    .where(inAccount(dataExports, accountId))
    .orderBy(desc(dataExports.createdAt))
    .limit(1);
  return r;
}

privacyRoutes.post(
  "/account/data-export",
  requireMemberLoose,
  requireOwner,
  requireFreshAuth,
  async (c) => {
    const ctx = c.get("ctx");
    const deps = c.get("deps");
    const last = await latestDataExport(deps.db, ctx.accountId);
    if (
      last &&
      (last.status === "queued" || last.status === "running") &&
      Date.now() - last.createdAt.getTime() < STALE_MS
    )
      throw new ProblemError(
        409,
        ProblemCode.dataExportInProgress,
        "Ein Datenexport läuft bereits.",
      );
    const id = newId();
    await deps.db.insert(dataExports).values({
      id,
      accountId: ctx.accountId,
      requestedByUserId: ctx.userId,
    });
    const job = await enqueueJob(deps, {
      accountId: ctx.accountId,
      kind: "account.export",
      subjectType: "data_export",
      subjectId: id,
      data: { dataExportId: id },
    });
    const [row] = await deps.db
      .update(dataExports)
      .set({ jobId: job.id })
      .where(inAccount(dataExports, ctx.accountId, eq(dataExports.id, id)))
      .returning();
    if (!row) throw new Error("update failed");
    await audit(deps.db, {
      accountId: ctx.accountId,
      actorUserId: ctx.userId,
      action: "data_export.requested",
      subjectType: "data_export",
      subjectId: id,
      ip: clientIp(c),
    });
    return c.json({ dataExport: dataExportOut(row), job }, 202);
  },
);

privacyRoutes.get("/account/data-export", requireMemberLoose, requireOwner, async (c) => {
  const r = await latestDataExport(c.get("deps").db, c.get("ctx").accountId);
  if (!r) throw notFound("Es gibt noch keinen Datenexport.");
  return c.json(dataExportOut(r));
});

privacyRoutes.get("/account/data-export/file", requireMemberLoose, requireOwner, async (c) => {
  const deps = c.get("deps");
  const r = await latestDataExport(deps.db, c.get("ctx").accountId);
  if (!r) throw notFound("Es gibt noch keinen Datenexport.");
  const out = dataExportOut(r);
  if (out.status === "expired")
    throw new ProblemError(410, ProblemCode.exportExpired, "Der Download-Link ist abgelaufen.");
  if (out.status !== "ready" || !r.storageKey)
    throw new ProblemError(
      409,
      ProblemCode.exportNotReady,
      "Der Datenexport ist noch nicht fertig.",
    );
  await audit(deps.db, {
    accountId: r.accountId,
    actorUserId: c.get("ctx").userId,
    action: "data_export.downloaded",
    subjectType: "data_export",
    subjectId: r.id,
    ip: clientIp(c),
  });
  const bytes = await openObject(
    deps.dataCrypto,
    r.accountId,
    r.storageKey,
    await deps.storage.get(r.storageKey),
  );
  return new Response(bytes as BodyInit, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="gng-datenexport.zip"',
      "content-length": String(bytes.length),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-request-id": c.get("requestId"),
    },
  });
});

// ---- Kontolöschung mit Karenzzeit (REQ-ACC-041)

const deletionOut = (requestedAt: Date) => ({
  requestedAt: iso(requestedAt),
  effectiveAt: iso(new Date(requestedAt.getTime() + ACCOUNT_LIMITS.deletionGraceDays * 86_400_000)),
});

privacyRoutes.get("/account/deletion", requireMemberLoose, requireOwner, async (c) => {
  const [acc] = await c
    .get("deps")
    .db.select({ at: tenantAccount.deletionRequestedAt })
    .from(tenantAccount)
    .where(eq(tenantAccount.id, c.get("ctx").accountId));
  return c.json({ deletion: acc?.at ? deletionOut(acc.at) : null });
});

privacyRoutes.post(
  "/account/deletion",
  requireMemberLoose,
  requireOwner,
  requireFreshAuth,
  async (c) => {
    const body = await jsonBody(c, DeletionBody);
    const ctx = c.get("ctx");
    const deps = c.get("deps");
    const [acc] = await deps.db
      .select()
      .from(tenantAccount)
      .where(eq(tenantAccount.id, ctx.accountId));
    if (!acc) throw notFound();
    if (acc.deletionRequestedAt)
      throw new ProblemError(
        409,
        ProblemCode.deletionPending,
        "Die Löschung ist bereits beantragt.",
      );
    if (body.confirmName.trim().toLowerCase() !== acc.name.trim().toLowerCase())
      throw new ProblemError(400, ProblemCode.validationFailed, "Der Kontoname stimmt nicht.", {
        errors: [{ path: "confirmName", message: "Entspricht nicht dem Kontonamen." }],
      });
    const now = new Date();
    await deps.db
      .update(tenantAccount)
      .set({ deletionRequestedAt: now })
      .where(eq(tenantAccount.id, ctx.accountId));
    // Sessions sofort beenden (REQ-ACC-041); zum Zurücknehmen meldet sich der Owner neu an.
    const memberIds = (
      await deps.db
        .select({ id: accountMembers.userId })
        .from(accountMembers)
        .where(eq(accountMembers.accountId, ctx.accountId))
    ).map((m) => m.id);
    await deps.db.delete(session).where(inArray(session.userId, memberIds));
    const d = deletionOut(now);
    await audit(deps.db, {
      accountId: ctx.accountId,
      actorUserId: ctx.userId,
      action: "account.deletion_requested",
      ip: clientIp(c),
    });
    // Keine Profilnamen oder Inhalte in der Mail (REQ-ACC-014).
    await deps
      .sendMail(
        ctx.email,
        "Löschung deines Kontos beantragt",
        `Dein Konto wird am ${d.effectiveAt.slice(0, 10)} endgültig gelöscht.\nBis dahin kannst du dich anmelden und die Löschung in den Einstellungen zurücknehmen.\n`,
      )
      .catch((err) => console.error("deletion mail failed", String(err)));
    return c.json(d, 202);
  },
);

privacyRoutes.delete("/account/deletion", requireMemberLoose, requireOwner, async (c) => {
  const ctx = c.get("ctx");
  const { db } = c.get("deps");
  const res = await db
    .update(tenantAccount)
    .set({ deletionRequestedAt: null })
    .where(eq(tenantAccount.id, ctx.accountId))
    .returning({ prev: tenantAccount.id });
  if (res.length === 0) throw notFound();
  await audit(db, {
    accountId: ctx.accountId,
    actorUserId: ctx.userId,
    action: "account.deletion_cancelled",
    ip: clientIp(c),
  });
  return c.body(null, 204);
});
