import {
  CreateExportBody,
  DocumentLayout,
  type ExportWarning,
  IdParam,
  ProblemCode,
  RATE_LIMITS,
} from "@gng/api-contract";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { openObject } from "../crypto/index.ts";
import { newId } from "../db/ids.ts";
import { schema } from "../db/index.ts";
import type { ExportSnapshot } from "../db/schema.ts";
import { env } from "../env.ts";
import { notFound, ProblemError, quotaExceeded } from "../errors.ts";
import { iso, jsonBody, params } from "../http.ts";
import { rateLimitPerAccount } from "../middleware/rate-limit.ts";
import { requireMember } from "../middleware/session.ts";
import { inAccount } from "../scope.ts";
import { getDocumentOr404 } from "../services/documents.ts";
import { enqueueJob } from "../services/jobs.ts";
import { getProfileOr404 } from "../services/profiles.ts";
import { snapshotFields } from "../services/worksheets.ts";
import { storageUsed } from "./me.ts";

const { exports: exportsTable, documents } = schema;

export const exportsRoutes = new Hono<AppEnv>();
exportsRoutes.use("/exports/*", requireMember);
exportsRoutes.use("/documents/:id/exports", requireMember);

export const exportOut = (e: typeof exportsTable.$inferSelect) => ({
  id: e.id,
  documentId: e.documentId,
  requestedFormat: e.requestedFormat,
  format: e.format as "goodnotes" | "pdf" | null,
  fallbackReason: e.fallbackReason,
  warnings: e.warnings.map((w) => ({
    code: w.code as ExportWarning["code"],
    message: w.message,
    pageIndex: w.pageIndex,
    ...(w.fieldId && { fieldId: w.fieldId }),
  })),
  ...(e.fieldOverflows.length > 0 && { fieldOverflows: e.fieldOverflows }),
  overflow: e.overflow,
  documentRevision: e.documentRevision,
  libraryId: e.libraryId,
  seed: e.seed,
  sizeBytes: e.sizeBytes,
  status: e.status,
  jobId: e.jobId,
  expiresAt: iso(e.expiresAt),
  createdAt: iso(e.createdAt),
});

/** Export starten: Datensatz + Job; der Worker rendert neu (gleicher Seed und Bibliothek, ADR-0008). */
exportsRoutes.post(
  "/documents/:id/exports",
  rateLimitPerAccount(RATE_LIMITS.exportsPerAccount),
  async (c) => {
    const { id } = params(c, IdParam);
    const body = await jsonBody(c, CreateExportBody);
    const deps = c.get("deps");
    const { accountId } = c.get("ctx");
    const doc = await getDocumentOr404(deps.db, accountId, id);
    const profile = await getProfileOr404(deps.db, accountId, doc.profileId);
    if (!profile.activeLibraryId)
      throw new ProblemError(
        422,
        ProblemCode.exportNoGlyphs,
        "Das Profil hat noch keine Glyphenbibliothek.",
      );

    // Kontingent Speicher (REQ-API-043)
    const [acc] = await deps.db
      .select({ q: schema.tenantAccount.quotaStorageBytes })
      .from(schema.tenantAccount)
      .where(eq(schema.tenantAccount.id, accountId));
    const used = await storageUsed(deps.db, accountId);
    if (acc && used >= acc.q)
      throw quotaExceeded("storageBytes", used, acc.q, "Speicher-Kontingent erreicht.");

    // Revisions-Snapshot: der Export rendert genau diesen Stand, nicht spätere Änderungen.
    const pageRows = await deps.db
      .select()
      .from(schema.pages)
      .where(inAccount(schema.pages, accountId, eq(schema.pages.documentId, id)))
      .orderBy(asc(schema.pages.position));
    const snapshot: ExportSnapshot = {
      title: doc.title,
      source: doc.source,
      pen: doc.pen,
      renderParams: profile.renderParams,
      layout: DocumentLayout.parse(doc.layout ?? {}),
      pages: pageRows.map((p) => ({ format: p.format, background: p.background })),
    };
    if (pageRows.some((p) => p.background.kind === "worksheet")) {
      snapshot.fieldTexts = doc.fieldTexts;
      snapshot.fieldOptions = doc.fieldOptions;
      snapshot.fields = await snapshotFields(
        deps.db,
        accountId,
        pageRows.map((p) => ({ position: p.position, background: p.background })),
      );
    }

    const exportId = newId();
    const [row] = await deps.db
      .insert(exportsTable)
      .values({
        documentRevision: doc.revision,
        snapshot,
        id: exportId,
        accountId,
        documentId: id,
        requestedFormat: body.format,
        libraryId: profile.activeLibraryId,
        seed: doc.seed,
        expiresAt: new Date(Date.now() + env.EXPORT_TTL_DAYS * 86_400_000),
      })
      .returning();
    if (!row) throw new Error("insert failed");
    await deps.db
      .update(documents)
      .set({ libraryId: profile.activeLibraryId })
      .where(inAccount(documents, accountId, eq(documents.id, id)));
    const job = await enqueueJob(deps, {
      accountId,
      kind: "export",
      subjectType: "export",
      subjectId: exportId,
      data: { exportId },
    });
    await deps.db
      .update(exportsTable)
      .set({ jobId: job.id })
      .where(inAccount(exportsTable, accountId, eq(exportsTable.id, exportId)));
    return c.json({ export: exportOut({ ...row, jobId: job.id }), job }, 202);
  },
);

async function getExportOr404(deps: AppEnv["Variables"]["deps"], accountId: string, id: string) {
  const [e] = await deps.db
    .select()
    .from(exportsTable)
    .where(inAccount(exportsTable, accountId, eq(exportsTable.id, id)));
  if (!e) throw notFound("Export nicht gefunden.");
  return e;
}

exportsRoutes.get("/exports/:id", async (c) => {
  const { id } = params(c, IdParam);
  const e = await getExportOr404(c.get("deps"), c.get("ctx").accountId, id);
  return c.json(exportOut(e));
});

/** Download als Stream mit korrekten Headern (Spec 06, REQ-EXP-080). */
exportsRoutes.get("/exports/:id/file", async (c) => {
  const { id } = params(c, IdParam);
  const deps = c.get("deps");
  const e = await getExportOr404(deps, c.get("ctx").accountId, id);
  if (e.status === "expired" || (e.status === "ready" && e.expiresAt < new Date()))
    throw new ProblemError(410, ProblemCode.exportExpired, "Der Export ist abgelaufen.");
  if (e.status !== "ready" || !e.storageKey)
    throw new ProblemError(409, ProblemCode.exportNotReady, "Der Export ist noch nicht fertig.");
  const ext = e.format === "pdf" ? "pdf" : "goodnotes";
  const filename = e.storageKey.split("/").pop() ?? `export.${ext}`;
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  // Ablage ist verschlüsselt (ADR-0017): im Speicher entschlüsseln, Altobjekte kommen unverändert.
  const bytes = await openObject(
    deps.dataCrypto,
    e.accountId,
    e.storageKey,
    await deps.storage.get(e.storageKey),
  );
  return new Response(bytes as BodyInit, {
    headers: {
      "content-type": ext === "pdf" ? "application/pdf" : "application/octet-stream",
      "content-disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "content-length": String(bytes.length),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-request-id": c.get("requestId"),
    },
  });
});
