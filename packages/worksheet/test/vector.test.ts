import { describe, expect, test } from "bun:test";
import { degrees, PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import { iou } from "../src/merge.ts";
import { closePdf, getPage, loadPdf, pdfjs } from "../src/pdfjs.ts";
import type { FieldSuggestion, RectMm } from "../src/types.ts";
import { analyzeVector, pathDataOf } from "../src/vector.ts";

const PT = 72 / 25.4;
const A4: [number, number] = [210 * PT, 297 * PT];
const H = A4[1];

/** Zeichenhilfen in mm, Ursprung oben links (wie die Ergebnisse). */
function pen(page: PDFPage) {
  const black = rgb(0, 0, 0);
  return {
    line(x1: number, y1: number, x2: number, y2: number, thickness = 0.8) {
      page.drawLine({
        start: { x: x1 * PT, y: H - y1 * PT },
        end: { x: x2 * PT, y: H - y2 * PT },
        thickness,
        color: black,
      });
    },
    rect(x: number, y: number, w: number, h: number) {
      page.drawRectangle({
        x: x * PT,
        y: H - (y + h) * PT,
        width: w * PT,
        height: h * PT,
        borderWidth: 0.8,
        borderColor: black,
      });
    },
    text(s: string, x: number, baseline: number, font: PDFFont, size = 11) {
      page.drawText(s, { x: x * PT, y: H - baseline * PT, size, font, color: black });
    },
  };
}

async function analyze(
  build: (page: PDFPage, font: PDFFont, doc: PDFDocument) => Promise<void> | void,
) {
  const doc = await PDFDocument.create();
  const page = doc.addPage(A4);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  await build(page, font, doc);
  const pdf = await loadPdf(await doc.save());
  try {
    const p = await getPage(pdf, 0);
    const t0 = performance.now();
    const res = await analyzeVector(p, 0);
    return { res, ms: performance.now() - t0 };
  } finally {
    await closePdf(pdf);
  }
}

const ofKind = (fs: FieldSuggestion[], k: FieldSuggestion["kind"]) =>
  fs.filter((f) => f.kind === k);
const bestIou = (fs: FieldSuggestion[], r: RectMm) => Math.max(0, ...fs.map((f) => iou(f.rect, r)));

describe("analyzeVector", () => {
  test("(a) Akzeptanz: 5 Linien, 3 Kästchen, Tabelle 3×2", async () => {
    const tableX = 20;
    const tableY = 200;
    const cw = 50;
    const ch = 15;
    const { res } = await analyze((page, font) => {
      const d = pen(page);
      d.text("Arbeitsblatt Test", 20, 20, font, 16);
      // 3 gezeichnete Linien
      d.line(20, 50, 150, 50);
      d.line(20, 65, 150, 65);
      d.line(20, 80, 150, 80);
      // 2 Unterstrich-Linien als Text
      d.text(`Name: ${"_".repeat(32)}`, 20, 100, font);
      d.text(`Klasse: ${"_".repeat(32)}`, 20, 115, font);
      // 3 Kästchen
      d.rect(20, 140, 25, 18);
      d.rect(60, 140, 25, 18);
      d.rect(100, 140, 25, 18);
      // Tabelle 3 Spalten × 2 Zeilen aus Linien
      for (let r = 0; r <= 2; r++)
        d.line(tableX, tableY + r * ch, tableX + 3 * cw, tableY + r * ch);
      for (let c = 0; c <= 3; c++)
        d.line(tableX + c * cw, tableY, tableX + c * cw, tableY + 2 * ch);
    });
    const lines = ofKind(res.fields, "line");
    const boxes = ofKind(res.fields, "box");
    expect(lines.length).toBeGreaterThanOrEqual(5);
    for (const y of [50, 65, 80, 100, 115])
      expect(lines.some((l) => Math.abs(l.rect.y + l.rect.h - y) < 1)).toBe(true);
    for (const l of lines) expect(l.rect.h).toBeLessThanOrEqual(9);
    // Kästchen
    for (const x of [20, 60, 100])
      expect(bestIou(boxes, { x, y: 140, w: 25, h: 18 })).toBeGreaterThan(0.8);
    // Zellen
    let cells = 0;
    for (let r = 0; r < 2; r++)
      for (let c = 0; c < 3; c++)
        if (bestIou(boxes, { x: tableX + c * cw, y: tableY + r * ch, w: cw, h: ch }) > 0.8) cells++;
    expect(cells).toBe(6);
    expect(boxes.length).toBe(9);
    // Tabellenkanten sind keine line-Felder
    expect(lines.some((l) => Math.abs(l.rect.y + l.rect.h - tableY) < 1)).toBe(false);
    expect(res.hasVectorLines).toBe(true);
    expect(res.hasText).toBe(true);
    expect(res.hasImages).toBe(false);
    expect(res.snap.lines.length).toBeGreaterThanOrEqual(8);
    expect(res.snap.boxes.length).toBeGreaterThanOrEqual(9);
    for (const f of res.fields) {
      expect(f.source).toBe("vector");
      expect(f.linePitchMm).toBeNull();
      expect(f.confidence).toBeGreaterThanOrEqual(0.7);
    }
  });

  test("(b) Lückentext mit kurzer Folge → gap", async () => {
    const { res } = await analyze((page, font) => {
      pen(page).text("Das Wetter ist heute ______ und morgen kalt.", 20, 60, font);
    });
    const gaps = ofKind(res.fields, "gap");
    expect(gaps.length).toBe(1);
    expect(ofKind(res.fields, "line").length).toBe(0);
    const g = gaps[0] as FieldSuggestion;
    expect(Math.abs(g.rect.y + g.rect.h - 60)).toBeLessThan(0.5);
    expect(g.rect.w).toBeGreaterThan(10);
    expect(g.rect.w).toBeLessThan(16);
    expect(g.confidence).toBeCloseTo(0.7);
  });

  test("(b2) Lücke als flaches Rechteck in der Textzeile → gap", async () => {
    const { res } = await analyze((page, font) => {
      const d = pen(page);
      d.text("Eis schmilzt bei", 20, 60, font);
      d.rect(52, 54, 30, 6.8);
      d.text("Grad.", 84, 60, font);
    });
    expect(ofKind(res.fields, "box").length).toBe(0);
    expect(ofKind(res.fields, "line").length).toBe(0);
    const gaps = ofKind(res.fields, "gap");
    expect(gaps.length).toBe(1);
    expect(iou((gaps[0] as FieldSuggestion).rect, { x: 52, y: 54, w: 30, h: 6.8 })).toBeGreaterThan(
      0.8,
    );
  });

  test("(b3) Punktfolge im Fließtext → gap", async () => {
    const { res } = await analyze((page, font) => {
      const d = pen(page);
      d.text(`${".".repeat(30)} finden. Im Lexikon kannst du das`, 20, 60, font);
      d.text("Die Antwort ist . . . . . und mehr.", 20, 75, font);
    });
    const gaps = ofKind(res.fields, "gap");
    expect(gaps.length).toBe(2);
    expect(ofKind(res.fields, "line").length).toBe(0);
  });

  test("(b4) gestrichelte Ankreuzkästchen (offene Ecken) untereinander → singleChar", async () => {
    const { res } = await analyze((page, font) => {
      const d = pen(page);
      for (let i = 0; i < 3; i++) {
        const y = 80 + i * 9;
        // 2,8-mm-Kästchen aus vier kurzen Strichen, Ecken offen
        d.line(29.8, y, 30.9, y, 0.5);
        d.line(29.8, y + 2.8, 30.9, y + 2.8, 0.5);
        d.line(28.9, y + 0.8, 28.9, y + 2.0, 0.5);
        d.line(31.7, y + 0.8, 31.7, y + 2.0, 0.5);
        d.text(`Antwort ${i + 1}`, 35, y + 2.6, font);
      }
    });
    const boxes = ofKind(res.fields, "box");
    expect(boxes.length).toBe(3);
    for (const b of boxes) {
      expect(b.singleChar).toBe(true);
      expect(b.rect.w).toBeGreaterThan(2.4);
      expect(b.rect.w).toBeLessThan(3.2);
    }
  });

  test("(b5) gestrichelter Infokasten mit mehreren Textzeilen ist kein Feld", async () => {
    const { res } = await analyze((page, font) => {
      page.drawRectangle({
        x: 20 * PT,
        y: H - 150 * PT,
        width: 160 * PT,
        height: 45 * PT,
        borderWidth: 2,
        borderColor: rgb(0.9, 0, 0),
        borderDashArray: [12, 12],
      });
      const d = pen(page);
      d.text("Hier kommst du zur Startseite:", 60, 120, font);
      d.text("https://www.example.org", 60, 127, font);
    });
    expect(ofKind(res.fields, "box").length).toBe(0);
    expect(ofKind(res.fields, "line").length).toBe(0);
  });

  test("(c) Karo-Bereich 5 mm → ein grid_area", async () => {
    const { res } = await analyze((page) => {
      const d = pen(page);
      for (let i = 0; i <= 10; i++) d.line(30, 100 + i * 5, 130, 100 + i * 5, 0.3);
      for (let i = 0; i <= 20; i++) d.line(30 + i * 5, 100, 30 + i * 5, 150, 0.3);
    });
    const grids = ofKind(res.fields, "grid_area");
    expect(grids.length).toBe(1);
    expect(res.fields.length).toBe(1);
    const g = grids[0] as FieldSuggestion;
    expect(g.linePitchMm).toBeCloseTo(5, 1);
    expect(iou(g.rect, { x: 30, y: 100, w: 100, h: 50 })).toBeGreaterThan(0.9);
  });

  test("(d) Zelle mit Text wird ausgeschlossen, Einzelzeichen-Kästchen erkannt", async () => {
    const { res } = await analyze((page, font) => {
      const d = pen(page);
      for (let r = 0; r <= 2; r++) d.line(20, 50 + r * 12, 120, 50 + r * 12);
      for (let c = 0; c <= 2; c++) d.line(20 + c * 50, 50, 20 + c * 50, 74);
      d.text("Frage", 25, 58, font);
      // Ziffernkästchen 6 mm nebeneinander
      d.text("PLZ:", 20, 105, font);
      for (let i = 0; i < 5; i++) d.rect(35 + i * 7, 100, 6, 6);
    });
    const boxes = ofKind(res.fields, "box");
    const cells = boxes.filter((b) => b.rect.y < 80);
    expect(cells.length).toBe(3);
    expect(bestIou(cells, { x: 20, y: 50, w: 50, h: 12 })).toBeLessThan(0.5);
    const digits = boxes.filter((b) => b.rect.y > 90);
    expect(digits.length).toBe(5);
    for (const b of digits) expect(b.singleChar).toBe(true);
  });

  test("(e) Seite nur mit Bild → hasImages, keine Vektorlinien", async () => {
    const png = Uint8Array.from(
      atob(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      ),
      (c) => c.charCodeAt(0),
    );
    const { res } = await analyze(async (page, _font, doc) => {
      const img = await doc.embedPng(png);
      page.drawImage(img, { x: 20 * PT, y: 50 * PT, width: 150 * PT, height: 200 * PT });
    });
    expect(res.hasImages).toBe(true);
    expect(res.hasVectorLines).toBe(false);
    expect(res.hasText).toBe(false);
    expect(res.fields.length).toBe(0);

    const { res: plain } = await analyze((page, font) => pen(page).text("Nur Text", 20, 30, font));
    expect(plain.hasText).toBe(true);
    expect(plain.hasImages).toBe(false);
    expect(plain.hasVectorLines).toBe(false);
  });

  test("(f) Struktur der constructPath-Argumente (pdfjs-Update-Schutz)", async () => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([595, 842]);
    p.drawLine({ start: { x: 100, y: 700 }, end: { x: 300, y: 700 }, thickness: 1 });
    p.drawRectangle({ x: 100, y: 500, width: 50, height: 30, borderWidth: 1 });
    const pdf = await loadPdf(await doc.save());
    try {
      const pg = await getPage(pdf, 0);
      const ol = await pg.getOperatorList();
      const idx = ol.fnArray.flatMap((fn, i) => (fn === pdfjs.OPS.constructPath ? [i] : []));
      expect(idx.length).toBe(2);
      for (const i of idx) {
        const args = ol.argsArray[i] as unknown[];
        expect(args.length).toBe(3);
        expect(typeof args[0]).toBe("number");
        expect([pdfjs.OPS.stroke, pdfjs.OPS.fillStroke]).toContain(args[0] as number);
        expect(Array.isArray(args[1])).toBe(true);
        expect((args[1] as unknown[])[0]).toBeInstanceOf(Float32Array);
        expect((args[2] as ArrayLike<number>).length).toBe(4);
      }
      // Linie: moveTo(0) … lineTo(1) in Benutzerkoordinaten
      const line = Array.from(pathDataOf(ol.argsArray[idx[0] as number]) ?? []);
      expect(line[0]).toBe(0);
      expect(line.slice(-3)).toEqual([1, 300, 700]);
      // Rechteck: per eigenem cm verschoben, Pfad beginnt bei 0,0 und endet mit closePath(4)
      const rect = Array.from(pathDataOf(ol.argsArray[idx[1] as number]) ?? []);
      expect(rect.slice(0, 3)).toEqual([0, 0, 0]);
      expect(rect[rect.length - 1]).toBe(4);
      expect(rect.filter((v, i) => i % 3 === 0 && v === 1).length).toBeGreaterThanOrEqual(3);
      expect(ol.fnArray.includes(pdfjs.OPS.transform)).toBe(true);
    } finally {
      await closePdf(pdf);
    }
  });

  test("große Operatorliste bleibt schnell (Messwert)", async () => {
    const { res, ms } = await analyze((page) => {
      const d = pen(page);
      for (let i = 0; i < 3000; i++) {
        const x = 10 + (i % 30) * 6;
        const y = 10 + Math.floor(i / 30) * 2.7;
        d.line(x, y, x + 4, y + 0.1 * (i % 3), 0.2);
      }
    });
    expect(res.hasVectorLines).toBe(true);
    console.log(`analyzeVector 3000 Segmente: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(2000);
  });

  test("gedrehte Seite: Ergebnis in Ansichtskoordinaten", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([A4[1], A4[0]]); // quer im PDF
    page.setRotation(degrees(90));
    // Linie, die nach Drehung um 90° waagerecht ist: im PDF senkrecht
    page.drawLine({ start: { x: 200, y: 100 }, end: { x: 200, y: 400 }, thickness: 1 });
    const pdf = await loadPdf(await doc.save());
    try {
      const p = await getPage(pdf, 0);
      const res = await analyzeVector(p, 0);
      const lines = ofKind(res.fields, "line");
      expect(lines.length).toBe(1);
      expect((lines[0] as FieldSuggestion).rect.w).toBeCloseTo(300 / PT, 0);
    } finally {
      await closePdf(pdf);
    }
  });
});
