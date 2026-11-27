import type { PaperSpec } from "@gng/ink-core";

/** Standard-Papier nach Klassenstufe (Spec 01 §5.1): Grundschule liniert (L4 ist die einzige fertige Schul-Lineatur), sonst Erwachsenenlinien. */
export function defaultPaperForGrade(grade: number | null): PaperSpec {
  if (grade === null) return { kind: "blank" };
  return { kind: "ruled", lineatur: grade <= 4 ? "L4" : "adult", marginMm: 0 };
}

/** Farbstatus eines Zeichens für das Abdeckungs-Raster (Spec 01 §5.3). */
export type CoverageStatus = "missing" | "partial" | "complete";

export interface CoverageTile {
  key: string;
  status: CoverageStatus;
  variants: number;
  wanted: number;
}

/**
 * Baut die Kachelliste aus der Abdeckung der API: fehlende Zeichen (rot), zu wenige Varianten (gelb).
 * Vollständige Zeichen liefert die API nicht einzeln; das Raster zeigt deshalb nur Lücken.
 */
export function coverageTiles(coverage: {
  missing: string[];
  sparse: { key: string; variants: number; wanted: number }[];
}): CoverageTile[] {
  return [
    ...coverage.missing.map((key) => ({ key, status: "missing" as const, variants: 0, wanted: 0 })),
    ...coverage.sparse.map((s) => ({
      key: s.key,
      status: "partial" as const,
      variants: s.variants,
      wanted: s.wanted,
    })),
  ];
}

export const percent = (ratio: number): number => Math.round(Math.max(0, Math.min(1, ratio)) * 100);

/** Zeichen, die im Recorder zuerst geschrieben werden sollen (nur einzelne Zeichen). */
export function recordChars(tiles: CoverageTile[]): string {
  return tiles
    .map((t) => t.key)
    .filter((k) => [...k].length === 1)
    .join("");
}
