/**
 * Papiervorlagen (Spec 05), Geometrie-Teil OHNE PDF-Bibliothek: Die Geometrie ist die einzige Wahrheit,
 * das PDF (pdf.ts) wird daraus gezeichnet, und die Engine rastet auf dieselben Linien ein.
 * Dieses Modul darf die PDF-Bibliothek weder direkt noch indirekt importieren (siehe Test).
 * Phase 0: leer, kariert, einfache Linien (L4, Erwachsene), gepunktet. L1–L3 folgen in Phase 1.
 */
import type { Lineatur, PageSize, PaperSpec } from "@gng/ink-core";
import { LINEATUREN, type LineaturSpec } from "./lineaturen.ts";

export { LINEATUREN, type LineaturSpec } from "./lineaturen.ts";

/** Satzspiegel (Spec 05 §2): Rand je Seite in mm. A5-Werte [U]. */
export function defaultMarginsMm(size: PageSize): {
  top: number;
  right: number;
  bottom: number;
  left: number;
} {
  const a5 = Math.min(size.widthMm, size.heightMm) <= 160;
  const side = a5 ? 12 : 15;
  return { top: 20, right: side, bottom: 10, left: side };
}

const round3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;

/** Eine Schreibzeile einer Lineatur (y in mm ab Blatt-Oberkante). */
export interface RuledLine {
  baselineY: number;
  /** Oberkante des Mittelbands (x-Höhe), falls die Lineatur eine Hilfslinie hat */
  xHeightY?: number;
  /** Oberlinie (4-Linien-System) */
  ascenderY?: number;
  /** Unterlinie (4-Linien-System) */
  descenderY?: number;
}

export type PaperGeometry =
  | { kind: "blank" }
  | {
      kind: "squared";
      cellMm: number;
      /** Linien liegen bei x = k · cellMm bzw. y = k · cellMm (randlos, Ursprung = Blattecke) */
      xs: number[];
      ys: number[];
      /** senkrechte Randlinie (Heftrand), falls marginMm > 0 */
      marginX: number | null;
    }
  | {
      kind: "ruled";
      lineatur: Lineatur;
      /** Abstand zweier Grundlinien (Zeilenhöhe inkl. Zwischenraum) */
      pitchMm: number;
      /** y-Positionen der Schreiblinien (Grundlinien) */
      baselines: number[];
      /** Je Schreibzeile die Grundlinie plus Hilfslinien (nur bei L1–L3), gleiche Reihenfolge wie `baselines` */
      lines: RuledLine[];
      /** Empfohlene x-Höhe der Engine für diese Lineatur (Spec 05 §3) */
      xHeightMm: number;
      marginX: number | null;
    }
  | { kind: "dotted"; pitchMm: number; xs: number[]; ys: number[] };

/** Farben und Strichstärken einer Papiervorlage (Hex-Werte für die Darstellung, mm für Strichbreiten). */
export interface PaperColors {
  /** Grundlinien, Hilfslinien und Punkte */
  line: string;
  /** Mittelband (nur getönte Lineaturen L1–L2) */
  band: string;
  /** Heftrand */
  margin: string;
  lineWidthMm: number;
  helperWidthMm: number;
  marginWidthMm: number;
  /**
   * Optional: exakte PDF-Werte (0–1) für die Linienfarbe, falls die Hex-Umrechnung nicht exakt
   * reicht. Hat Vorrang vor `line` im PDF. Nur PAPER_COLORS_PHASE0 nutzt das (Byte-Gleichheit).
   */
  linePdf?: readonly [number, number, number];
  /** Optional: exakte PDF-Werte (0–1) für den Heftrand, Vorrang vor `margin` im PDF */
  marginPdf?: readonly [number, number, number];
}

// Spec-Werte aus REQ-PAP-004, aktuell NICHT aktiv (nur über renderPaperPdf-Option `colors`).
export const SPEC_LINE_COLOR = "#9BB5E0";
export const SPEC_BAND_COLOR = "#E8EEF9";
export const SPEC_LINE_WIDTH_MM = 0.2;
export const SPEC_MARGIN_COLOR = "#EE9999";
export const SPEC_MARGIN_WIDTH_MM = 0.3;

