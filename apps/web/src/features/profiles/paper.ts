import { type Coverage, SAMPLE_SET_KEYS } from "@gng/api-contract";
import type { PaperSpec } from "@gng/ink-core";
import { type Lang, lang, tx } from "@/i18n";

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

const KNOWN_SETS: readonly string[] = SAMPLE_SET_KEYS;

/** Titel und Beschreibung eines Sets in der Sprache der Oberfläche; unbekannte Sets behalten den API-Text. */
export function setText(
  key: string,
  api?: { title: string; description: string },
): { title: string; description: string } {
  const known = tx.sets as Record<string, { title: string; description: string } | undefined>;
  return known[key] ?? api ?? { title: key, description: "" };
}

/** Zeichen des Basis-Sets, die nur deutsche Texte brauchen: auf Englisch optional (ADR-0027). */
export const GERMAN_ONLY_CHARS: ReadonlySet<string> = new Set([..."äöüßÄÖÜ„“"]);

/** Ist dieses Feld für die Sprache der Oberfläche optional? */
export const isOptionalField = (fieldKey: string, l: Lang = lang): boolean => {
  const { set, key } = splitFieldKey(fieldKey);
  return l === "en" && (set === "saetze" || (set === "basis" && GERMAN_ONLY_CHARS.has(key)));
};

/** Wird das Set angeboten? Sätze der jeweils anderen Sprache nur, wenn dort schon etwas geschrieben ist. */
export function isSetOffered(key: string, bySet: Coverage["bySet"], l: Lang = lang): boolean {
  if (key !== (l === "en" ? "saetze" : "saetze_en")) return true;
  return (bySet[key]?.captured ?? 0) > 0;
}

/**
 * Abdeckung für die Anzeige. Die API rechnet immer mit deutschem Umfang (Basis und deutsche Sätze).
 * Auf Englisch zählen Umlaute, ß und „ “ nicht mit, und die englischen Sätze ersetzen die deutschen;
 * wer schon mehr deutsche Sätze hat, behält diese.
 */
export function coverageForLang(c: Coverage, l: Lang = lang): Coverage {
  if (l !== "en") return c;
  const basis = c.bySet.basis;
  if (!basis) return c;
  const missing = new Set(c.missing);
  const sparse = new Map(c.sparse.map((s) => [s.key, s.variants]));
  let captured = basis.captured;
  for (const ch of GERMAN_ONLY_CHARS) {
    const key = `basis.${ch}`;
    if (!missing.has(key)) captured -= sparse.get(key) ?? BASIS_VARIANTS;
  }
  const required = Math.max(1, basis.required - GERMAN_ONLY_CHARS.size * BASIS_VARIANTS);
  captured = Math.min(required, Math.max(0, captured));
  const de = c.bySet.saetze;
  const en = c.bySet.saetze_en;
  const sentences = (de?.ratio ?? 0) > (en?.ratio ?? 0) ? de : en;
  return {
    ...c,
    ratio: (captured + (sentences?.captured ?? 0)) / (required + (sentences?.required ?? 0)),
    missing: c.missing.filter((k) => !isOptionalField(k, l)),
    sparse: c.sparse.filter((s) => !isOptionalField(s.key, l)),
    bySet: { ...c.bySet, basis: { captured, required, ratio: captured / required } },
  };
}

/** Varianten je Buchstabe und Satzzeichen im Basis-Set (Spec 02 §2). */
const BASIS_VARIANTS = 4;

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
