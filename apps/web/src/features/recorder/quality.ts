import type { Stroke } from "@gng/ink-core";

export interface FieldSize {
  widthMm: number;
  heightMm: number;
}

/** REQ-SMP-012: Weniger Tinte als 3 mm zählt nicht als erfasst. */
export const MIN_INK_MM = 3;
/** REQ-SMP-013: Mehr als 20 % der Tinte außerhalb des Felds. */
export const MAX_OUTSIDE_SHARE = 0.2;

export type QualityNote = "too_little_ink" | "out_of_bounds";

export interface QualityResult {
  inkMm: number;
  captured: boolean;
  /** Mehr als 20 % der Tinte liegen außerhalb des Felds: Hinweis, trotzdem speichern. */
  overflow: boolean;
  notes: QualityNote[];
}

export function inkLengthMm(strokes: readonly Stroke[]): number {
  let total = 0;
  for (const s of strokes) {
    for (let i = 1; i < s.points.length; i++) {
      const a = s.points[i - 1];
      const b = s.points[i];
      if (a && b) total += Math.hypot(b.x - a.x, b.y - a.y);
    }
  }
  return total;
}

/** Anteil der Punkte außerhalb des Felds (0..1). */
export function outsideShare(strokes: readonly Stroke[], field: FieldSize): number {
  let all = 0;
  let outside = 0;
  for (const s of strokes) {
    for (const p of s.points) {
      all++;
      if (p.x < 0 || p.y < 0 || p.x > field.widthMm || p.y > field.heightMm) outside++;
    }
  }
  return all === 0 ? 0 : outside / all;
}

export function checkQuality(strokes: readonly Stroke[], field: FieldSize): QualityResult {
  const inkMm = inkLengthMm(strokes);
  const captured = inkMm >= MIN_INK_MM;
  const overflow = captured && outsideShare(strokes, field) > MAX_OUTSIDE_SHARE;
  const notes: QualityNote[] = [];
  if (!captured && strokes.length > 0) notes.push("too_little_ink");
  if (overflow) notes.push("out_of_bounds");
  return { inkMm, captured, overflow, notes };
}

export const QUALITY_MESSAGES: Record<QualityNote, string> = {
  too_little_ink: "Das ist zu wenig – schreibe das Zeichen bitte etwas größer.",
  out_of_bounds: "Schreibe bitte etwas kleiner, damit es ins Feld passt.",
};
