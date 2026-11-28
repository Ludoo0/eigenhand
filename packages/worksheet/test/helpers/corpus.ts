/**
 * Synthetischer Test-Korpus für die Felderkennung (Messskript und Tests).
 * Alles wird deterministisch aus Code erzeugt (pdf-lib, Helvetica, feste Koordinaten, PRNG mit Seed).
 * Die Wahrheit (`TruthField`) wird aus denselben Koordinaten berechnet, mit denen gezeichnet wird.
 *
 * Feldregeln der Wahrheit (mm, Ursprung oben links):
 * - line: von der Linie nach oben, Höhe = min(9, Abstand zur nächsten Linie/Text darüber)
 * - gap: Textzeilenhöhe über dem Unterstrich im Fließtext
 * - box: Rechteck bzw. leere Tabellenzelle
 * - grid_area: Rasterfläche (Karo) mit `linePitchMm`
 * - free: Freifläche unter einem Aufgabenbuchstaben
 */
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import { getCv } from "../../src/cv.ts";
import { imagesToPdf } from "../../src/normalize.ts";
import { closePdf, getPage, loadPdf, MM_PER_PT, PT_PER_MM } from "../../src/pdfjs.ts";
import { rasterizePage } from "../../src/rasterize.ts";
import type { Corners, FieldKind, ImagePage, PageSizeMm } from "../../src/types.ts";

export interface TruthField {
  pageIndex: number;
  kind: FieldKind;
  /** mm, oben links */
  rect: { x: number; y: number; w: number; h: number };
  linePitchMm?: number;
}

export interface SyntheticSheet {
  slug: string;
  pdf: Uint8Array;
  truth: TruthField[];
  pageSizeMm: { widthMm: number; heightMm: number };
}

const A4_W = 210;
const A4_H = 297;

/** Deterministische PRNG (mulberry32), Werte in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Zeichenhelfer: alle Koordinaten in mm, y nach unten. */
class Sheet {
  readonly truth: TruthField[] = [];
  private constructor(
    readonly doc: PDFDocument,
    readonly page: PDFPage,
    readonly font: PDFFont,
    readonly bold: PDFFont,
  ) {}

  static async create(): Promise<Sheet> {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const page = doc.addPage([A4_W * PT_PER_MM, A4_H * PT_PER_MM]);
    return new Sheet(doc, page, font, bold);
  }

  private py(y: number): number {
    return (A4_H - y) * PT_PER_MM;
  }

  /** Text mit Grundlinie bei `baseline`; liefert die Breite in mm. */
  text(x: number, baseline: number, s: string, sizePt = 12, bold = false): number {
    const font = bold ? this.bold : this.font;
    this.page.drawText(s, {
      x: x * PT_PER_MM,
      y: this.py(baseline),
      size: sizePt,
      font,
      color: rgb(0, 0, 0),
    });
    return font.widthOfTextAtSize(s, sizePt) * MM_PER_PT;
  }

  widthOf(s: string, sizePt = 12): number {
    return this.font.widthOfTextAtSize(s, sizePt) * MM_PER_PT;
  }

  hline(x1: number, x2: number, y: number, widthPt = 0.6, gray = 0): void {
    this.page.drawLine({
      start: { x: x1 * PT_PER_MM, y: this.py(y) },
      end: { x: x2 * PT_PER_MM, y: this.py(y) },
      thickness: widthPt,
      color: rgb(gray, gray, gray),
    });
  }

  vline(x: number, y1: number, y2: number, widthPt = 0.6, gray = 0): void {
    this.page.drawLine({
      start: { x: x * PT_PER_MM, y: this.py(y1) },
      end: { x: x * PT_PER_MM, y: this.py(y2) },
      thickness: widthPt,
      color: rgb(gray, gray, gray),
    });
  }

  rect(x: number, y: number, w: number, h: number, widthPt = 0.6): void {
    this.page.drawRectangle({
      x: x * PT_PER_MM,
      y: this.py(y + h),
      width: w * PT_PER_MM,
      height: h * PT_PER_MM,
      borderWidth: widthPt,
      borderColor: rgb(0, 0, 0),
    });
  }

  /** Schreiblinie mit Wahrheit: Höhe = min(9, Abstand nach oben bis `above`). */
  writingLine(x1: number, x2: number, y: number, above: number): void {
    this.hline(x1, x2, y);
    const h = Math.min(9, y - above);
    this.truth.push({ pageIndex: 0, kind: "line", rect: { x: x1, y: y - h, w: x2 - x1, h } });
  }

