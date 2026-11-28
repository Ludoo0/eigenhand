import { beforeAll, expect, test } from "bun:test";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { getCv, initCv, release } from "../src/cv.ts";
import { iou } from "../src/merge.ts";
import { closePdf, getPage, loadPdf } from "../src/pdfjs.ts";
import { analyzeRaster, type RasterResult } from "../src/raster.ts";
import { type GrayImage, renderPageGray } from "../src/rasterize.ts";
import type { FieldKind, RectMm } from "../src/types.ts";

const PT = 72 / 25.4;
const PAGE_W = 210;
const PAGE_H = 297;

/** Synthetisches Arbeitsblatt; alle Maße in mm, y von oben. */
async function buildSheet(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_W * PT, PAGE_H * PT]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const black = rgb(0, 0, 0);
  const line = (x1: number, y1: number, x2: number, y2: number, t = 0.5, c = black) =>
    page.drawLine({
      start: { x: x1 * PT, y: (PAGE_H - y1) * PT },
      end: { x: x2 * PT, y: (PAGE_H - y2) * PT },
      thickness: t,
      color: c,
    });
  const rect = (x: number, y: number, w: number, h: number) =>
    page.drawRectangle({
      x: x * PT,
      y: (PAGE_H - y - h) * PT,
      width: w * PT,
      height: h * PT,
      borderColor: black,
      borderWidth: 0.6,
    });
  const text = (s: string, x: number, yBase: number, size = 11) =>
    page.drawText(s, { x: x * PT, y: (PAGE_H - yBase) * PT, size, font, color: black });

  text("1) Beantworte die Fragen.", 20, 22);
  // Drei Antwortlinien (150 mm, 10 mm Abstand)
  for (const y of [40, 50, 60]) line(30, y, 180, y);
  // Lückentext: kurze Linie nach Text
  text("Datum:", 120, 75);
  line(136, 75, 180, 75);
  // Vier Ankreuzkästchen 6 mm
  for (const x of [30, 40, 50, 60]) rect(x, 85, 6, 6);
  // Großer Kasten
  rect(30, 100, 80, 30);
  // Tabelle 3×2 (40×12 mm Zellen), Text in Zelle (0,0)
  for (let r = 0; r <= 2; r++) line(30, 140 + r * 12, 150, 140 + r * 12, 0.6);
  for (let c = 0; c <= 3; c++) line(30 + c * 40, 140, 30 + c * 40, 164, 0.6);
  text("Name", 33, 149);
  // Hellgraues Karo 5 mm, 100×40 mm
  const grey = rgb(0.78, 0.78, 0.78);
  for (let y = 175; y <= 215; y += 5) line(30, y, 130, y, 0.3, grey);
  for (let x = 30; x <= 130; x += 5) line(x, 175, x, 215, 0.3, grey);
  // Aufgabe mit Freifläche darunter
  text("2) Zeichne ein Haus.", 20, 230);
  return doc.save();
}

let res: RasterResult;
let ms = 0;
let sheetGray: GrayImage;

beforeAll(async () => {
  await initCv();
  const pdf = await buildSheet();
  const doc = await loadPdf(pdf);
  try {
    const page = await getPage(doc, 0);
    const gray = await renderPageGray(doc, page, 200);
    sheetGray = gray;
    const pxPerMm = gray.width / PAGE_W;
    await analyzeRaster(gray, pxPerMm, 0); // warm-up
    const t = performance.now();
    res = await analyzeRaster(gray, pxPerMm, 0);
    ms = performance.now() - t;
    console.log(
      `analyzeRaster 200 dpi ${gray.width}x${gray.height}: ${ms.toFixed(0)} ms, ${res.fields.length} fields`,
    );
  } finally {
    await closePdf(doc);
  }
}, 30000);

function best(kind: FieldKind, want: RectMm): number {
  return Math.max(0, ...res.fields.filter((f) => f.kind === kind).map((f) => iou(f.rect, want)));
}

