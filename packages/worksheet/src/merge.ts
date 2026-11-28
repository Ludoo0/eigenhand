import type { FieldSuggestion, RectMm } from "./types.ts";

/** Intersection over Union zweier Rechtecke (0..1). */
export function iou(a: RectMm, b: RectMm): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const inter = ix * iy;
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Vektor- und Rastervorschläge zusammenführen (REQ-PAP-020). IoU > `threshold` gilt als Duplikat:
 * Der Vektorvorschlag bleibt, seine Konfidenz steigt leicht (beide Pfade einig). Auch innerhalb eines
 * Pfades werden Duplikate entfernt (höhere Konfidenz gewinnt).
 */
export function mergeSuggestions(
  vector: readonly FieldSuggestion[],
  raster: readonly FieldSuggestion[],
  threshold = 0.6,
): FieldSuggestion[] {
  const out: FieldSuggestion[] = [];
  const add = (f: FieldSuggestion, boost: boolean): void => {
    const i = out.findIndex((o) => o.pageIndex === f.pageIndex && iou(o.rect, f.rect) > threshold);
    if (i < 0) {
      out.push({ ...f });
      return;
    }
    const o = out[i] as FieldSuggestion;
    if (boost && o.source !== f.source)
      o.confidence = Math.min(1, Math.max(o.confidence, f.confidence) + 0.05);
    else if (f.confidence > o.confidence && o.source === f.source) out[i] = { ...f };
  };
  for (const f of [...vector].sort((a, b) => b.confidence - a.confidence)) add(f, false);
  for (const f of [...raster].sort((a, b) => b.confidence - a.confidence)) add(f, true);
  return out;
}

/**
 * Lesereihenfolge (REQ-PAP-032): oben nach unten, links nach rechts. Felder, deren Oberkanten
 * höchstens `toleranceMm` auseinanderliegen, gelten als eine Zeile. Stabil, gibt eine Kopie zurück.
 */
export function orderFields<T extends { pageIndex: number; rect: RectMm }>(
  fields: readonly T[],
  toleranceMm = 3,
): T[] {
  const byPage = new Map<number, T[]>();
  for (const f of fields) {
    const list = byPage.get(f.pageIndex) ?? [];
    list.push(f);
    byPage.set(f.pageIndex, list);
  }
  const out: T[] = [];
  for (const page of [...byPage.keys()].sort((a, b) => a - b)) {
    const list = [...(byPage.get(page) ?? [])].sort(
      (a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x,
    );
    const rows: T[][] = [];
    let rowTop = Number.NEGATIVE_INFINITY;
    for (const f of list) {
      const row = rows[rows.length - 1];
      if (row && f.rect.y - rowTop <= toleranceMm) row.push(f);
      else {
        rows.push([f]);
        rowTop = f.rect.y;
      }
    }
    for (const row of rows) out.push(...row.sort((a, b) => a.rect.x - b.rect.x));
  }
  return out;
}
