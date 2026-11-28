import { type DataCrypto, sealObject } from "@gng/api/crypto";
import { type Db, schema } from "@gng/api/db";
import { inAccount } from "@gng/api/scope";
import { runExport } from "@gng/api/services/export-pipeline";
import { loadLibrary } from "@gng/api/services/library";
import { loadWorksheetPdf } from "@gng/api/services/worksheets";
import type { Storage } from "@gng/api/storage";
import { DocumentLayout } from "@gng/api-contract";
import { and, asc, eq, lt } from "drizzle-orm";

const { exports: ex, documents, pages, profiles } = schema;

const WARNING_CODE: Record<string, string> = {
  missing_glyph: "missing_glyph",
  overflow: "overflow",
  word_too_long: "overflow",
  unsupported_tex: "math_unsupported",
  math_unsupported: "math_unsupported",
  fallback_font: "fallback_font",
  field_overflow: "field_overflow",
};

/** Engine-Warnungen als Datensatz-Felder (Spec 06): gedeckelt, Meldung ≤ 300 Zeichen. */
export function toExportWarnings(
  warnings: readonly { code: string; message: string }[],
): { code: string; message: string; pageIndex: number | null }[] {
  const out: { code: string; message: string; pageIndex: number | null }[] = [];
  for (const w of warnings) {
    const code = WARNING_CODE[w.code];
    if (code) out.push({ code, message: w.message.slice(0, 300), pageIndex: null });
    if (out.length >= 50) break;
  }
  return out;
}

export interface ExportJobData {
  exportId: string;
  accountId: string;
}

/**
 * Export-Job (Spec 06 §2): neu rendern, Hintergründe, `.goodnotes`, Validierung, sonst PDF-Fallback,
 * nach MinIO, Export-Datensatz aktualisieren. Bei Fehlern `failed` und Fehler weiterwerfen.
 */
export async function handleExport(
  deps: { db: Db; storage: Storage; dataCrypto: DataCrypto; goodnotesEnabled: boolean },
  data: ExportJobData,
): Promise<{
  exportId: string;
  warnings: number;
  overflow: number;
  layoutNotes: { ignored: string[]; adjusted: string[] };
}> {
  const { db, storage } = deps;
  const { accountId, exportId } = data;
  const where = inAccount(ex, accountId, eq(ex.id, exportId));
  try {
    const [e] = await db.select().from(ex).where(where);
    if (!e) throw new Error(`export ${exportId} nicht gefunden`);
    await db.update(ex).set({ status: "running" }).where(where);

    // Revisions-Snapshot (bei Alt-Datensätzen ohne Snapshot: aktueller Stand).
    let snap = e.snapshot;
    if (!snap) {
      const [doc] = await db
        .select()
        .from(documents)
        .where(inAccount(documents, accountId, eq(documents.id, e.documentId)));
      if (!doc) throw new Error("Dokument nicht gefunden");
      const [profile] = await db
        .select()
        .from(profiles)
        .where(inAccount(profiles, accountId, eq(profiles.id, doc.profileId)));
      if (!profile) throw new Error("Profil nicht gefunden");
      const ps = await db
        .select()
        .from(pages)
        .where(inAccount(pages, accountId, eq(pages.documentId, doc.id)))
        .orderBy(asc(pages.position));
      snap = {
        title: doc.title,
        source: doc.source,
        pen: doc.pen,
        renderParams: profile.renderParams,
        layout: DocumentLayout.parse(doc.layout ?? {}),
        pages: ps.map((p) => ({ format: p.format, background: p.background })),
      };
    }
    const library = await loadLibrary(deps, accountId, e.libraryId);

    const out = await runExport({
      exportId,
      title: snap.title,
      source: snap.source,
      seed: e.seed,
      pen: snap.pen,
      renderParams: snap.renderParams,
      layout: DocumentLayout.parse(snap.layout ?? {}),
      pages: snap.pages,
      fieldTexts: snap.fieldTexts,
      fieldOptions: snap.fieldOptions,
      fields: snap.fields?.map((f) => ({
        id: f.id,
        pageIndex: f.pageIndex,
        kind: f.kind,
        rect: f.rect,
        linePitchMm: f.linePitchMm,
        order: f.order,
      })),
      loadWorksheet: (worksheetId) =>
        loadWorksheetPdf({ db, storage, dataCrypto: deps.dataCrypto }, accountId, worksheetId),
      library,
      requestedFormat: e.requestedFormat,
      goodnotesEnabled: deps.goodnotesEnabled,
    });

    const key = `exports/${accountId}/${exportId}/${out.filename}`;
    // Die Datei wurde in runExport bereits geprüft (ADR-0006); abgelegt wird nur das Chiffrat (ADR-0017).
    await storage.put(
      key,
      await sealObject(deps.dataCrypto, accountId, key, out.bytes),
      "application/octet-stream",
    );
    await db
      .update(ex)
      .set({
        status: "ready",
        format: out.format,
        fallbackReason: out.fallbackReason,
        writerProfile: out.writerProfile,
        storageKey: key,
        sizeBytes: out.bytes.length,
        warnings: out.exportWarnings,
        fieldOverflows: out.fieldOverflows,
        overflow: out.overflow.length > 0 || out.fieldOverflows.length > 0,
      })
      .where(where);
    return {
      exportId,
      warnings: out.warnings.length,
      overflow: out.overflow.length,
      layoutNotes: out.layoutNotes,
    };
  } catch (err) {
    await db.update(ex).set({ status: "failed" }).where(where);
    throw err;
  }
}

/** Abgelaufene Exporte löschen (Datei weg, Status expired). */
export async function cleanupExports(deps: { db: Db; storage: Storage }): Promise<number> {
  const { db, storage } = deps;
  const rows = await db
    .select()
    .from(ex)
    .where(and(eq(ex.status, "ready"), lt(ex.expiresAt, new Date())));
  for (const r of rows) {
    if (r.storageKey) await storage.remove(r.storageKey).catch(() => {});
    await db.update(ex).set({ status: "expired", storageKey: null }).where(eq(ex.id, r.id));
  }
  return rows.length;
}
