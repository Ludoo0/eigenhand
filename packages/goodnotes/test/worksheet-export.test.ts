import { describe, expect, test } from "bun:test";
import { type InkDocument, PAGE_SIZES, type Page } from "@gng/ink-core";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  inkDocumentToGoodnotes,
  pageBackgrounds,
  readGoodnotes,
  resolveBackgrounds,
} from "../src/index.ts";

const A4 = PAGE_SIZES.A4;
const WS_ID = "7d6f0c43-3f0b-4b7e-9d0e-0a6c2b9f1e11";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Echtes mehrseitiges Arbeitsblatt-PDF (je Seite eigener Text und eigene Linien). */
async function realWorksheetPdf(pages: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const p = pdf.addPage([595.28, 841.89]);
    p.drawText(`Seite ${i}/${pages}`, { x: 50, y: 780, size: 24, font });
    for (let l = 0; l < i * 3; l++)
      p.drawLine({ start: { x: 50, y: 700 - l * 20 }, end: { x: 500, y: 700 - l * 20 } });
  }
  return pdf.save({ useObjectStreams: false });
}

const ws = (pageIndex: number): Page["background"] => ({
  kind: "worksheet",
  worksheetId: WS_ID,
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

const mkDoc = (bgs: Page["background"][]): InkDocument => ({
  formatVersion: 1,
  id: uuid(1),
  title: "Arbeitsblatt",
  pen: { color: "#1E3A8A", widthMm: 0.35 },
  provenance: {
    engineVersion: "test",
    libraryId: uuid(2),
    seed: 7,
    generatedAt: "2026-11-27T10:00:00.000Z",
  },
  pages: bgs.map((background, i) => ({
    id: uuid(10 + i),
    ...A4,
    background,
    strokes: [
      {
        points: Array.from({ length: 10 }, (_, k) => ({ x: 20 + k * 5, y: 30 + i * 3, t: k * 4 })),
      },
    ],
  })),
});

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

describe("Arbeitsblatt-Export (REQ-EXP-032/033, AK-EXP-7)", async () => {
  const wsPdf = await realWorksheetPdf(3);
  expect((await PDFDocument.load(wsPdf)).getPageCount()).toBe(3);

  async function run(doc: InkDocument) {
    let loads = 0;
    const backgrounds = await resolveBackgrounds(doc, {
      loadWorksheet: async () => {
        loads++;
        return { pdf: wsPdf, pageCount: 3 };
      },
    });
    const r = inkDocumentToGoodnotes(doc, backgrounds);
    if (!r.ok) throw new Error(r.issues.join("; "));
    return { r, gn: readGoodnotes(r.bytes), loads, backgrounds };
  }

  test("3 Blattseiten: PDF einmal, pageRange 1..3, pdfPage 1/2/3", async () => {
    const { r, gn, loads } = await run(mkDoc([ws(0), ws(1), ws(2)]));
    expect(r.validation.issues).toEqual([]);
    expect(loads).toBe(1);
    expect(gn.pages.length).toBe(3);
    expect(gn.attachments.size).toBe(1);
    const att = [...gn.attachments.values()][0];
    expect(att?.data && same(att.data, wsPdf)).toBe(true);
    expect(att?.size).toBe(wsPdf.length);
    // [U] pageRange = {first: 1, count: Seitenzahl des Anhangs} (pro Anhang, nicht pro Seite)
    expect(att?.pageRange).toEqual({ first: 1, count: 3 });
    expect(gn.pages.map((p) => p.layer?.pdfPage)).toEqual([1, 2, 3]);
    expect(gn.pages.every((p) => p.layer?.attachmentId === att?.id)).toBe(true);
  });

  test("gemischt: Zusatzseiten (liniert/kariert) + Blattseiten", async () => {
    const doc = mkDoc([ruled, ws(1), squared, ws(0), ws(2), ruled]);
    const { r, gn, backgrounds } = await run(doc);
    expect(r.validation.issues).toEqual([]);
    expect(gn.pages.length).toBe(6);
    // 1 Arbeitsblatt + 2 Papiere (ruled dedupliziert)
    expect(gn.attachments.size).toBe(3);
    const wsAtts = [...gn.attachments.values()].filter((a) => a.data && same(a.data, wsPdf));
    expect(wsAtts.length).toBe(1);
    expect(wsAtts[0]?.pageRange).toEqual({ first: 1, count: 3 });
    const layers = gn.pages.map((p) => p.layer);
    expect(layers.map((l) => l?.pdfPage)).toEqual([1, 2, 1, 1, 3, 1]);
    for (const i of [1, 3, 4]) expect(layers[i]?.attachmentId).toBe(wsAtts[0]?.id as string);
    expect(layers[0]?.attachmentId).toBe(layers[5]?.attachmentId as string);
    expect(layers[0]?.attachmentId).not.toBe(layers[2]?.attachmentId as string);
    // pageBackgrounds (für den PDF-Fallback): Blattseiten zeigen auf dieselben Bytes
    const pb = pageBackgrounds(doc, backgrounds);
    expect(pb.map((b) => b.pdfPage)).toEqual([1, 2, 1, 1, 3, 1]);
    expect(pb[1]?.pdf).toBe(pb[3]?.pdf as Uint8Array);
  });
});