test("raster: Antwortlinien als line (Höhe = Abstand darüber, max. 9 mm)", () => {
  for (const y of [40, 50, 60])
    expect(best("line", { x: 30, y: y - 9, w: 150, h: 9 })).toBeGreaterThan(0.5);
  const l = res.fields.find((f) => f.kind === "line" && Math.abs(f.rect.y + f.rect.h - 50) < 1);
  expect(l?.confidence).toBeGreaterThanOrEqual(0.6);
  expect(res.snap.lines.some((s) => Math.abs(s.y - 40) < 0.7 && s.x2 - s.x1 > 140)).toBe(true);
});

test("raster: kurze Linie neben Text → gap", () => {
  expect(best("gap", { x: 136, y: 70, w: 44, h: 5 })).toBeGreaterThan(0.5);
});

test("raster: Ankreuzkästchen → box singleChar", () => {
  const small = res.fields.filter((f) => f.kind === "box" && f.singleChar);
  expect(small.length).toBe(4);
  for (const x of [30, 40, 50, 60])
    expect(best("box", { x, y: 85, w: 6, h: 6 })).toBeGreaterThan(0.5);
});

test("raster: großer Kasten und Tabellenzellen (Zelle mit Text ausgenommen)", () => {
  expect(best("box", { x: 30, y: 100, w: 80, h: 30 })).toBeGreaterThan(0.5);
  const cells: RectMm[] = [];
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 3; c++) cells.push({ x: 30 + c * 40, y: 140 + r * 12, w: 40, h: 12 });
  const [withText, ...empty] = cells;
  for (const c of empty) expect(best("box", c)).toBeGreaterThan(0.5);
  expect(best("box", withText as RectMm)).toBeLessThan(0.3);
  // Tabellenkanten sind keine line-Felder
  expect(best("line", { x: 30, y: 131, w: 120, h: 9 })).toBeLessThan(0.3);
});

test("raster: hellgraues Karo → ein grid_area mit Pitch 5 mm", () => {
  const grids = res.fields.filter((f) => f.kind === "grid_area");
  expect(grids.length).toBe(1);
  const g = grids[0];
  expect(iou(g?.rect as RectMm, { x: 30, y: 175, w: 100, h: 40 })).toBeGreaterThan(0.5);
  expect(Math.abs((g?.linePitchMm ?? 0) - 5)).toBeLessThan(0.3);
  // keine Einzelkästchen im Karo
  expect(
    res.fields.filter((f) => f.kind === "box" && f.rect.y > 174 && f.rect.y < 216).length,
  ).toBe(0);
});

test("raster: Freifläche unter Aufgabe mit niedriger Konfidenz", () => {
  const free = res.fields.filter((f) => f.kind === "free");
  const below = free.find((f) => f.rect.y > 229 && f.rect.y < 236 && f.rect.h > 30);
  expect(below).toBeDefined();
  for (const f of free) expect(f.confidence).toBeLessThanOrEqual(0.4);
  for (const f of res.fields) expect(f.source).toBe("raster");
});

test("raster: Zeitbudget < 1,5 s bei 200 dpi", () => {
  expect(ms).toBeLessThan(1500);
});

async function renderGray(pdf: Uint8Array, dpi: number): Promise<GrayImage> {
  const doc = await loadPdf(pdf);
  try {
    return await renderPageGray(doc, await getPage(doc, 0), dpi);
  } finally {
    await closePdf(doc);
  }
}

