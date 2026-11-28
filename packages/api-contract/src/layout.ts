import { z } from "zod";

/**
 * Grenzen für `DocumentLayout` (mm, falls nicht anders angegeben). Gemeinsam für UI (Slider/Eingaben)
 * und Backend (Validierung). `default` ist ein Anzeige-Vorschlag, KEIN gespeicherter Wert: fehlende
 * Felder bedeuten „Profil- bzw. Engine-Standard“.
 */
export const LAYOUT_LIMITS = {
  /** x-Höhe der Schrift (leeres/gepunktetes Papier), mm */
  xHeightMm: { min: 1.5, max: 8, step: 0.1, default: 3.5 },
  /** Zeilenabstand als Faktor auf den Engine-Standard (1 = Standard) */
  lineSpacing: { min: 0.7, max: 3, step: 0.05, default: 1 },
  /** Karo: Schrift über 1 oder 2 Kästchen */
  karoCells: { values: [1, 2] as const, default: 1 },
  /** Karo/Lineatur: jede (1) oder jede zweite (2) Zeile beschreiben */
  lineStep: { values: [1, 2] as const, default: 1 },
  /** Wortabstand als Faktor (1 = Standard) */
  wordScale: { min: 0.5, max: 2.5, step: 0.05, default: 1 },
  /** Zusätzlicher Buchstabenabstand, mm (negativ = enger) */
  letterMm: { min: -1, max: 3, step: 0.1, default: 0 },
  /** Zusätzlicher Absatzabstand, mm */
  paragraphMm: { min: 0, max: 30, step: 0.5, default: 0 },
  /** Seitenränder, mm */
  marginMm: { min: 0, max: 80, step: 1, default: 15 },
  /** Erstzeilen-Einzug, mm */
  firstLineIndentMm: { min: 0, max: 50, step: 1, default: 0 },
  neatness: { min: 0, max: 1, step: 0.05, default: 0.7 },
  slantDeg: { min: -45, max: 45, step: 1, default: 0 },
} as const;

const L = LAYOUT_LIMITS;
const range = (r: { min: number; max: number }) => z.number().min(r.min).max(r.max);
const oneOrTwo = z.union([z.literal(1), z.literal(2)]);

/**
 * Schrift und Layout pro Dokument. Überschreibt die Profilwerte für das ganze Dokument.
 * Alle Felder optional; fehlend = Profil-/Engine-Standard. Unbekannte Schlüssel werden verworfen.
 */
export const DocumentLayout = z.object({
  text: z
    .object({
      /** Leeres/gepunktetes Papier: x-Höhe in mm */
      xHeightMm: range(L.xHeightMm).optional(),
      /** Leeres/gepunktetes Papier: Zeilenabstand-Faktor */
      lineSpacing: range(L.lineSpacing).optional(),
      /** Karo: Schrift über 1 oder 2 Kästchen */
      karoCells: oneOrTwo.optional(),
      /** Karo/Lineatur: jede oder jede zweite Zeile */
      lineStep: oneOrTwo.optional(),
    })
    .default({}),
  spacing: z
    .object({
      wordScale: range(L.wordScale).optional(),
      letterMm: range(L.letterMm).optional(),
      paragraphMm: range(L.paragraphMm).optional(),
    })
    .default({}),
  margins: z
    .object({
      topMm: range(L.marginMm).optional(),
      bottomMm: range(L.marginMm).optional(),
      leftMm: range(L.marginMm).optional(),
      rightMm: range(L.marginMm).optional(),
      firstLineIndentMm: range(L.firstLineIndentMm).optional(),
    })
    .default({}),
  style: z
    .object({
      neatness: range(L.neatness).optional(),
      slantDeg: range(L.slantDeg).optional(),
      /** Verbundene Schrift an/aus */
      connected: z.boolean().optional(),
    })
    .default({}),
});
export type DocumentLayout = z.infer<typeof DocumentLayout>;

/** Leeres Layout = alles aus Profil/Engine. */
export const EMPTY_DOCUMENT_LAYOUT: DocumentLayout = DocumentLayout.parse({});

/** true, wenn kein Feld gesetzt ist (Layout entspricht dem Zurücksetzen). */
export function isLayoutEmpty(layout: DocumentLayout | null | undefined): boolean {
  if (!layout) return true;
  return Object.values(layout).every((g) => Object.values(g).every((v) => v === undefined));
}

/** Zod-Default-Fabrik: liefert jedes Mal ein frisches leeres Layout. */
export const emptyDocumentLayout = (): DocumentLayout => ({
  text: {},
  spacing: {},
  margins: {},
  style: {},
});
