/**
 * Papiervorlagen als Vektor-PDF (Seitenhintergrund). Zeichnet die Geometrie aus `./geometry.ts`.
 * Dieses Modul ist der einzige Ort, der pdf-lib importiert.
 */
import { mmToPt, type PageSize, type PaperSpec } from "@gng/ink-core";
import { PDFDocument, type PDFPage, rgb } from "pdf-lib";
import {
  DEFAULT_PAPER_COLORS,
  LINEATUREN,
  type PaperColors,
  type PaperGeometry,
  paperGeometry,
} from "./geometry.ts";

/** Hex (#RRGGBB) → PDF-Farbe (0–1). */
const hexToRgb = (hex: string) =>
  rgb(
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
  );

const lineColor = (c: PaperColors) =>
  c.linePdf ? rgb(c.linePdf[0], c.linePdf[1], c.linePdf[2]) : hexToRgb(c.line);
const marginColor = (c: PaperColors) =>
  c.marginPdf ? rgb(c.marginPdf[0], c.marginPdf[1], c.marginPdf[2]) : hexToRgb(c.margin);

export async function renderPaperPdf(
  spec: PaperSpec,
  size: PageSize,
  options?: { colors?: PaperColors },
): Promise<Uint8Array> {
  const colors = options?.colors ?? DEFAULT_PAPER_COLORS;
  const geo: PaperGeometry = paperGeometry(spec, size);
  const pdf = await PDFDocument.create();
  pdf.setProducer("goodnotes-generator");
  pdf.setCreator("goodnotes-generator");
  const page: PDFPage = pdf.addPage([mmToPt(size.widthMm), mmToPt(size.heightMm)]);
  const { widthMm: w, heightMm: h } = size;
  const LINE = lineColor(colors);
  const MARGIN_LINE = marginColor(colors);
  // PDF-Ursprung ist unten links → y spiegeln
  const line = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color = LINE,
    widthMm = colors.lineWidthMm,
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
      if (geo.marginX !== null)
        line(geo.marginX, 0, geo.marginX, h, MARGIN_LINE, colors.marginWidthMm);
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
              color: hexToRgb(colors.band),
            });
      for (const l of geo.lines) {
        line(0, l.baselineY, w, l.baselineY);
        if (l.xHeightY !== undefined)
          line(0, l.xHeightY, w, l.xHeightY, LINE, colors.helperWidthMm);
        if (l.ascenderY !== undefined)
          line(0, l.ascenderY, w, l.ascenderY, LINE, colors.helperWidthMm);
        if (l.descenderY !== undefined)
          line(0, l.descenderY, w, l.descenderY, LINE, colors.helperWidthMm);
      }
      if (geo.marginX !== null)
        line(geo.marginX, 0, geo.marginX, h, MARGIN_LINE, colors.marginWidthMm);
      break;
    case "dotted":
      for (const y of geo.ys)
        for (const x of geo.xs)
          page.drawCircle({ x: mmToPt(x), y: mmToPt(h - y), size: mmToPt(0.2), color: LINE });
      break;
  }
  return pdf.save({ useObjectStreams: false });
}