  box(x: number, y: number, w: number, h: number): void {
    this.rect(x, y, w, h);
    this.truth.push({ pageIndex: 0, kind: "box", rect: { x, y, w, h } });
  }

  /** Tabellenraster; leere Zellen (laut `emptyCell`) werden zu Wahrheit-Boxen. */
  table(
    x0: number,
    y0: number,
    colW: number[],
    rowH: number[],
    emptyCell: (r: number, c: number) => boolean,
  ): void {
    const totalW = colW.reduce((a, b) => a + b, 0);
    const totalH = rowH.reduce((a, b) => a + b, 0);
    let y = y0;
    for (const h of [0, ...rowH]) {
      y += h;
      this.hline(x0, x0 + totalW, y);
    }
    let x = x0;
    for (const w of [0, ...colW]) {
      x += w;
      this.vline(x, y0, y0 + totalH);
    }
    let cy = y0;
    rowH.forEach((h, r) => {
      let cx = x0;
      colW.forEach((w, c) => {
        if (emptyCell(r, c))
          this.truth.push({ pageIndex: 0, kind: "box", rect: { x: cx, y: cy, w, h } });
        cx += w;
      });
      cy += h;
    });
  }

  async finish(slug: string): Promise<SyntheticSheet> {
    this.doc.setProducer("goodnotes-generator-test");
    const pdf = await this.doc.save({ useObjectStreams: false });
    return { slug, pdf, truth: this.truth, pageSizeMm: { widthMm: A4_W, heightMm: A4_H } };
  }
}

/** Unterstrich-Lücke im Fließtext: Wahrheit = Textzeilenhöhe über dem Strich (gap) bzw. 9 mm (line). */
function gapText(
  s: Sheet,
  x: number,
  baseline: number,
  underscores: number,
  kind: "gap" | "line",
  sizePt = 12,
): number {
  const str = "_".repeat(underscores);
  const w = s.text(x, baseline, str, sizePt);
  const lineY = baseline + 0.5;
  if (kind === "gap") {
    const h = sizePt * MM_PER_PT;
    s.truth.push({ pageIndex: 0, kind: "gap", rect: { x, y: lineY - h, w, h } });
  } else {
    s.truth.push({ pageIndex: 0, kind: "line", rect: { x, y: lineY - 9, w, h: 9 } });
  }
  return w;
}

async function writingLines(): Promise<SyntheticSheet> {
  const s = await Sheet.create();
  s.text(20, 22, "Arbeitsblatt Deutsch: Schreiben", 18, true);
  const tasks: [string, number][] = [
    ["1. Beschreibe deinen Schulweg.", 4],
    ["2. Was hast du am Wochenende gemacht?", 5],
    ["3. Schreibe drei Sätze über dein Haustier.", 3],
    ["4. Erfinde eine kurze Geschichte.", 4],
  ];
  let y = 40;
  for (const [title, n] of tasks) {
    s.text(20, y, title, 12);
    let above = y;
    for (let i = 0; i < n; i++) {
      const ly = y + 12 + i * 9;
      s.writingLine(20, 190, ly, above);
      above = ly;
    }
    y += 12 + (n - 1) * 9 + 16;
  }
  return s.finish("writing-lines");
}

async function quiz(): Promise<SyntheticSheet> {
  const s = await Sheet.create();
  s.text(20, 22, "Quiz: Tiere und Pflanzen", 18, true);
  const questions: [string, string[]][] = [
    ["1. Welches Tier ist ein Säugetier?", ["Delfin", "Forelle", "Eidechse"]],
    ["2. Was braucht eine Pflanze zum Wachsen?", ["Licht", "Wasser", "Luft", "Alles davon"]],
    ["3. Welche Farbe hat Chlorophyll?", ["Rot", "Grün", "Blau"]],
    ["4. Wie viele Beine hat eine Spinne?", ["6", "8", "10", "12"]],
    ["5. Wo leben Eisbären?", ["Arktis", "Antarktis", "Wüste"]],
  ];
  let y = 42;
  for (const [q, opts] of questions) {
    s.text(20, y, q, 12);
    opts.forEach((o, i) => {
      const by = y + 5 + i * 8;
      s.box(25, by - 1.5, 4.5, 4.5);
      s.text(33, by + 2, o, 11);
    });
    y += 5 + opts.length * 8 + 10;
  }
  return s.finish("quiz-checkboxes");
}

