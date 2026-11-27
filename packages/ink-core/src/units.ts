/**
 * Einheiten-Umrechnung (ADR-0007). Intern ist alles mm; umgerechnet wird nur an den Rändern.
 */

/** mm pro PDF-Punkt (1 pt = 1/72 Zoll). */
export const MM_PER_PT = 25.4 / 72;

/**
 * GoodNotes-Seiteneinheiten pro PDF-Punkt.
 * Laut Community-Reverse-Engineering (goodnotes-codec, natural-ink) gilt 11/6.
 * Status: [T] – gegen echte Exporte prüfen (Phase 0).
 */
export const GOODNOTES_UNITS_PER_PT = 11 / 6;

export const mmToPt = (mm: number): number => mm / MM_PER_PT;
export const ptToMm = (pt: number): number => pt * MM_PER_PT;
export const mmToGoodnotes = (mm: number): number => mmToPt(mm) * GOODNOTES_UNITS_PER_PT;
export const goodnotesToMm = (units: number): number => ptToMm(units / GOODNOTES_UNITS_PER_PT);

export interface PageSize {
  readonly widthMm: number;
  readonly heightMm: number;
}

export const PAGE_SIZES = {
  A4: { widthMm: 210, heightMm: 297 },
  A5: { widthMm: 148, heightMm: 210 },
} as const satisfies Record<string, PageSize>;

export type PageFormat = keyof typeof PAGE_SIZES;

export const landscape = (size: PageSize): PageSize => ({
  widthMm: size.heightMm,
  heightMm: size.widthMm,
});

/** Rundung für die Speicherung (REQ-DAT-031): 0,01 mm. */
export const roundMm = (mm: number): number => Math.round(mm * 100) / 100;
