/** Feldvorschläge einer Seite: Vektorpfad + (bei Bedarf) Rasterpfad, Merge, Lesereihenfolge. */
import { mergeSuggestions, orderFields } from "./merge.ts";
import { closePdf, getPage, loadPdf, pageSizeMm } from "./pdfjs.ts";
import { analyzeRaster } from "./raster.ts";
import { renderPageGray } from "./rasterize.ts";
import {
  type AnalyzeOptions,
  type PageAnalysis,
  type PageSnap,
  type RectMm,
  type SnapLine,
  throwIfAborted,
} from "./types.ts";
import { analyzeVector } from "./vector.ts";

/** Auflösung für die Freiflächensuche auf digitalen Seiten. */
const FREE_DPI = 100;

/** Anteil von `a`, der von `b` überdeckt wird (0..1). */
function overlapShare(a: RectMm, b: RectMm): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return a.w * a.h > 0 ? (ix * iy) / (a.w * a.h) : 0;
}

function mergeSnap(a: PageSnap, b: PageSnap): PageSnap {
  const lines: SnapLine[] = [...a.lines];
  for (const l of b.lines)
    if (!lines.some((o) => Math.abs(o.y - l.y) < 1 && o.x1 < l.x2 && l.x1 < o.x2)) lines.push(l);
  const boxes: RectMm[] = [...a.boxes];
  const near = (p: RectMm, q: RectMm) =>
    Math.abs(p.x - q.x) < 1.5 &&
    Math.abs(p.y - q.y) < 1.5 &&
    Math.abs(p.w - q.w) < 2 &&
    Math.abs(p.h - q.h) < 2;
  for (const r of b.boxes) if (!boxes.some((o) => near(o, r))) boxes.push(r);
  return { lines: lines.slice(0, 2000), boxes: boxes.slice(0, 2000) };
}

/** Feldvorschläge + Snap-Kandidaten einer Seite (Vektor- und Rasterpfad, gemergt, sortiert). */
export async function analyzePage(
  pdf: Uint8Array,
  pageIndex: number,
  opts: AnalyzeOptions = {},
): Promise<PageAnalysis> {
  const t0 = performance.now();
  throwIfAborted(opts.signal);
  const doc = await loadPdf(pdf);
  try {
    const page = await getPage(doc, pageIndex);
    const size = pageSizeMm(page);
    const vector = await analyzeVector(page, pageIndex);
    const t1 = performance.now();
    throwIfAborted(opts.signal);
    const mode = opts.raster ?? "auto";
    const useRaster =
      mode === "always" ||
      (mode === "auto" && !vector.hasVectorLines && (vector.hasImages || !vector.hasText));
    let rasterFields: PageAnalysis["fields"] = [];
    let snap = vector.snap;
    if (useRaster) {
      const dpi = opts.dpi ?? 200;
      const gray = await renderPageGray(doc, page, dpi);
      throwIfAborted(opts.signal);
      const pxPerMm = gray.width / size.widthMm;
      const raster = await analyzeRaster(gray, pxPerMm, pageIndex);
      rasterFields = raster.fields;
      snap = mergeSnap(vector.snap, raster.snap);
    } else if (mode === "auto" && vector.hasText) {
      // Digitale Seite: Freiflächen findet nur der Rasterpfad. Niedrige Auflösung, nur `free`,
      // Konfidenz < 0,5 (gestrichelt), nichts, was Vektorfelder überlappt.
      const gray = await renderPageGray(doc, page, FREE_DPI);
      throwIfAborted(opts.signal);
      const raster = await analyzeRaster(gray, gray.width / size.widthMm, pageIndex);
      rasterFields = raster.fields
        .filter((f) => f.kind === "free")
        .filter((f) => !vector.fields.some((v) => overlapShare(f.rect, v.rect) > 0.05))
        .map((f) => ({ ...f, confidence: Math.min(f.confidence, 0.4) }));
    }
    const t2 = performance.now();
    const fields = orderFields(mergeSuggestions(vector.fields, rasterFields, 0.6), 3);
    return {
      pageIndex,
      size,
      hasVectorLines: vector.hasVectorLines,
      fields,
      snap,
      timings: {
        totalMs: performance.now() - t0,
        vectorMs: t1 - t0,
        rasterMs: t2 - t1,
      },
    };
  } finally {
    await closePdf(doc);
  }
}