async function table(): Promise<SyntheticSheet> {
  const s = await Sheet.create();
  s.text(20, 22, "Tabelle: Mein Tagesablauf", 18, true);
  const colW = [42, 42, 42, 42];
  const rowH = [10, 16, 16, 16, 16];
  s.table(21, 40, colW, rowH, (r, c) => r > 0 && c > 0);
  ["Tag", "Morgens", "Mittags", "Abends"].forEach((h, c) => {
    s.text(21 + c * 42 + 3, 40 + 7, h, 11, true);
  });
  ["Montag", "Dienstag", "Mittwoch", "Donnerstag"].forEach((d, r) => {
    s.text(24, 40 + 10 + r * 16 + 10, d, 11);
  });
  s.text(21, 40 + 74 + 14, "Trage ein, was du zu den Zeiten machst.", 11);
  return s.finish("table");
}

async function gridArea(): Promise<SyntheticSheet> {
  const s = await Sheet.create();
  s.text(20, 22, "Mathematik: Rechnen im Heft", 18, true);
  s.text(20, 38, "Rechne im Karo. Schreibe untereinander.", 12);
  const gx = 15;
  const gy = 50;
  const gw = 180;
  const gh = 100;
  const pitch = 5;
  for (let i = 0; i <= gw / pitch; i++) s.vline(gx + i * pitch, gy, gy + gh, 0.3, 0.75);
  for (let j = 0; j <= gh / pitch; j++) s.hline(gx, gx + gw, gy + j * pitch, 0.3, 0.75);
  s.truth.push({
    pageIndex: 0,
    kind: "grid_area",
    rect: { x: gx, y: gy, w: gw, h: gh },
    linePitchMm: pitch,
  });
  s.text(20, 170, "Ergebnisse:", 12, true);
  ["a)", "b)", "c)"].forEach((l, i) => {
    const x = 20 + i * 62;
    s.text(x, 188, l, 12);
    s.box(x + 8, 180, 30, 15);
  });
  return s.finish("grid-calc");
}

async function cloze(): Promise<SyntheticSheet> {
  const s = await Sheet.create();
  s.text(20, 22, "Lückentext: Der Herbst", 18, true);
  s.text(20, 38, "Name:", 12);
  gapText(s, 20 + s.widthOf("Name: "), 38, 30, "line");
  const rows: (string | number)[][] = [
    ["Im", 8, "färben sich die Blätter bunt."],
    ["Die", 9, "fallen von den", 8, "und liegen am Boden."],
    ["Viele", 10, "ziehen im Herbst nach Süden."],
    ["Die Tage werden", 7, "und die Nächte werden länger."],
    ["Kinder lassen gerne", 9, "steigen, wenn der Wind weht."],
    ["Im Garten ernten wir", 8, "und", 8, "von den Bäumen."],
  ];
  let y = 60;
  for (const row of rows) {
    let x = 20;
    for (const part of row) {
      if (typeof part === "string") x += s.text(x, y, part, 12) + s.widthOf(" ", 12);
      else x += gapText(s, x, y, part, "gap") + s.widthOf(" ", 12);
    }
    y += 14;
  }
  return s.finish("cloze-gaps");
}

async function mixed(): Promise<SyntheticSheet> {
  const s = await Sheet.create();
  s.text(20, 22, "Sachunterricht: Wiederholung", 18, true);
  s.text(20, 36, "Name:", 12);
  gapText(s, 20 + s.widthOf("Name: "), 36, 28, "line");
  // 1. Schreiblinien
  s.text(20, 54, "1. Erkläre den Wasserkreislauf.", 12);
  let above = 54;
  for (let i = 0; i < 3; i++) {
    const ly = 66 + i * 9;
    s.writingLine(20, 190, ly, above);
    above = ly;
  }
  // 2. Boxen
  s.text(20, 104, "2. Trage die Zahlen ein.", 12);
  s.box(25, 110, 30, 14);
  s.box(65, 110, 30, 14);
  s.box(105, 110, 30, 14);
  // 3. Tabelle 3x2 (leer)
  s.text(20, 138, "3. Fülle die Tabelle aus.", 12);
  s.table(20, 144, [56, 56, 56], [14, 14], () => true);
  // 4. Freifläche
  s.text(20, 188, "4. a) Zeichne den Aufbau einer Blume.", 12);
  s.truth.push({ pageIndex: 0, kind: "free", rect: { x: 20, y: 193, w: 170, h: 60 } });
  return s.finish("mixed");
}

