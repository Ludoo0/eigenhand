/**
 * Verträge für Vorlagen-Sets, Normalisierung, Bibliothek und Abdeckung (Spec 02 §2, §4–§6).
 * Reine Typen, browser- und servertauglich. Alle Längen in mm, Ursprung oben links, y nach unten.
 */
import type { Glyph, GlyphLibrary, GlyphVariant, Stroke } from "@gng/ink-core";

// ---------------------------------------------------------------- Vorlagen (Spec 02 §2)

export type TemplateSetKey =
  "basis" | "verbindungen" | "mathe" | "griechisch" | "saetze" | "saetze_en" | "zeichen";
export type PromptKind = "glyph" | "bigram" | "word" | "sentence";
export type GuideKind = "lineatur" | "box" | "karo";

/**
 * Hilfslinien im Probenfeld als y-Positionen in mm ab Feld-Oberkante.
 * Es gilt ascenderY < xHeightY < baselineY < descenderY.
 */
export interface FieldGuides {
  /** Oberlänge (z. B. Oberkante von „h“, Großbuchstaben) */
  ascenderY: number;
  /** Oberkante der x-Höhe */
  xHeightY: number;
  /** Grundlinie */
  baselineY: number;
  /** Unterlänge (z. B. Unterkante von „g“) */
  descenderY: number;
}

/** Ein Probenfeld-Typ (Prompt) einer Vorlage. Der Recorder legt `variants` Felder davon an. */
export interface TemplateField {
  /** Eindeutig über alle Sets: `${set}.${text}` (z. B. "basis.a", "verbindungen.sch") bzw. "saetze.01" */
  key: string;
  set: TemplateSetKey;
  kind: PromptKind;
  /** Soll-Text (ein Zeichen, Bigramm/Trigramm oder Satz) */
  text: string;
  /** Glyph-Typ in der Bibliothek; `null` = liefert nur Metriken (Sätze) */
  glyphKind: Glyph["kind"] | null;
  /** Soll-Anzahl Varianten (Spec 02 §2) */
  variants: number;
  /** Mindestanzahl für Status `complete` (REQ-SMP-018) */
  minVariants: number;
  widthMm: number;
  heightMm: number;
  guide: GuideKind;
  guides: FieldGuides;
}

export interface TemplateSet {
  key: TemplateSetKey;
  /** Bei jeder inhaltlichen Änderung erhöhen (Sessions speichern templateVersion) */
  version: number;
  title: string;
  description: string;
  /** Pflicht-Set für die Abdeckung */
  required: boolean;
  /** Roadmap-Phase, ab der das Set im Recorder angeboten wird */
  phase: 1 | 2;
  fields: TemplateField[];
}

// ---------------------------------------------------------------- Normalisierung (Spec 02 §4, §5)

/** Feldgeometrie wie `CellGuide` in `@gng/api-contract` (strukturell kompatibel). */
export interface SampleGuide {
  widthMm: number;
  heightMm: number;
  /** y der Grundlinie ab Feld-Oberkante */
  baselineMm: number;
  /** Abstand x-Höhen-Hilfslinie über der Grundlinie */
  xHeightMm: number;
}

export interface SampleInput {
  /** TemplateField.key, z. B. "basis.a" */
  fieldKey: string;
  /** Variantennummer 0..n-1 (nur für die deterministische ID) */
  variant: number;
  /** Striche in mm relativ zum Feld-Ursprung (oben links) */
  strokes: Stroke[];
  guide: SampleGuide;
  /** Optional feste Varianten-ID (z. B. DB-ID); sonst deterministisch aus fieldKey/variant/Inhalt */
  id?: string;
}

export type QualityCode =
  | "empty" // REQ-SMP-012
  | "too_little_ink" // REQ-SMP-012
  | "out_of_bounds" // REQ-SMP-013
  | "size_outlier" // REQ-SMP-014
  | "xheight_deviation" // REQ-SMP-015
  | "stroke_count"; // REQ-SMP-016

export interface QualityIssue {
  code: QualityCode;
  reqId: string;
  /** error = Variante ungültig; warning = markiert/„neu schreiben“; info = nur Hinweis */
  severity: "error" | "warning" | "info";
  /** deutscher Hinweistext für die UI */
  message: string;
}

export interface SampleStats {
  inkLengthMm: number;
  strokeCount: number;
  /** Neigung der Hauptachse in Grad (0 = senkrecht, positiv = nach rechts geneigt) */
  slantDeg: number;
  /** Ausdehnung der Tinte in mm (Feldkoordinaten) */
  bboxMm: { x: number; y: number; w: number; h: number };
  /** Höchster Punkt über der Grundlinie in mm (für die gemessene x-Höhe) */
  topAboveBaselineMm: number;
}

export interface NormalizedSample {
  fieldKey: string;
  /** Glyph-Schlüssel (TemplateField.text) */
  key: string;
  glyphKind: Glyph["kind"] | null;
  /** `null`, wenn ungültig (error-Issue) oder Satzprobe */
  variant: GlyphVariant | null;
  issues: QualityIssue[];
  /** keine error-Issues */
  valid: boolean;
  stats: SampleStats;
  /** Einheit, mit der normiert wurde (mm pro x-Höhe) */
  unitMm: number;
}

export interface NormalizeOptions {
  /** Referenz-x-Höhe (mm) für die Einheit; Default: guide.xHeightMm */
  xHeightMm?: number;
}

// ---------------------------------------------------------------- Bibliothek (Spec 02 §4.6–7)

export interface BuildLibraryInput {
  id: string;
  profileId: string;
  version: number;
  /** Normalisierte Proben (ungültige werden übersprungen) */
  samples: NormalizedSample[];
}

export interface VariantIssue {
  fieldKey: string;
  variantId: string;
  issue: QualityIssue;
}

export interface BuildLibraryResult {
  library: GlyphLibrary;
  /** profilweite Prüfungen (REQ-SMP-014/015) pro Variante */
  issues: VariantIssue[];
}

// ---------------------------------------------------------------- Abdeckung (Spec 02 §6)

export type CoverageStatus = "missing" | "partial" | "complete";

export interface CoverageItem {
  fieldKey: string;
  key: string;
  variants: number;
  wanted: number;
  min: number;
  status: CoverageStatus;
}

export interface SetCoverage {
  set: TemplateSetKey;
  /** 0..1, erfasste gültige Varianten / geforderte Varianten (gekappt je Feld) */
  ratio: number;
  items: CoverageItem[];
}

export interface CoverageReport {
  sets: SetCoverage[];
  /** über alle Pflicht-Sets der Phase */
  ratio: number;
  /** REQ-SMP-019: Basis-Set hat ≥ 1 Variante je Zeichen */
  usable: boolean;
  /** fieldKeys ohne Variante (Pflicht-Sets) */
  missing: string[];
  /** partial-Einträge (Pflicht-Sets) */
  sparse: CoverageItem[];
}
