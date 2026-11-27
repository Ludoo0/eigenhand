/**
 * Striche (mm) -> SVG-Pfade. Nutzt dieselbe Kontur wie der PDF-Export (`@gng/pdf-export`),
 * damit Vorschau und PDF gleich aussehen. `outlineToSvgPathPt` liefert Punkt-Einheiten (pt);
 * `InkPage` skaliert die Pfadgruppe mit `PT_TO_MM` zurück auf die mm-viewBox.
 */
import type { Stroke } from "@gng/ink-core";
import { outlineToSvgPathPt, strokeOutlineMm } from "@gng/pdf-export/outline";

/** 1 pt in mm (25,4 / 72). */
export const PT_TO_MM = 25.4 / 72;

export function strokeToPath(stroke: Stroke, fallbackWidthMm: number): string {
  return outlineToSvgPathPt(strokeOutlineMm(stroke, stroke.widthMm ?? fallbackWidthMm));
}
