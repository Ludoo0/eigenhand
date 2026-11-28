/**
 * Arbeitsblatt-Jobs (ADR-0018): `worksheet.analyze` und `worksheet.rectify`.
 * Fremde Dateien werden nur hier geparst (nie in der API). Alle Objekte liegen verschlüsselt in MinIO.
 */
import type { DataCrypto } from "@gng/api/crypto";
import { type Db, schema } from "@gng/api/db";
import { newId } from "@gng/api/db/ids";
import type { PageMeta } from "@gng/api/schema";
import { inAccount } from "@gng/api/scope";
import {
  DEFAULT_RASTER_WIDTH,
  getSealed,
  normalizedPdfKey,
  PAGE_IMAGE_WIDTHS,
  pageImageKey,
  photoKey,
  putSealed,
  sniffKind,
  worksheetPrefix,
} from "@gng/api/services/worksheets";
import type { Storage } from "@gng/api/storage";
import { UPLOAD_LIMITS } from "@gng/api-contract";
import type { Corners, FieldSuggestion } from "@gng/worksheet";
import { asc, eq, inArray } from "drizzle-orm";
import type { WorksheetCv } from "../worksheet/cv.ts";

const { worksheets, worksheetFields } = schema;

/** Zeitlimit je Seite (Rasterung, Analyse, Entzerrung), ADR-0018. */
export const PAGE_TIMEOUT_MS = 60_000;

export interface WorksheetDeps {
  db: Db;
  storage: Storage;
  dataCrypto: DataCrypto;
  cv: WorksheetCv;
  /** Test-Hook: kürzeres Zeitlimit */
  pageTimeoutMs?: number;
}

export interface AnalyzeData {
  accountId: string;
  worksheetId: string;
}

export interface RectifyData extends AnalyzeData {
  pageIndex: number;
  corners: Corners;
  target?: "a4" | "a4_landscape" | "auto";
  scanLook?: boolean;
}

class TimeoutError extends Error {
  constructor(what: string, ms: number) {
    super(`${what}: Zeitlimit von ${Math.round(ms / 1000)} s überschritten`);
    this.name = "TimeoutError";
  }
}