test("raster: kleine (auch gestrichelte) Kästchen 2,8 mm", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([PAGE_W * PT, PAGE_H * PT]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const box = (x: number, y: number, s: number, dashed: boolean) =>
    page.drawRectangle({
      x: x * PT,
      y: (PAGE_H - y - s) * PT,
      width: s * PT,
      height: s * PT,
      borderColor: rgb(0, 0, 0),
      borderWidth: 0.5,
      borderDashArray: dashed ? [1.5, 1] : undefined,
    });
  const want: RectMm[] = [];
  for (let i = 0; i < 5; i++) {
    box(30 + i * 5, 50, 2.8, true);
    want.push({ x: 30 + i * 5, y: 50, w: 2.8, h: 2.8 });
    box(30, 70 + i * 6, 2.8, false);
    want.push({ x: 30, y: 70 + i * 6, w: 2.8, h: 2.8 });
    page.drawText(`Antwort ${i + 1}`, {
      x: 35 * PT,
      y: (PAGE_H - 72.6 - i * 6) * PT,
      size: 10,
      font,
    });
  }
  page.drawText("Dokument Daten ODER Bob", { x: 30 * PT, y: (PAGE_H - 120) * PT, size: 18, font });
  const r = await analyzeRaster(await renderGray(await doc.save(), 200), 200 / 25.4, 0);
  const boxes = r.fields.filter((f) => f.kind === "box");
  for (const w of want)
    expect(Math.max(0, ...boxes.map((b) => iou(b.rect, w)))).toBeGreaterThan(0.5);
  expect(boxes.length).toBe(want.length); // keine Buchstaben-Punzen (O, D, B …)
  expect(boxes.every((b) => b.singleChar)).toBe(true);
});

test("raster: Scan mit 1,2° Schräglage und Rauschen", async () => {
  const cv = await getCv();
  const { width: W, height: H } = sheetGray;
  const pxPerMm = W / PAGE_W;
  const src = new cv.Mat(H, W, cv.CV_8UC1);
  const dst = new cv.Mat();
  const M = cv.getRotationMatrix2D(new cv.Point(W / 2, H / 2), -1.2, 1);
  let gray: GrayImage;
  let m: number[];
  try {
    src.data.set(sheetGray.data);
    cv.warpAffine(
      src,
      dst,
      M,
      new cv.Size(W, H),
      cv.INTER_LINEAR,
      cv.BORDER_CONSTANT,
      new cv.Scalar(255),
    );
    const d = new Uint8Array(dst.data);
    let seed = 7;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      d[i] = Math.max(
        0,
        Math.min(255, Math.round((d[i] as number) * 0.95 + (seed / 2 ** 32 - 0.5) * 24)),
      );
    }
    gray = { data: d, width: W, height: H };
    m = Array.from(M.data64F as Float64Array);
  } finally {
    release(src, dst, M);
  }
  /** Wahrheit: Mittelpunkt mitdrehen, Größe bleibt. */
  const rot = (r: RectMm): RectMm => {
    const cx = (r.x + r.w / 2) * pxPerMm;
    const cy = (r.y + r.h / 2) * pxPerMm;
    const nx = ((m[0] as number) * cx + (m[1] as number) * cy + (m[2] as number)) / pxPerMm;
    const ny = ((m[3] as number) * cx + (m[4] as number) * cy + (m[5] as number)) / pxPerMm;
    return { x: nx - r.w / 2, y: ny - r.h / 2, w: r.w, h: r.h };
  };
  const t = performance.now();
  const r = await analyzeRaster(gray, pxPerMm, 0);
  console.log(`analyzeRaster rotated+noise: ${(performance.now() - t).toFixed(0)} ms`);
  const bestIn = (kind: FieldKind, want: RectMm) =>
    Math.max(0, ...r.fields.filter((f) => f.kind === kind).map((f) => iou(f.rect, rot(want))));
  for (const x of [30, 40, 50, 60])
    expect(bestIn("box", { x, y: 85, w: 6, h: 6 })).toBeGreaterThan(0.5);
  for (let c = 0; c < 3; c++)
    expect(bestIn("box", { x: 30 + c * 40, y: 152, w: 40, h: 12 })).toBeGreaterThan(0.5);
  for (const y of [40, 50, 60])
    expect(bestIn("line", { x: 30, y: y - 9, w: 150, h: 9 })).toBeGreaterThan(0.5);
  expect(bestIn("grid_area", { x: 30, y: 175, w: 100, h: 40 })).toBeGreaterThan(0.5);
  expect(bestIn("gap", { x: 136, y: 71, w: 44, h: 4 })).toBeGreaterThan(0.4);
});
