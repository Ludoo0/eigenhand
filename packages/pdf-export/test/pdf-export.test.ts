import { describe, expect, test } from "bun:test";
import type { InkDocument, Page, Stroke } from "@gng/ink-core";
import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, type PDFRef } from "pdf-lib";
import { outlineToSvgPathPt, renderInkPdf, strokeOutlineMm } from "../src/index.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const line = (x1: number, y1: number, x2: number, y2: number, n = 20): Stroke => ({
  points: Array.from({ length: n }, (_, i) => ({
    x: x1 + ((x2 - x1) * i) / (n - 1),
    y: y1 + ((y2 - y1) * i) / (n - 1),
    t: i * 10,
  })),
});
const page = (n: number, background: Page["background"], strokes: Stroke[] = []): Page => ({
  id: uuid(n),
  widthMm: 210,
  heightMm: 297,
  background,
  strokes,
});
const mkDoc = (pages: Page[]): InkDocument => ({
  formatVersion: 1,
  id: uuid(100),
  title: "Testtitel",
  pages,
  pen: { color: "#1a237e", widthMm: 0.5 },
  provenance: {
    engineVersion: "0",
    libraryId: uuid(101),
    seed: 1,
    generatedAt: "2026-01-01T00:00:00.000Z",
  },
});
const ws = (pageIndex: number): Page["background"] => ({
  kind: "worksheet",
  worksheetId: uuid(200),
  pageIndex,
});

/** Anzahl Form-XObjects (eingebettete Seiten) im PDF. */
function countForms(pdf: PDFDocument): number {
  let n = 0;
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && obj.dict.get(PDFName.of("Subtype")) === PDFName.of("Form")) {
      n++;
    }
  }
  return n;
}