/** Sechs deterministische A4-Blätter mit exakter Wahrheit. */
export async function buildSyntheticCorpus(): Promise<SyntheticSheet[]> {
  return [
    await writingLines(),
    await quiz(),
    await table(),
    await gridArea(),
    await cloze(),
    await mixed(),
  ];
}

// ---------------------------------------------------------------------------
// Scan- und Foto-Varianten
// ---------------------------------------------------------------------------

function gauss(rnd: () => number): number {
  // Irwin-Hall mit drei Summanden, zentriert und auf Varianz 1 skaliert
  return (rnd() + rnd() + rnd() - 1.5) * 2;
}

/** Wahrheit um den Seitenmittelpunkt mitdrehen (nur Mittelpunkt, Breite/Höhe bleiben). */
function rotateTruth(truth: TruthField[], size: PageSizeMm, deg: number): TruthField[] {
  const th = (deg * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const cx = size.widthMm / 2;
  const cy = size.heightMm / 2;
  return truth.map((t) => {
    const mx = t.rect.x + t.rect.w / 2 - cx;
    const my = t.rect.y + t.rect.h / 2 - cy;
    // sharp: positiver Winkel = im Uhrzeigersinn (y nach unten)
    const nx = cx + mx * cos - my * sin;
    const ny = cy + mx * sin + my * cos;
    return {
      ...t,
      rect: { x: nx - t.rect.w / 2, y: ny - t.rect.h / 2, w: t.rect.w, h: t.rect.h },
    };
  });
}

async function pageCount(pdf: Uint8Array): Promise<number> {
  const doc = await loadPdf(pdf);
  try {
    return doc.numPages;
  } finally {
    await closePdf(doc);
  }
}

export interface ScanOptions {
  seed: number;
  /** Drehung in Grad (Default 1) */
  rotationDeg?: number;
  /** Rauschen: Standardabweichung in Graustufen (Default 6) */
  noise?: number;
  dpi?: number;
}

/**
 * Simulierter Scan: Seite rastern, leicht drehen (weißer Rand, zurück auf Originalgröße geschnitten),
 * leicht vergrauen, Rauschen, als Bild-PDF mit gleicher Seitengröße.
 * Die Wahrheit wird um den Seitenmittelpunkt mitgedreht (Mittelpunkte verschoben, Größe unverändert);
 * bei 1° sind das höchstens ca. 2,6 mm am Seitenrand.
 */
export async function toScanVariant(
  sheet: SyntheticSheet,
  opts: ScanOptions,
): Promise<SyntheticSheet> {
  const rotationDeg = opts.rotationDeg ?? 1;
  const noise = opts.noise ?? 6;
  const dpi = opts.dpi ?? 200;
  const rnd = mulberry32(opts.seed);
  const n = await pageCount(sheet.pdf);
  const pages: ImagePage[] = [];
  for (let i = 0; i < n; i++) {
    const png = await rasterizePage(sheet.pdf, i, { dpi, format: "png" });
    const rotated = await sharp(png.bytes)
      .greyscale()
      .rotate(rotationDeg, { background: "#ffffff" })
      .png()
      .toBuffer();
    const meta = await sharp(rotated).metadata();
    const left = Math.max(0, Math.round(((meta.width ?? png.widthPx) - png.widthPx) / 2));
    const top = Math.max(0, Math.round(((meta.height ?? png.heightPx) - png.heightPx) / 2));
    const { data, info } = await sharp(rotated)
      .extract({ left, top, width: png.widthPx, height: png.heightPx })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (let p = 0; p < data.length; p++) {
      const v = (data[p] as number) * 0.96 + gauss(rnd) * noise;
      data[p] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
    }
    const jpeg = await sharp(data, { raw: { width: info.width, height: info.height, channels: 1 } })
      .jpeg({ quality: 85 })
      .toBuffer();
    pages.push({
      jpeg: new Uint8Array(jpeg),
      widthMm: sheet.pageSizeMm.widthMm,
      heightMm: sheet.pageSizeMm.heightMm,
    });
  }
  return {
    slug: `${sheet.slug}-scan`,
    pdf: await imagesToPdf(pages),
    truth: rotateTruth(sheet.truth, sheet.pageSizeMm, rotationDeg),
    pageSizeMm: sheet.pageSizeMm,
  };
}

export const PHOTO_WIDTH_PX = 3024;
export const PHOTO_HEIGHT_PX = 4032;

export interface PhotoVariant {
  jpeg: Uint8Array;
  /** Papierecken im Foto, normiert 0–1: oben links, oben rechts, unten rechts, unten links */
  corners: Corners;
  /**
   * Referenz-Blatt. Die Wahrheit gilt nach der Entzerrung auf A4, also unverändert zum Original;
   * `pdf` ist das Original-PDF (nicht das Foto).
   */
  sheet: SyntheticSheet;
}

/**
 * Simuliertes Foto (3024 × 4032, grauer Tisch): erste Seite bei 250 dpi rastern, per Perspektive
 * auf leicht schiefe Ecken projizieren, Schattenverlauf und Rauschen, JPEG Q90.
 */
export async function toPhotoVariant(
  sheet: SyntheticSheet,
  opts: { seed: number },
): Promise<PhotoVariant> {
  const rnd = mulberry32(opts.seed);
  const cv = await getCv();
  const png = await rasterizePage(sheet.pdf, 0, { dpi: 250, format: "png" });
  const src = await sharp(png.bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = PHOTO_WIDTH_PX;
  const H = PHOTO_HEIGHT_PX;
  const jitter = (v: number, amp: number): number => v + (rnd() * 2 - 1) * amp;
  const quad: [number, number][] = [
    [jitter(430, 40), jitter(520, 40)],
    [jitter(2640, 40), jitter(390, 40)],
    [jitter(2790, 40), jitter(3560, 40)],
    [jitter(310, 40), jitter(3690, 40)],
  ];
  const srcMat = new cv.Mat(src.info.height, src.info.width, cv.CV_8UC3);
  srcMat.data.set(src.data);
  const dst = new cv.Mat(H, W, cv.CV_8UC3, new cv.Scalar(112, 104, 94, 0));
  const sp = cv.matFromArray(4, 1, cv.CV_32FC2, [
    0,
    0,
    src.info.width,
    0,
    src.info.width,
    src.info.height,
    0,
    src.info.height,
  ]);
  const dp = cv.matFromArray(4, 1, cv.CV_32FC2, quad.flat());
  const m = cv.getPerspectiveTransform(sp, dp);
  cv.warpPerspective(
    srcMat,
    dst,
    m,
    new cv.Size(W, H),
    cv.INTER_LINEAR,
    cv.BORDER_TRANSPARENT,
    new cv.Scalar(),
  );
  const out = new Uint8Array(dst.data.length);
  out.set(dst.data);
  for (const o of [srcMat, dst, sp, dp, m]) o.delete();

  // Schattenverlauf (links oben hell, rechts unten dunkler) und Rauschen
  for (let y = 0; y < H; y++) {
    const fy = (y / H) * 0.12;
    for (let x = 0; x < W; x++) {
      const f = 1 - 0.28 * (x / W) - fy;
      const i = (y * W + x) * 3;
      const nz = gauss(rnd) * 3;
      for (let c = 0; c < 3; c++) {
        const v = (out[i + c] as number) * f + nz;
        out[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
  }
  const jpeg = await sharp(out, { raw: { width: W, height: H, channels: 3 } })
    .jpeg({ quality: 90 })
    .toBuffer();
  const norm = (p: [number, number]) => ({ x: p[0] / W, y: p[1] / H });
  const [q0, q1, q2, q3] = quad as [
    [number, number],
    [number, number],
    [number, number],
    [number, number],
  ];
  return {
    jpeg: new Uint8Array(jpeg),
    corners: [norm(q0), norm(q1), norm(q2), norm(q3)],
    sheet: { ...sheet, slug: `${sheet.slug}-photo` },
  };
}

/** Hilfsfunktion für Messskripte: Seitengröße der ersten Seite eines PDFs in mm. */
export async function firstPageSizeMm(pdf: Uint8Array): Promise<PageSizeMm> {
  const doc = await loadPdf(pdf);
  try {
    const page = await getPage(doc, 0);
    const vp = page.getViewport({ scale: 1 });
    return { widthMm: vp.width * MM_PER_PT, heightMm: vp.height * MM_PER_PT };
  } finally {
    await closePdf(doc);
  }
}
