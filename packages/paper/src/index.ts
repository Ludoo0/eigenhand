/**
 * Papiervorlagen (Spec 05): Geometrie (für Engine und Tests) + Vektor-PDF (Seitenhintergrund).
 * Die Geometrie ist die einzige Wahrheit: Das PDF wird daraus gezeichnet, und die Engine rastet
 * auf dieselben Linien ein.
 * Phase 0: leer, kariert, einfache Linien (L4, Erwachsene), gepunktet. L1–L3 folgen in Phase 1.
 */
import { type Lineatur, mmToPt, type PageSize, type PaperSpec } from "@gng/ink-core";
import { PDFDocument, rgb } from "pdf-lib";
import { LINEATUREN } from "./lineaturen.ts";

export { LINEATUREN, type LineaturSpec } from "./lineaturen.ts";

/** Linienfarbe ähnlich GoodNotes-Essentials (≈ 0,82 Grau); Phase-0-Wert, auf dem iPad abgenommen */
const LINE = rgb(0.8, 0.82, 0.86);
/** Randlinie (Heftrand), etwas kräftiger */
const MARGIN_LINE = rgb(0.86, 0.6, 0.6);
const LINE_WIDTH_MM = 0.15;
/** Hilfslinien (x-Höhe) dünner als Grundlinien */
const HELPER_WIDTH_MM = 0.1;
/** Mittelband-Fläche bei L1–L3 (REQ-PAP-004, #E8EEF9) */
const BAND_TINT = rgb(0xe8 / 255, 0xee / 255, 0xf9 / 255);

// Spec-Werte aus REQ-PAP-004, aktuell NICHT aktiv. Spec-Wert, nach iPad-Abnahme entscheiden.
export const SPEC_LINE_COLOR = "#9BB5E0";
export const SPEC_BAND_COLOR = "#E8EEF9";
export const SPEC_LINE_WIDTH_MM = 0.2;
export const SPEC_MARGIN_COLOR = "#EE9999";
export const SPEC_MARGIN_WIDTH_MM = 0.3;

/** Abstand der ersten Linie vom oberen Blattrand (Kopfzeile frei) */
const RULED_TOP_MM = 20;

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

const steps = (from: number, to: number, step: number): number[] => {
  const out: number[] = [];
  // auf 1/1000 mm runden, damit Rundungsfehler nicht akkumulieren
  for (let k = Math.ceil(from / step - 1e-9); k * step <= to + 1e-9; k++)
    out.push(Math.round(k * step * 1000) / 1000 + 0); // + 0 macht aus -0 eine 0
  return out;
};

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
      const L = LINEATUREN[spec.lineatur];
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

export async function renderPaperPdf(spec: PaperSpec, size: PageSize): Promise<Uint8Array> {
  const geo = paperGeometry(spec, size);
  const pdf = await PDFDocument.create();
  pdf.setProducer("goodnotes-generator");
  pdf.setCreator("goodnotes-generator");
  const page = pdf.addPage([mmToPt(size.widthMm), mmToPt(size.heightMm)]);
  const { widthMm: w, heightMm: h } = size;
  // PDF-Ursprung ist unten links → y spiegeln
  const line = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color = LINE,
    widthMm = LINE_WIDTH_MM,
  ) =>
    page.drawLine({
      start: { x: mmToPt(x1), y: mmToPt(h - y1) },
      end: { x: mmToPt(x2), y: mmToPt(h - y2) },
      thickness: mmToPt(widthMm),
      color,
    });

  switch (geo.kind) {
    case "blank":
      break;
    case "squared":
      for (const x of geo.xs) line(x, 0, x, h);
      for (const y of geo.ys) line(0, y, w, y);
      if (geo.marginX !== null) line(geo.marginX, 0, geo.marginX, h, MARGIN_LINE);
      break;
    case "ruled":
      // Mittelband zuerst (unter den Linien), nur bei getönten Lineaturen
      if (LINEATUREN[geo.lineatur].tintedBand)
        for (const l of geo.lines)
          if (l.xHeightY !== undefined)
            page.drawRectangle({
              x: 0,
              y: mmToPt(h - l.baselineY),
              width: mmToPt(w),
              height: mmToPt(l.baselineY - l.xHeightY),
              color: BAND_TINT,
            });
      for (const l of geo.lines) {
        line(0, l.baselineY, w, l.baselineY);
        if (l.xHeightY !== undefined) line(0, l.xHeightY, w, l.xHeightY, LINE, HELPER_WIDTH_MM);
        if (l.ascenderY !== undefined) line(0, l.ascenderY, w, l.ascenderY, LINE, HELPER_WIDTH_MM);
        if (l.descenderY !== undefined)
          line(0, l.descenderY, w, l.descenderY, LINE, HELPER_WIDTH_MM);
      }
      if (geo.marginX !== null) line(geo.marginX, 0, geo.marginX, h, MARGIN_LINE);
      break;
    case "dotted":
      for (const y of geo.ys)
        for (const x of geo.xs)
          page.drawCircle({ x: mmToPt(x), y: mmToPt(h - y), size: mmToPt(0.2), color: LINE });
      break;
  }
  return pdf.save({ useObjectStreams: false });
}
