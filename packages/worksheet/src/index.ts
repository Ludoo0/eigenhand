import type { Page } from "@gng/ink-core";

/** Ein vorgeschlagenes Feld in mm (Spec 05). */
export interface SuggestedField {
  pageIndex: number;
  kind: "line" | "box" | "gap" | "grid_area" | "free";
  rect: { x: number; y: number; w: number; h: number };
  linePitchMm: number | null;
  confidence: number;
}

/** Platzhalter (Phase 3, Documents-Team): Feldvorschläge aus PDF-Vektoren/Raster. */
export async function suggestFields(_pdf: Uint8Array): Promise<SuggestedField[]> {
  throw new Error("worksheet: noch nicht implementiert");
}

export type { Page };
