import { type Db, schema } from "@gng/api/db";
import { inAccount } from "@gng/api/scope";
import { runExport } from "@gng/api/services/export-pipeline";
import { loadLibrary } from "@gng/api/services/library";
import type { Storage } from "@gng/api/storage";
import { and, asc, eq, lt } from "drizzle-orm";

const { exports: ex, documents, pages, profiles } = schema;

export interface ExportJobData {
  exportId: string;
  accountId: string;
}

/**
 * Export-Job (Spec 06 §2): neu rendern, Hintergründe, `.goodnotes`, Validierung, sonst PDF-Fallback,
 * nach MinIO, Export-Datensatz aktualisieren. Bei Fehlern `failed` und Fehler weiterwerfen.
 */
export async function handleExport(
  deps: { db: Db; storage: Storage; goodnotesEnabled: boolean },
  data: ExportJobData,
): Promise<{ exportId: string; warnings: number; overflow: number }> {
  const { db, storage } = deps;
  const { accountId, exportId } = data;
  const where = inAccount(ex, accountId, eq(ex.id, exportId));
  try {
    const [e] = await db.select().from(ex).where(where);
    if (!e) throw new Error(`export ${exportId} nicht gefunden`);
    await db.update(ex).set({ status: "running" }).where(where);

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
    const library = await loadLibrary(db, accountId, e.libraryId);

    const out = await runExport({
      exportId,
      title: doc.title,
      source: doc.source,
      seed: e.seed,
      pen: doc.pen,
      renderParams: profile.renderParams,
      pages: ps.map((p) => ({ format: p.format, background: p.background })),
      library,
      requestedFormat: e.requestedFormat,
      goodnotesEnabled: deps.goodnotesEnabled,
    });

    const key = `exports/${accountId}/${exportId}/${out.filename}`;
    await storage.put(key, out.bytes, out.contentType);
    await db
      .update(ex)
      .set({
        status: "ready",
        format: out.format,
        fallbackReason: out.fallbackReason,
        writerProfile: out.writerProfile,
        storageKey: key,
        sizeBytes: out.bytes.length,
      })
      .where(where);
    return { exportId, warnings: out.warnings.length, overflow: out.overflow.length };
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