async function withTimeout<T>(work: () => Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej(new TimeoutError(what, ms)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Kurze deutsche Meldung für `analysis_error` (ohne Dateiinhalte, höchstens 300 Zeichen). */
export function describeError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code;
  const name = (err as { name?: string } | null)?.name;
  const byCode: Record<string, string> = {
    unsupported_type: "Dieser Dateityp wird nicht unterstützt.",
    heic_unsupported: "HEIC wird nicht unterstützt. Bitte als JPEG hochladen.",
    pdf_invalid: "Das PDF ist beschädigt und lässt sich nicht lesen.",
    pdf_encrypted: "Das PDF ist verschlüsselt oder passwortgeschützt.",
    pdf_too_many_pages: `Das PDF hat mehr als ${UPLOAD_LIMITS.pdf.maxPages} Seiten.`,
    image_invalid: "Das Bild ist beschädigt und lässt sich nicht lesen.",
    image_too_large: "Das Bild hat zu viele Pixel.",
    page_out_of_range: "Die Seite gibt es nicht.",
  };
  if (name === "WorksheetError" && code && byCode[code]) return byCode[code] as string;
  if (name === "TimeoutError" || (name === "WorksheetAbortError" && code === "timeout"))
    return "Die Analyse hat zu lange gedauert (Zeitlimit je Seite 60 Sekunden).";
  if (name === "WorksheetAbortError") return "Die Analyse wurde abgebrochen.";
  return "Die Analyse ist fehlgeschlagen.";
}

type Suggestion = Pick<
  FieldSuggestion,
  "pageIndex" | "kind" | "rect" | "linePitchMm" | "confidence"
>;

type R = { x: number; y: number; w: number; h: number };

/** Intersection over Union zweier Rechtecke. */
function iou(a: R, b: R): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/** Lesereihenfolge: oben nach unten, links nach rechts; gleiche Zeile bei |Δy| <= tol (mm). */
function readingOrder<T extends { rect: { x: number; y: number } }>(items: T[], tol = 3): T[] {
  const byY = [...items].sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  const out: T[] = [];
  let row: T[] = [];
  let rowY = Number.NEGATIVE_INFINITY;
  for (const it of byY) {
    if (row.length > 0 && it.rect.y - rowY > tol) {
      out.push(...row.sort((a, b) => a.rect.x - b.rect.x));
      row = [];
    }
    if (row.length === 0) rowY = it.rect.y;
    row.push(it);
  }
  out.push(...row.sort((a, b) => a.rect.x - b.rect.x));
  return out;
}

/**
 * Ersetzt die erkannten, noch nicht bestätigten Felder der analysierten Seiten durch neue Vorschläge.
 * Manuelle und bestätigte Felder bleiben erhalten. Danach läuft die Lesereihenfolge (`order_index`)
 * über alle Seiten durch.
 */
export async function replaceDetectedFields(
  db: Db,
  accountId: string,
  worksheetId: string,
  analysed: Map<number, Suggestion[]>,
): Promise<number> {
  const pagesDone = [...analysed.keys()];
  return db.transaction(async (tx) => {
    if (pagesDone.length > 0)
      await tx.delete(worksheetFields).where(
        inAccount(
          worksheetFields,
          accountId,
          eq(worksheetFields.worksheetId, worksheetId),
          eq(worksheetFields.source, "detected"),
          // Abgelehnte Felder bleiben (Undo behält die ID); sie unterdrücken überdeckende neue Vorschläge.
          eq(worksheetFields.status, "suggested"),
          inArray(worksheetFields.pageIndex, pagesDone),
        ),
      );
    // Vorhandene (manuelle/bestätigte) Felder: neue Vorschläge, die sie überdecken, entfallen.
    const kept = await tx
      .select({ pageIndex: worksheetFields.pageIndex, rect: worksheetFields.rect })
      .from(worksheetFields)
      .where(inAccount(worksheetFields, accountId, eq(worksheetFields.worksheetId, worksheetId)));
    const fresh = new Map<string, number>(); // id -> Index im Vorschlag
    const rows: (typeof worksheetFields.$inferInsert)[] = [];
    for (const [pageIndex, list] of analysed)
      for (const [i, f] of list.entries()) {
        if (kept.some((k) => k.pageIndex === pageIndex && iou(k.rect, f.rect) > 0.5)) continue;
        const id = newId();
        fresh.set(id, i);
        rows.push({
          id,
          worksheetId,
          accountId,
          pageIndex,
          kind: f.kind,
          rect: f.rect,
          linePitchMm: f.linePitchMm,
          source: "detected",
          status: "suggested",
          confidence: f.confidence,
          orderIndex: 0,
        });
      }
    for (let i = 0; i < rows.length; i += 200)
      await tx.insert(worksheetFields).values(rows.slice(i, i + 200));

    const all = await tx
      .select()
      .from(worksheetFields)
      .where(inAccount(worksheetFields, accountId, eq(worksheetFields.worksheetId, worksheetId)))
      .orderBy(asc(worksheetFields.pageIndex), asc(worksheetFields.orderIndex));
    const pageNos = [...new Set(all.map((f) => f.pageIndex))].sort((a, b) => a - b);
    let n = 0;
    for (const p of pageNos) {
      const onPage = all.filter((f) => f.pageIndex === p);
      let ordered: typeof onPage;
      if (!analysed.has(p)) ordered = onPage;
      else if (onPage.every((f) => fresh.has(f.id)))
        ordered = [...onPage].sort((a, b) => (fresh.get(a.id) ?? 0) - (fresh.get(b.id) ?? 0));
      else ordered = readingOrder(onPage);
      for (const f of ordered) {
        if (f.orderIndex !== n || fresh.has(f.id))
          await tx
            .update(worksheetFields)
            .set({ orderIndex: n })
            .where(eq(worksheetFields.id, f.id));
        n++;
      }
    }
    return rows.length;
  });
}

/** Rastert (drei Breiten, WebP, verschlüsselt) und analysiert eine Seite. */
async function processPage(
  deps: WorksheetDeps,
  accountId: string,
  worksheetId: string,
  pdf: Uint8Array,
  pageIndex: number,
) {
  const { cv } = deps;
  return withTimeout(
    async () => {
      for (const w of PAGE_IMAGE_WIDTHS) {
        const img = await cv.rasterizePage(pdf, pageIndex, {
          widthPx: w,
          format: "webp",
          quality: 80,
        });
        await putSealed(
          deps,
          accountId,
          pageImageKey(accountId, worksheetId, pageIndex, w),
          img.bytes,
          "image/webp",
        );
      }
      return cv.analyzePage(pdf, pageIndex);
    },
    deps.pageTimeoutMs ?? PAGE_TIMEOUT_MS,
    `Seite ${pageIndex + 1}`,
  );
}

async function setStatus(
  db: Db,
  accountId: string,
  id: string,
  patch: Partial<typeof worksheets.$inferInsert>,
) {
  await db
    .update(worksheets)
    .set(patch)
    .where(inAccount(worksheets, accountId, eq(worksheets.id, id)));
}

async function loadRow(db: Db, accountId: string, id: string) {
  const [w] = await db
    .select()
    .from(worksheets)
    .where(inAccount(worksheets, accountId, eq(worksheets.id, id)));
  return w;
}

/** Analyse nach dem Upload: normalisieren, Seitenbilder, Feldvorschläge, Eckenvorschläge (Fotos). */
export async function handleWorksheetAnalyze(
  deps: WorksheetDeps,
  data: AnalyzeData,
): Promise<{ worksheetId: string; pages: number; fields: number }> {
  const { db, storage, cv } = deps;
  const { accountId, worksheetId } = data;
  const w = await loadRow(db, accountId, worksheetId);
  if (!w) return { worksheetId, pages: 0, fields: 0 }; // inzwischen gelöscht
  try {
    await setStatus(db, accountId, worksheetId, { analysisStatus: "running", analysisError: null });
    await cv.init();

    if (w.normalizedPdfKey && w.pagesMeta.length > 0) return reanalyze(deps, w);

    const prefix = `${worksheetPrefix(accountId, worksheetId)}quarantine/`;
    const keys = (await storage.list(prefix)).sort(
      (a, b) =>
        Number.parseInt(a.slice(prefix.length), 10) - Number.parseInt(b.slice(prefix.length), 10),
    );
    if (keys.length === 0) throw new Error("keine Quarantäne-Dateien");
    const blobs: Uint8Array[] = [];
    for (const k of keys) blobs.push(await getSealed(deps, accountId, k));
    const first = blobs[0] as Uint8Array;
    const kind = sniffKind(first);

    let pdf: Uint8Array;
    let sizes: { widthMm: number; heightMm: number }[];
    let photoKeys: (string | null)[];
    if (kind === "pdf") {
      const norm = await withTimeout(
        () => cv.normalizePdf(first, { maxPages: UPLOAD_LIMITS.pdf.maxPages }),
        deps.pageTimeoutMs ?? PAGE_TIMEOUT_MS,
        "PDF prüfen",
      );
      pdf = norm.pdf;
      sizes = norm.pages;
      photoKeys = norm.pages.map(() => null);
    } else {
      const norm = await withTimeout(
        () => cv.normalizePhotos(blobs, { maxPixels: UPLOAD_LIMITS.image.maxPixels }),
        (deps.pageTimeoutMs ?? PAGE_TIMEOUT_MS) * Math.max(1, blobs.length),
        "Fotos prüfen",
      );
      pdf = norm.pdf;
      sizes = norm.pages;
      photoKeys = [];
      for (const [i, p] of norm.photos.entries()) {
        const k = photoKey(accountId, worksheetId, i);
        await putSealed(deps, accountId, k, p.jpeg, "image/jpeg");
        photoKeys.push(k);
      }
    }
    const pdfKey = normalizedPdfKey(accountId, worksheetId);
    await putSealed(deps, accountId, pdfKey, pdf, "application/pdf");
    // Seitenzahl sofort aus dem normalisierten PDF übernehmen (der Upload setzt bei PDFs zunächst 0)
    await setStatus(db, accountId, worksheetId, {
      normalizedPdfKey: pdfKey,
      pageCount: sizes.length,
    });

    const metas: PageMeta[] = [];
    const analysed = new Map<number, Suggestion[]>();
    for (const [i, size] of sizes.entries()) {
      const a = await processPage(deps, accountId, worksheetId, pdf, i);
      const pk = photoKeys[i] ?? null;
      const meta: PageMeta = {
        widthMm: size.widthMm,
        heightMm: size.heightMm,
        rasterKey: pageImageKey(accountId, worksheetId, i, DEFAULT_RASTER_WIDTH),
        hasVectorLines: a.hasVectorLines,
        snap: a.snap,
      };
      if (pk) {
        meta.photoKey = pk;
        meta.isPhoto = true;
        const photo = await getSealed(deps, accountId, pk);
        const sug = await withTimeout(
          () => cv.suggestCorners(photo),
          deps.pageTimeoutMs ?? PAGE_TIMEOUT_MS,
          `Ecken Seite ${i + 1}`,
        );
        meta.suggestedCorners = { corners: [...sug.corners], confidence: sug.confidence };
      }
      metas.push(meta);
      analysed.set(i, a.fields);
    }
    const count = await replaceDetectedFields(db, accountId, worksheetId, analysed);
    if (!(await loadRow(db, accountId, worksheetId))) return { worksheetId, pages: 0, fields: 0 };
    await setStatus(db, accountId, worksheetId, {
      normalizedPdfKey: pdfKey,
      pageCount: metas.length,
      pagesMeta: metas,
      analysisStatus: "done",
      analysisError: null,
    });
    return { worksheetId, pages: metas.length, fields: count };
  } catch (err) {
    await setStatus(db, accountId, worksheetId, {
      analysisStatus: "failed",
      analysisError: describeError(err),
    }).catch(() => {});
    throw err;
  }
}

/** Erneute Analyse eines bereits normalisierten Blatts: Seitenbilder und Vorschläge neu, Ecken/Entzerrung bleiben. */
async function reanalyze(
  deps: WorksheetDeps,
  w: typeof worksheets.$inferSelect,
): Promise<{ worksheetId: string; pages: number; fields: number }> {
  const { db } = deps;
  const { accountId } = w;
  const pdf = await getSealed(deps, accountId, w.normalizedPdfKey as string);
  const analysed = new Map<number, Suggestion[]>();
  const metas: PageMeta[] = [];
  for (const [i, m] of w.pagesMeta.entries()) {
    const a = await processPage(deps, accountId, w.id, pdf, i);
    metas.push({ ...m, hasVectorLines: a.hasVectorLines, snap: a.snap });
    analysed.set(i, a.fields);
  }
  const count = await replaceDetectedFields(db, accountId, w.id, analysed);
  await setStatus(db, accountId, w.id, {
    pagesMeta: metas,
    analysisStatus: "done",
    analysisError: null,
  });
  return { worksheetId: w.id, pages: metas.length, fields: count };
}

/** Entzerren einer Foto-Seite: Seite neu aufbauen, Bilder neu erzeugen, erneut analysieren. */
export async function handleWorksheetRectify(
  deps: WorksheetDeps,
  data: RectifyData,
): Promise<{ worksheetId: string; pageIndex: number; fields: number }> {
  const { db, cv } = deps;
  const { accountId, worksheetId, pageIndex } = data;
  const w = await loadRow(db, accountId, worksheetId);
  if (!w) return { worksheetId, pageIndex, fields: 0 };
  const hadPages = w.pagesMeta.length > 0;
  try {
    await setStatus(db, accountId, worksheetId, { analysisStatus: "running", analysisError: null });
    await cv.init();
    const meta = w.pagesMeta[pageIndex];
    if (!meta?.photoKey)
      throw Object.assign(new Error("keine Foto-Seite"), {
        name: "WorksheetError",
        code: "page_out_of_range",
      });
    const prefix = worksheetPrefix(accountId, worksheetId);
    const rectKey = (n: number) => `${prefix}rectified/${n}.jpg`;
    const photo = await getSealed(deps, accountId, meta.photoKey);
    const rect = await withTimeout(
      () =>
        cv.rectify(photo, data.corners, {
          target: data.target ?? "a4",
          scanLook: data.scanLook ?? false,
        }),
      deps.pageTimeoutMs ?? PAGE_TIMEOUT_MS,
      "Entzerren",
    );
    await putSealed(deps, accountId, rectKey(pageIndex), rect.jpeg, "image/jpeg");

    // Bild-PDF aus allen Seiten neu aufbauen (entzerrte Version, sonst das gedrehte Original).
    const imagePages: { jpeg: Uint8Array; widthMm: number; heightMm: number }[] = [];
    for (const [i, m] of w.pagesMeta.entries()) {
      if (i === pageIndex) {
        imagePages.push({ jpeg: rect.jpeg, widthMm: rect.widthMm, heightMm: rect.heightMm });
        continue;
      }
      const src = m.rectified ? rectKey(i) : m.photoKey;
      if (!src) throw new Error(`Seite ${i + 1} ist kein Foto`);
      imagePages.push({
        jpeg: await getSealed(deps, accountId, src),
        widthMm: m.widthMm,
        heightMm: m.heightMm,
      });
    }
    const pdf = await cv.imagesToPdf(imagePages);
    const pdfKey = w.normalizedPdfKey ?? normalizedPdfKey(accountId, worksheetId);
    await putSealed(deps, accountId, pdfKey, pdf, "application/pdf");

    const a = await processPage(deps, accountId, worksheetId, pdf, pageIndex);
    const metas = w.pagesMeta.map((m, i) =>
      i === pageIndex
        ? {
            ...m,
            widthMm: rect.widthMm,
            heightMm: rect.heightMm,
            hasVectorLines: a.hasVectorLines,
            snap: a.snap,
            rectified: true,
          }
        : m,
    );
    const count = await replaceDetectedFields(
      db,
      accountId,
      worksheetId,
      new Map([[pageIndex, a.fields]]),
    );
    await setStatus(db, accountId, worksheetId, {
      normalizedPdfKey: pdfKey,
      pagesMeta: metas,
      analysisStatus: "done",
      analysisError: null,
    });
    return { worksheetId, pageIndex, fields: count };
  } catch (err) {
    // Das Blatt bleibt benutzbar, wenn es schon einmal analysiert war.
    await setStatus(db, accountId, worksheetId, {
      analysisStatus: hadPages ? "done" : "failed",
      analysisError: describeError(err),
    }).catch(() => {});
    throw err;
  }
}
