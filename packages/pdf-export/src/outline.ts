/**
 * Strichkontur (perfect-freehand) und Hinweistext des PDF-Fallbacks, ohne pdf-lib-Import.
 * Eigener Einstieg `@gng/pdf-export/outline`, damit die Web-Vorschau pdf-lib nicht in den Haupt-Chunk zieht.
 */
import { mmToPt, type Stroke } from "@gng/ink-core";
import { getStroke } from "perfect-freehand";

export interface OutlineOptions {
  thinning: number;
  smoothing: number;
  streamline: number;
}

export const FALLBACK_NOTICE_DE =
  "Die Datei wurde als PDF erstellt, weil der GoodNotes-Export gerade nicht verfügbar ist. Die Schrift ist darin nicht als Stiftstrich bearbeitbar.";

/** Standardwerte: thinning 0,1 hält die Breite innerhalb ±10 % (REQ-EXP-061). */
export const DEFAULT_OUTLINE: OutlineOptions = { thinning: 0.1, smoothing: 0.5, streamline: 0.3 };

/** Rechenmaßstab für perfect-freehand (Einheiten pro mm). */
const SCALE = 100;

/**
 * Kontur eines Strichs als Polygon in mm (y nach unten).
 * Wird auch von der Web-Vorschau genutzt, damit beide gleich aussehen.
 */
export function strokeOutlineMm(
  stroke: Stroke,
  penWidthMm: number,
  opts: Partial<OutlineOptions> = {},
): { x: number; y: number }[] {
  const o = { ...DEFAULT_OUTLINE, ...opts };
  const hasPressure = stroke.points.every((pt) => pt.p !== undefined);
  // perfect-freehand rechnet für Einzelpunkte mit einem festen Versatz von 1 Einheit; deshalb in
  // Hundertstel-mm arbeiten (Auflösung 0,01 mm), sonst wird ein Punkt zu einem 1-mm-Strich.
  const input = stroke.points.map((pt) => [pt.x * SCALE, pt.y * SCALE, pt.p ?? 0.5]);
  const outline = getStroke(input, {
    size: penWidthMm * SCALE,
    thinning: o.thinning,
    smoothing: o.smoothing,
    streamline: o.streamline,
    simulatePressure: !hasPressure,
    last: true,
  });
  return outline.map(([x, y]) => ({ x: (x as number) / SCALE, y: (y as number) / SCALE }));
}

const round2 = (v: number): string => String(Math.round(v * 100) / 100);

type Pt = { x: number; y: number };

/**
 * SVG-Pfad (pt, y nach unten) aus einem mm-Polygon: geschlossene quadratische
 * Mittelpunkt-Glättung wie im perfect-freehand-README. Koordinaten auf 0,01 pt gerundet.
 */
export function outlineToSvgPathPt(poly: Pt[]): string {
  const n = poly.length;
  if (n === 0) return "";
  const p = poly.map((q) => ({ x: mmToPt(q.x), y: mmToPt(q.y) }));
  const c = (a: number, b: number) => `${round2(a)} ${round2(b)}`;
  if (n < 3) {
    return `M ${c(p[0]!.x, p[0]!.y)} ${p
      .slice(1)
      .map((q) => `L ${c(q.x, q.y)}`)
      .join(" ")} Z`;
  }
  const mid = (a: Pt, b: Pt) => c((a.x + b.x) / 2, (a.y + b.y) / 2);
  let d = `M ${mid(p[n - 1]!, p[0]!)}`;
  for (let i = 0; i < n; i++) {
    d += ` Q ${c(p[i]!.x, p[i]!.y)} ${mid(p[i]!, p[(i + 1) % n]!)}`;
  }
  return `${d} Z`;
}