/**
 * Phase-0-Werte, auf dem iPad abgenommen, bis der Inhaber entscheidet.
 * Linie ≈ rgb(0.8, 0.82, 0.86) und Rand ≈ rgb(0.86, 0.6, 0.6). Die Hex-Werte sind die gerundeten
 * 8-Bit-Entsprechungen; die exakten Zahlen stehen in linePdf/marginPdf, damit die PDF-Bytes des
 * Standards unverändert bleiben (siehe Test mit Hash).
 * Band #E8EEF9 entspricht exakt der Phase-0-Tönung. Strichbreiten: Rand 0,15 mm (wie bisher LINE_WIDTH_MM).
 */
export const PAPER_COLORS_PHASE0: PaperColors = {
  line: "#CCD1DB",
  band: "#E8EEF9",
  margin: "#DB9999",
  lineWidthMm: 0.15,
  helperWidthMm: 0.1,
  marginWidthMm: 0.15,
  linePdf: [0.8, 0.82, 0.86],
  marginPdf: [0.86, 0.6, 0.6],
};

/** Spec-Werte REQ-PAP-004 (#9BB5E0, Band #E8EEF9, Linie 0,2 mm, Rand #EE9999 0,3 mm), noch nicht abgenommen */
export const PAPER_COLORS_SPEC: PaperColors = {
  line: SPEC_LINE_COLOR,
  band: SPEC_BAND_COLOR,
  margin: SPEC_MARGIN_COLOR,
  lineWidthMm: SPEC_LINE_WIDTH_MM,
  helperWidthMm: 0.1,
  marginWidthMm: SPEC_MARGIN_WIDTH_MM,
};

export const DEFAULT_PAPER_COLORS = PAPER_COLORS_PHASE0;

const steps = (from: number, to: number, step: number): number[] => {
  const out: number[] = [];
  // auf 1/1000 mm runden, damit Rundungsfehler nicht akkumulieren
  for (let k = Math.ceil(from / step - 1e-9); k * step <= to + 1e-9; k++)
    out.push(Math.round(k * step * 1000) / 1000 + 0); // + 0 macht aus -0 eine 0
  return out;
};

/** Abstand der ersten Linie vom oberen Blattrand (Kopfzeile frei) */
const RULED_TOP_MM = 20;

export function paperGeometry(spec: PaperSpec, size: PageSize): PaperGeometry {
  const { widthMm: w, heightMm: h } = size;
  switch (spec.kind) {
    case "blank":
      return { kind: "blank" };
    case "squared":
      return {
        kind: "squared",
        cellMm: spec.cellMm,
        xs: steps(0, w, spec.cellMm),
        ys: steps(0, h, spec.cellMm),
        marginX: spec.marginMm > 0 ? spec.marginMm : null,
      };
    case "ruled": {
      const L: LineaturSpec = LINEATUREN[spec.lineatur];
      const pitch = L.pitchMm;
      const above = (L.xBandMm ?? 0) + (L.upperBandMm ?? 0);
      const below = L.lowerBandMm ?? pitch / 2;
      // erste Linie (Oberlinie bzw. Grundlinie) ≥ 20 mm; letzte Zeile samt Unterband im Blatt
      const baselines = steps(0, h - below, pitch).filter((y) => y >= RULED_TOP_MM + above);
      const lines = baselines.map((baselineY): RuledLine => {
        const line: RuledLine = { baselineY };
        if (L.xBandMm !== null) {
          line.xHeightY = round3(baselineY - L.xBandMm);
          if (L.upperBandMm !== null) line.ascenderY = round3(line.xHeightY - L.upperBandMm);
        }
        if (L.lowerBandMm !== null) line.descenderY = round3(baselineY + L.lowerBandMm);
        return line;
      });
      return {
        kind: "ruled",
        lineatur: spec.lineatur,
        pitchMm: pitch,
        baselines,
        lines,
        xHeightMm: L.engineXHeightMm,
        marginX: spec.marginMm > 0 ? spec.marginMm : null,
      };
    }
    case "dotted":
      return {
        kind: "dotted",
        pitchMm: spec.pitchMm,
        xs: steps(spec.pitchMm, w - spec.pitchMm, spec.pitchMm),
        ys: steps(spec.pitchMm, h - spec.pitchMm, spec.pitchMm),
      };
  }
}
