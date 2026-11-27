import type { PaperSpec } from "@gng/ink-core";

/** Standard-Papier nach Klassenstufe (Spec 01 §5.1): Grundschule liniert (L4 ist die einzige fertige Schul-Lineatur), sonst Erwachsenenlinien. */
export function defaultPaperForGrade(grade: number | null): PaperSpec {
  if (grade === null) return { kind: "blank" };
  return { kind: "ruled", lineatur: grade <= 4 ? "L4" : "adult", marginMm: 0 };
}

/** Farbstatus eines Zeichens für das Abdeckungs-Raster (Spec 01 §5.3). */
export type CoverageStatus = "missing" | "partial" | "complete";

export interface CoverageTile {
  /** Anzuzeigendes Zeichen (ohne Set-Präfix) */
  key: string;
  /** Vorlagen-Set des Felds (`mathe`, `basis` …); null, wenn der Schlüssel kein Präfix hat */
  set: string | null;
  status: CoverageStatus;
  variants: number;
  wanted: number;
}

const KNOWN_SETS = ["basis", "verbindungen", "saetze", "mathe", "griechisch"];

/** Zerlegt einen Feldschlüssel der API (`mathe.√`) in Set und Zeichen; Schlüssel ohne Präfix bleiben wie sie sind. */
export function splitFieldKey(fieldKey: string): { set: string | null; key: string } {
  const dot = fieldKey.indexOf(".");
  const set = dot > 0 ? fieldKey.slice(0, dot) : null;
  return set && KNOWN_SETS.includes(set)
    ? { set, key: fieldKey.slice(dot + 1) }
    : { set: null, key: fieldKey };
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
    ...coverage.missing.map((fieldKey) => ({
      ...splitFieldKey(fieldKey),
      status: "missing" as const,
      variants: 0,
      wanted: 0,
    })),
    ...coverage.sparse.map((s) => ({
      ...splitFieldKey(s.key),
      status: "partial" as const,
      variants: s.variants,
      wanted: s.wanted,
    })),
  ];
}

export const percent = (ratio: number): number => Math.round(Math.max(0, Math.min(1, ratio)) * 100);

/** Zeichen, die im Recorder zuerst geschrieben werden sollen (nur einzelne Zeichen). */
export function recordChars(tiles: CoverageTile[], set?: string): string {
  return tiles
    .filter((t) => set === undefined || t.set === null || t.set === set)
    .map((t) => t.key)
    .filter((k) => [...k].length === 1)
    .join("");
}
