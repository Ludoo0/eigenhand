/**
 * Papiervorlagen als Vektor-PDF (Spec 05). Phase 0: leer, kariert, einfache Linien, gepunktet.
 * Die Lineaturen 1–3 (Mehrlinien-Systeme) folgen in Phase 1 nach dem Nachmessen echter Hefte.
 */
import { mmToPt, type PageSize, type PaperSpec } from "@gng/ink-core";
import { PDFDocument, rgb } from "pdf-lib";

/** Linienfarbe ähnlich GoodNotes-Essentials (≈ 0,82 Grau) */
const LINE = rgb(0.8, 0.82, 0.86);
const LINE_WIDTH_MM = 0.15;

/** Zeilenabstand der einfachen Lineaturen in mm ([U], Spec 05 §3). */
const RULED_PITCH_MM = { L4: 9, adult: 8 } as const;

export async function renderPaperPdf(spec: PaperSpec, size: PageSize): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setProducer("goodnotes-generator");
  pdf.setCreator("goodnotes-generator");
  const page = pdf.addPage([mmToPt(size.widthMm), mmToPt(size.heightMm)]);
  const h = size.heightMm;
  // PDF-Ursprung ist unten links → y spiegeln
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    page.drawLine({
      start: { x: mmToPt(x1), y: mmToPt(h - y1) },
      end: { x: mmToPt(x2), y: mmToPt(h - y2) },
      thickness: mmToPt(LINE_WIDTH_MM),
      color: LINE,
    });

  switch (spec.kind) {
    case "blank":
      break;
    case "squared": {
      const { cellMm, marginMm } = spec;
      const cols = Math.floor((size.widthMm - 2 * marginMm) / cellMm);
      const rows = Math.floor((size.heightMm - 2 * marginMm) / cellMm);
      const x0 = (size.widthMm - cols * cellMm) / 2;
      const y0 = (size.heightMm - rows * cellMm) / 2;
      for (let c = 0; c <= cols; c++)
        line(x0 + c * cellMm, y0, x0 + c * cellMm, y0 + rows * cellMm);
      for (let r = 0; r <= rows; r++)
        line(x0, y0 + r * cellMm, x0 + cols * cellMm, y0 + r * cellMm);
      break;
    }
    case "ruled": {
      const pitch =
        spec.lineatur === "L4" || spec.lineatur === "adult" ? RULED_PITCH_MM[spec.lineatur] : null;
      if (pitch === null) throw new Error(`Lineatur ${spec.lineatur} ist noch nicht umgesetzt`);
      const top = 25;
      for (let y = top; y <= size.heightMm - 15; y += pitch)
        line(spec.marginMm, y, size.widthMm - 10, y);
      break;
    }
    case "dotted": {
      const { pitchMm } = spec;
      for (let y = pitchMm * 2; y < size.heightMm - pitchMm; y += pitchMm) {
        for (let x = pitchMm * 2; x < size.widthMm - pitchMm; x += pitchMm) {
          page.drawCircle({ x: mmToPt(x), y: mmToPt(h - y), size: mmToPt(0.2), color: LINE });
        }
      }
      break;
    }
  }
  return pdf.save({ useObjectStreams: false });
}
