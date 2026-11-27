/**
 * Lineaturen-Tabelle (Spec 05 §3). ALLE Werte sind [U] (unbestätigt) und an echten Heften
 * nachzumessen; deshalb bewusst als konfigurierbare Tabelle an einer Stelle.
 */
import type { Lineatur } from "@gng/ink-core";

export interface LineaturSpec {
  /** Abstand Grundlinie → Grundlinie der nächsten Zeile */
  pitchMm: number;
  /** Höhe Mittelband (x-Höhe) über der Grundlinie; null = keine Hilfslinie */
  xBandMm: number | null;
  /** Oberband über dem Mittelband (4-Linien-System); null = keine Oberlinie */
  upperBandMm: number | null;
  /** Unterband unter der Grundlinie (4-Linien-System); null = keine Unterlinie */
  lowerBandMm: number | null;
  /** Mittelband farbig hinterlegt */
  tintedBand: boolean;
  /** Empfohlene x-Höhe für die Engine */
  engineXHeightMm: number;
}

export const LINEATUREN: Record<Lineatur, LineaturSpec> = {
  // [U] Bänder je 5 mm + 4 mm Zwischenraum
  L1: {
    pitchMm: 19,
    xBandMm: 5,
    upperBandMm: 5,
    lowerBandMm: 5,
    tintedBand: true,
    engineXHeightMm: 5,
  },
  // [U] Bänder je 4 mm + 4 mm; Spec nennt keine Tönung → true angenommen (auf false setzen für ungetönt)
  L2: {
    pitchMm: 16,
    xBandMm: 4,
    upperBandMm: 4,
    lowerBandMm: 4,
    tintedBand: true,
    engineXHeightMm: 4,
  },
  // [U] eine Hilfslinie (x-Höhe 3,5 mm), keine Ober-/Unterlinie
  L3: {
    pitchMm: 9,
    xBandMm: 3.5,
    upperBandMm: null,
    lowerBandMm: null,
    tintedBand: false,
    engineXHeightMm: 3.5,
  },
  // [U] einfache Linien
  L4: {
    pitchMm: 9,
    xBandMm: null,
    upperBandMm: null,
    lowerBandMm: null,
    tintedBand: false,
    engineXHeightMm: 3.2,
  },
  // [U] Erwachsenen-Lineatur
  adult: {
    pitchMm: 8,
    xBandMm: null,
    upperBandMm: null,
    lowerBandMm: null,
    tintedBand: false,
    engineXHeightMm: 2.8,
  },
};
