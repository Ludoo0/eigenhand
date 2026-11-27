/**
 * Papiervorlagen (Spec 05): Geometrie (für Engine und Tests) + Vektor-PDF (Seitenhintergrund).
 * Die Geometrie ist die einzige Wahrheit: Das PDF wird daraus gezeichnet, und die Engine rastet
 * auf dieselben Linien ein.
 * Phase 0: leer, kariert, einfache Linien (L4, Erwachsene), gepunktet. L1–L3 folgen in Phase 1.
 */
import { mmToPt, type PageSize, type PaperSpec } from "@gng/ink-core";
import { PDFDocument, rgb } from "pdf-lib";

/** Linienfarbe ähnlich GoodNotes-Essentials (≈ 0,82 Grau) */
const LINE = rgb(0.8, 0.82, 0.86);
/** Randlinie (Heftrand), etwas kräftiger */
const MARGIN_LINE = rgb(0.86, 0.6, 0.6);
const LINE_WIDTH_MM = 0.15;

/** Zeilenabstand der einfachen Lineaturen in mm ([U], Spec 05 §3). */
const RULED_PITCH_MM = { L4: 9, adult: 8 } as const;
/** Abstand der ersten Linie vom oberen Blattrand (Kopfzeile frei) */
const RULED_TOP_MM = 20;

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
      pitchMm: number;
      /** y-Positionen der Schreiblinien (Grundlinien) */
      baselines: number[];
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
      const pitch =
        spec.lineatur === "L4" || spec.lineatur === "adult" ? RULED_PITCH_MM[spec.lineatur] : null;
      if (pitch === null) throw new Error(`Lineatur ${spec.lineatur} ist noch nicht umgesetzt`);
      return {
        kind: "ruled",
        pitchMm: pitch,
        baselines: steps(0, h - pitch / 2, pitch).filter((y) => y >= RULED_TOP_MM),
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
  const line = (x1: number, y1: number, x2: number, y2: number, color = LINE) =>
    page.drawLine({
      start: { x: mmToPt(x1), y: mmToPt(h - y1) },
      end: { x: mmToPt(x2), y: mmToPt(h - y2) },
      thickness: mmToPt(LINE_WIDTH_MM),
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
      for (const y of geo.baselines) line(0, y, w, y);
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
