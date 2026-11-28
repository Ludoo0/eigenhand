import { describe, expect, test } from "bun:test";
import { type InkDocument, PAGE_SIZES, type Page } from "@gng/ink-core";
import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { renderInkPdf } from "../src/index.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ws = (pageIndex: number): Page["background"] => ({
  kind: "worksheet",
  worksheetId: uuid(200),
  pageIndex,
});
const ruled: Page["background"] = {
  kind: "paper",
  paper: { kind: "ruled", lineatur: "adult", marginMm: 0 },
};
const squared: Page["background"] = {
  kind: "paper",
  paper: { kind: "squared", cellMm: 5, marginMm: 0 },
};

/** Arbeitsblatt: Seite i hat i*2 Linien (nach dem Einbetten unterscheidbar). */
async function worksheet(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  for (let i = 1; i <= 3; i++) {
    const p = pdf.addPage([595.28, 841.89]);
    for (let l = 0; l < i * 2; l++)
      p.drawLine({ start: { x: 50, y: 700 - l * 20 }, end: { x: 500, y: 700 - l * 20 } });
  }
  return pdf.save({ useObjectStreams: false });
}

const mkDoc = (bgs: Page["background"][], title = "Blatt"): InkDocument => ({
  formatVersion: 1,
  id: uuid(100),
  title,
  pen: { color: "#1a237e", widthMm: 0.5 },
  provenance: {
    engineVersion: "0",
    libraryId: uuid(101),
    seed: 1,
    generatedAt: "2026-01-01T00:00:00.000Z",
  },
  pages: bgs.map((background, i) => ({
    id: uuid(i + 1),
    ...PAGE_SIZES.A4,
    background,
    strokes: [],
  })),
});

/** Je eingebettetem Form-XObject: Anzahl Linienoperatoren (`l`). */
async function formLineCounts(bytes: Uint8Array): Promise<number[]> {
  const pdf = await PDFDocument.load(bytes);
  const counts: number[] = [];
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Form")) {
      const text = new TextDecoder("latin1").decode(decodePDFRawStream(obj).decode());
      counts.push((text.match(/\bl\b/g) ?? []).length);
    }
  }
  return counts.sort((a, b) => a - b);
}

describe("renderInkPdf mit Arbeitsblatt (REQ-EXP-060/064)", async () => {
  const wsPdf = await worksheet();
  const bg = (n: number) => ({ pdf: wsPdf, pdfPage: n });

  test("richtige Quellseite je Seite, gleiche (pdf, Seite) nur einmal eingebettet", async () => {
    const doc = mkDoc([ws(0), ws(1), ws(2), ws(1), ruled, squared, ruled]);
    const out = await renderInkPdf(doc, {
      backgrounds: [bg(1), bg(2), bg(3), bg(2), undefined, undefined, undefined],
    });
    const pdf = await PDFDocument.load(out);
    expect(pdf.getPageCount()).toBe(7);
    const counts = await formLineCounts(out);
    for (const n of [2, 4, 6]) expect(counts.filter((c) => c === n).length).toBe(1);
    // 3 Blattseiten + ruled + squared, nichts doppelt
    expect(counts.length).toBeLessThanOrEqual(5);
  });

  test("fehlender Hintergrund bzw. ungültige Seitenzahl → Fehler", async () => {
    await expect(
      renderInkPdf(mkDoc([ruled, ws(0)]), { backgrounds: [undefined, undefined] }),
    ).rejects.toThrow();
    await expect(renderInkPdf(mkDoc([ws(3)]), { backgrounds: [bg(4)] })).rejects.toThrow();
  });

  test("Metadaten: Producer goodnotes-generator, kein Autor/Profilname", async () => {
    const out = await renderInkPdf(mkDoc([ws(0)], "Mathe"), { backgrounds: [bg(1)] });
    const pdf = await PDFDocument.load(out, { updateMetadata: false });
    expect(pdf.getProducer()).toBe("goodnotes-generator");
    expect(pdf.getTitle()).toBe("Mathe");
    expect(pdf.getAuthor()).toBeUndefined();
  });
});