describe("renderInkPdf", () => {
  const doc = mkDoc([
    page(1, { kind: "paper", paper: { kind: "squared", cellMm: 5, marginMm: 0 } }, [
      line(10, 10, 100, 40),
    ]),
    page(2, { kind: "paper", paper: { kind: "ruled", lineatur: "adult", marginMm: 0 } }),
    page(3, { kind: "paper", paper: { kind: "blank" } }),
  ]);

  test("3 Seiten, A4-MediaBox", async () => {
    const back = await PDFDocument.load(await renderInkPdf(doc));
    expect(back.getPageCount()).toBe(3);
    for (const p of back.getPages()) {
      const mb = p.getMediaBox();
      expect(Math.abs(mb.width - 595.28)).toBeLessThan(0.01);
      expect(Math.abs(mb.height - 841.89)).toBeLessThan(0.01);
    }
  });

  test("deterministisch", async () => {
    expect(await renderInkPdf(doc)).toEqual(await renderInkPdf(doc));
  });

  test("Metadaten", async () => {
    const back = await PDFDocument.load(await renderInkPdf(doc), { updateMetadata: false });
    expect(back.getTitle()).toBe("Testtitel");
    expect(back.getProducer()).toBe("goodnotes-generator");
    expect(back.getCreator()).toBe("goodnotes-generator");
    expect(back.getAuthor()).toBeUndefined();
    expect(back.getSubject()).toBeUndefined();
    expect(back.getKeywords()).toBeUndefined();
    expect(back.getCreationDate()?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  test("formatVersion ungleich 1 wirft", async () => {
    await expect(renderInkPdf({ ...doc, formatVersion: 2 } as never)).rejects.toThrow();
  });

  test("Arbeitsblatt: Quelle nur einmal eingebettet", async () => {
    const src = await PDFDocument.create();
    for (let i = 0; i < 3; i++) {
      src.addPage([595.28, 841.89]).drawText(`Seite ${i + 1}`, { x: 50, y: 700 });
    }
    const bytes = await src.save();
    const bg2 = { pdf: bytes, pdfPage: 2 };
    const bg3 = { pdf: bytes, pdfPage: 3 };
    const out = await renderInkPdf(mkDoc([page(1, ws(1)), page(2, ws(2)), page(3, ws(1))]), {
      backgrounds: [bg2, bg3, bg2],
    });
    const back = await PDFDocument.load(out);
    expect(back.getPageCount()).toBe(3);
    // 2 verschiedene Quellseiten → genau 2 Form-XObjects
    expect(countForms(back)).toBe(2);

    const two = await renderInkPdf(mkDoc([page(1, ws(1)), page(2, ws(2))]), {
      backgrounds: [bg2, bg3],
    });
    expect((await PDFDocument.load(two)).getPageCount()).toBe(2);
  });

  test("fehlender Hintergrund für Arbeitsblattseite → Fehler", async () => {
    await expect(renderInkPdf(mkDoc([page(1, ws(0))]))).rejects.toThrow();
  });

  test("stampNotice, Alpha-Farbe und Einzelpunkt rendern", async () => {
    const d = mkDoc([
      page(1, { kind: "paper", paper: { kind: "blank" } }, [
        { ...line(10, 10, 50, 10), color: "#ff000080", widthMm: 1 },
        { points: [{ x: 5, y: 5, t: 0 }] },
      ]),
    ]);
    const out = await renderInkPdf(d, { stampNotice: true });
    expect((await PDFDocument.load(out)).getPageCount()).toBe(1);
  });
});

describe("strokeOutlineMm", () => {
  test("gerader Strich: Breite etwa 0,5 mm", () => {
    const poly = strokeOutlineMm(line(0, 10, 50, 10, 101), 0.5);
    const ys = poly.filter((p) => p.x > 24 && p.x < 26).map((p) => p.y);
    const width = Math.max(...ys) - Math.min(...ys);
    expect(width).toBeGreaterThan(0.45);
    expect(width).toBeLessThan(0.55);
  });

  test("Einzelpunkt: Polygon um den Punkt", () => {
    const poly = strokeOutlineMm({ points: [{ x: 30, y: 40, t: 0 }] }, 0.5);
    expect(poly.length).toBeGreaterThan(2);
    for (const p of poly) expect(Math.hypot(p.x - 30, p.y - 40)).toBeLessThan(0.5);
  });

  test("Lage: Pfad in pt liegt oben links (y nach unten)", () => {
    const d = outlineToSvgPathPt(strokeOutlineMm(line(10, 10, 20, 10), 0.5));
    const nums = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    const xs = nums.filter((_, i) => i % 2 === 0);
    const ys = nums.filter((_, i) => i % 2 === 1);
    // 10 mm = 28,35 pt, 20 mm = 56,69 pt
    expect(Math.min(...xs)).toBeGreaterThan(27);
    expect(Math.max(...xs)).toBeLessThan(58);
    expect(Math.min(...ys)).toBeGreaterThan(27);
    expect(Math.max(...ys)).toBeLessThan(30);
  });

  test("Lage im PDF: Strich landet oben links", async () => {
    const d = mkDoc([page(1, { kind: "paper", paper: { kind: "blank" } }, [line(10, 10, 20, 10)])]);
    const back = await PDFDocument.load(await renderInkPdf(d));
    // Content-Streams der Seite (Array von Referenzen) dekodieren
    const contents = back.getPage(0).node.Contents() as unknown as { asArray(): PDFRef[] };
    const text = contents
      .asArray()
      .map((r) => back.context.lookup(r) as PDFRawStream)
      .map((s) => new TextDecoder("latin1").decode(decodePDFRawStream(s).decode()))
      .join("\n");
    // Seitenhöhe als Ursprung plus y-Spiegelung; erster Pfadpunkt bei ca. (28 pt, 28 pt) im
    // gespiegelten System, also oben links
    expect(text).toMatch(/1 0 0 1 0 841\.88\d* cm\n1 0 0 1 0 0 cm\n1 0 0 -1 0 0 cm/);
    const m = /^(\d+(?:\.\d+)?) (\d+(?:\.\d+)?) m$/m.exec(text);
    expect(m).not.toBeNull();
    expect(Number(m?.[1])).toBeLessThan(60);
    expect(Number(m?.[2])).toBeLessThan(60);
  });
});
