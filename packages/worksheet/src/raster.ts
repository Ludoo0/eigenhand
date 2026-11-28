/**
 * Rasterpfad (Spec 05 §5): Linien, Kästchen, Tabellen, Raster und Freiflächen aus einem Graustufenbild
 * (Scan, Bild-PDF, entzerrtes Foto). opencv.js für Binarisierung, Morphologie und Konturen; die
 * Klassifikation läuft in JS auf Segmenten und Rechtecken. Ergebnis in mm, Ursprung oben links.
 *
 * Ablauf: Glätten + adaptive Schwelle + Entfernen von Rausch-Punkten → Schräglage per
 * Projektionsprofil schätzen (±3°) → bei Bedarf Bild entdrehen und neu binarisieren → Erkennung im
 * entdrehten Bild → Mittelpunkte der Felder zurück in Seitenkoordinaten drehen (Größe bleibt).
 */
import { type Cv, getCv, release } from "./cv.ts";
import type { GrayImage } from "./rasterize.ts";
import type { FieldSuggestion, PageSnap, RectMm, SnapLine } from "./types.ts";

export interface RasterResult {
  fields: FieldSuggestion[];
  snap: PageSnap;
}

/** Horizontales Segment in px (cy = Mittellinie). */
interface HSeg {
  x1: number;
  x2: number;
  cy: number;
  h: number;
}
/** Vertikales Segment in px. */
interface VSeg {
  y1: number;
  y2: number;
  cx: number;
  w: number;
}
interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface BoxCand extends PxRect {
  inked: boolean;
}
interface Occupancy {
  data: Uint8Array;
  cols: number;
  rows: number;
}
/** Binärbild als JS-Kopie (Tinte ≠ 0). */
interface Bin {
  d: Uint8Array;
  W: number;
  H: number;
}

const MIN_LINE_MM = 15;
const LINE_FIELD_MIN_MM = 5;
const LINE_FIELD_MAX_MM = 9;
const LONG_LINE_MM = 60;
const MIN_BOX_MM = 2.5;
const SINGLE_CHAR_MM = 8;
const PAGE_MARGIN_MM = 10;
const EDGE_MM = 4;
const FREE_MIN_W_MM = 30;
const FREE_MIN_H_MM = 10;
const FREE_MAX_H_MM = 80;
const MAX_SKEW_DEG = 3;
const MIN_SKEW_DEG = 0.1;

const odd = (n: number): number => {
  const r = Math.max(3, Math.round(n));
  return r % 2 === 0 ? r + 1 : r;
};

/** `pxPerMm` = Pixel je mm des Bildes; Ergebnis in mm (Ursprung oben links). */
export async function analyzeRaster(
  gray: GrayImage,
  pxPerMm: number,
  pageIndex: number,
): Promise<RasterResult> {
  const cv = await getCv();
  const { width: W, height: H } = gray;
  const src = new cv.Mat(H, W, cv.CV_8UC1);
  let bin = new cv.Mat();
  let rot: Cv | null = null;
  let M: Cv | null = null;
  let angle = 0;
  try {
    src.data.set(gray.data);
    binarize(cv, src, bin, pxPerMm);
    angle = estimateSkew(cv, bin);
    if (Math.abs(angle) >= MIN_SKEW_DEG) {
      rot = new cv.Mat();
      M = cv.getRotationMatrix2D(new cv.Point(W / 2, H / 2), angle, 1);
      cv.warpAffine(
        src,
        rot,
        M,
        new cv.Size(W, H),
        cv.INTER_LINEAR,
        cv.BORDER_CONSTANT,
        new cv.Scalar(255),
      );
      bin.delete();
      bin = new cv.Mat();
      binarize(cv, rot, bin, pxPerMm);
    } else angle = 0;
    const res = detect(cv, bin, pxPerMm, pageIndex);
    return angle ? rotateBack(res, angle, W / pxPerMm / 2, H / pxPerMm / 2) : res;
  } finally {
    release(src, bin, rot, M);
  }
}

/** Glätten, adaptive Schwelle (invertiert, Tinte = 255), Rausch-Punkte entfernen. */
function binarize(cv: Cv, src: Cv, bin: Cv, pxPerMm: number): void {
  const blur = new cv.Mat();
  const labels = new cv.Mat();
  const stats = new cv.Mat();
  const cents = new cv.Mat();
  try {
    cv.GaussianBlur(src, blur, new cv.Size(3, 3), 0);
    cv.adaptiveThreshold(
      blur,
      bin,
      255,
      cv.ADAPTIVE_THRESH_MEAN_C,
      cv.THRESH_BINARY_INV,
      odd(pxPerMm * 4),
      10,
    );
    const n = cv.connectedComponentsWithStats(bin, labels, stats, cents, 8, cv.CV_32S);
    const st = stats.data32S as Int32Array;
    const minArea = Math.max(4, Math.round(0.1 * pxPerMm * pxPerMm));
    const minSide = pxPerMm * 0.6;
    const drop = new Uint8Array(n);
    let any = false;
    for (let i = 1; i < n; i++) {
      const w = st[i * 5 + 2] as number;
      const h = st[i * 5 + 3] as number;
      const a = st[i * 5 + 4] as number;
      if (a < minArea && Math.max(w, h) < minSide) {
        drop[i] = 1;
        any = true;
      }
    }
    if (any) {
      const lab = labels.data32S as Int32Array;
      const d = bin.data as Uint8Array;
      for (let p = 0; p < lab.length; p++) if (drop[lab[p] as number]) d[p] = 0;
    }
  } finally {
    release(blur, labels, stats, cents);
  }
}

/**
 * Schräglage in Grad (positiv = Inhalt im Uhrzeigersinn gedreht, Linien fallen nach rechts) per
 * Projektionsprofil auf einem verkleinerten Binärbild; funktioniert mit Text und Linien.
 */
function estimateSkew(cv: Cv, bin: Cv): number {
  const f = 4;
  const small = new cv.Mat();
  let xs: Float64Array;
  let ys: Float64Array;
  let rows: number;
  let cols: number;
  try {
    cols = Math.max(1, Math.round(bin.cols / f));
    rows = Math.max(1, Math.round(bin.rows / f));
    cv.resize(bin, small, new cv.Size(cols, rows), 0, 0, cv.INTER_AREA);
    const d = small.data as Uint8Array;
    let n = 0;
    for (let i = 0; i < d.length; i++) if ((d[i] as number) > 60) n++;
    if (n < 50) return 0;
    xs = new Float64Array(n);
    ys = new Float64Array(n);
    let k = 0;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++)
        if ((d[y * cols + x] as number) > 60) {
          xs[k] = x - cols / 2;
          ys[k] = y;
          k++;
        }
  } finally {
    small.delete();
  }
  const off = Math.ceil(cols * Math.tan((MAX_SKEW_DEG * Math.PI) / 180)) + 2;
  const hist = new Float64Array(rows + 2 * off + 2);
  const score = (deg: number): number => {
    hist.fill(0);
    const t = Math.tan((deg * Math.PI) / 180);
    for (let i = 0; i < xs.length; i++) {
      const v = (ys[i] as number) - (xs[i] as number) * t + off;
      const b = Math.floor(v);
      const fr = v - b;
      hist[b] = (hist[b] as number) + 1 - fr;
      hist[b + 1] = (hist[b + 1] as number) + fr;
    }
    let s = 0;
    for (let i = 0; i < hist.length; i++) s += (hist[i] as number) ** 2;
    return s;
  };
  let best = 0;
  let bestS = score(0);
  for (let a = -MAX_SKEW_DEG; a <= MAX_SKEW_DEG + 1e-9; a += 0.1) {
    const s = score(a);
    if (s > bestS * 1.0001) {
      bestS = s;
      best = a;
    }
  }
  const coarse = best;
  for (let a = coarse - 0.1; a <= coarse + 0.1 + 1e-9; a += 0.02) {
    const s = score(a);
    if (s > bestS) {
      bestS = s;
      best = a;
    }
  }
  return Math.round(best * 100) / 100;
}

/** Ergebnisse aus dem entdrehten Bild zurück in Seitenkoordinaten: Mittelpunkte drehen, Größe bleibt. */
function rotateBack(res: RasterResult, deg: number, cx: number, cy: number): RasterResult {
  const t = (deg * Math.PI) / 180;
  const a = Math.cos(t);
  const b = Math.sin(t);
  const map = (x: number, y: number): [number, number] => [
    a * (x - cx) - b * (y - cy) + cx,
    b * (x - cx) + a * (y - cy) + cy,
  ];
  const mapRect = (r: RectMm): RectMm => {
    const [x, y] = map(r.x + r.w / 2, r.y + r.h / 2);
    return roundRect({ x: x - r.w / 2, y: y - r.h / 2, w: r.w, h: r.h });
  };
  return {
    fields: res.fields.map((f) => ({ ...f, rect: mapRect(f.rect) })),
    snap: {
      lines: res.snap.lines.map((l) => {
        const [x1, y1] = map(l.x1, l.y);
        const [x2, y2] = map(l.x2, l.y);
        return { y: round2((y1 + y2) / 2), x1: round2(x1), x2: round2(x2) };
      }),
      boxes: res.snap.boxes.map(mapRect),
    },
  };
}

/** Erkennung auf einem (entdrehten) Binärbild; Ergebnis in mm. */
function detect(cv: Cv, binMat: Cv, pxPerMm: number, pageIndex: number): RasterResult {
  const W = binMat.cols as number;
  const H = binMat.rows as number;
  const mm = (p: number): number => p / pxPerMm;
  const px = (m: number): number => m * pxPerMm;
  const bin: Bin = { d: new Uint8Array(binMat.data), W, H };
  const edge = px(EDGE_MM);
  const hSegs = mergeH(extractH(cv, binMat, Math.round(px(MIN_LINE_MM))), px).filter(
    (s) => s.cy > edge && s.cy < H - edge,
  );
  const vSegs = mergeV(extractV(cv, binMat, Math.round(px(MIN_LINE_MM))), px).filter(
    (s) => s.cx > edge && s.cx < W - edge,
  );
  const boxes = dedupeBoxes([
    ...extractBoxes(cv, binMat, bin, px, 3, false),
    ...extractBoxes(cv, binMat, bin, px, odd(px(0.8)), true),
  ]).filter((b) => b.x > edge && b.y > edge && b.x + b.w < W - edge && b.y + b.h < H - edge);
  const occ = occupancy(cv, binMat, pxPerMm);

  const fields: FieldSuggestion[] = [];
  const snap: PageSnap = { lines: [], boxes: [] };
  const toMm = (r: PxRect): RectMm => ({ x: mm(r.x), y: mm(r.y), w: mm(r.w), h: mm(r.h) });

  // 1) Raster (Karo/Linien) zuerst, damit dessen Linien und Zellen nicht als Einzelfelder auftauchen.
  const grids = detectGrids(hSegs, vSegs, px);
  const inGrid = (r: PxRect): boolean =>
    grids.some(
      (g) =>
        r.x >= g.rect.x - px(2) &&
        r.y >= g.rect.y - px(2) &&
        r.x + r.w <= g.rect.x + g.rect.w + px(2) &&
        r.y + r.h <= g.rect.y + g.rect.h + px(2),
    );
  for (const g of grids)
    fields.push({
      pageIndex,
      kind: "grid_area",
      rect: toMm(g.rect),
      linePitchMm: round2(mm(g.pitch)),
      confidence: g.karo ? 0.75 : 0.65,
      source: "raster",
    });

  // 2) Kästchen und Tabellenzellen.
  const boxList = boxes.filter((b) => !inGrid(b));
  const emptyBoxes = boxList.filter((b) => !b.inked);
  const aligned = (o: BoxCand, b: BoxCand): boolean => {
    if (o === b || Math.abs(o.w - b.w) > px(2) || Math.abs(o.h - b.h) > px(2)) return false;
    const sameRow =
      Math.abs(o.y + o.h / 2 - (b.y + b.h / 2)) < px(2) &&
      Math.min(Math.abs(o.x - (b.x + b.w)), Math.abs(b.x - (o.x + o.w))) < px(12);
    const sameCol =
      Math.abs(o.x + o.w / 2 - (b.x + b.w / 2)) < px(2) &&
      Math.min(Math.abs(o.y - (b.y + b.h)), Math.abs(b.y - (o.y + o.h))) < px(12);
    return sameRow || sameCol;
  };
  for (const b of emptyBoxes) {
    const small = b.w < px(SINGLE_CHAR_MM) && b.h < px(SINGLE_CHAR_MM);
    const neighbor = emptyBoxes.some((o) => aligned(o, b));
    const f: FieldSuggestion = {
      pageIndex,
      kind: "box",
      rect: toMm(b),
      linePitchMm: null,
      confidence: small ? (neighbor ? 0.7 : 0.55) : 0.75,
      source: "raster",
    };
    if (small && neighbor) f.singleChar = true;
    fields.push(f);
  }
  for (const b of boxList) snap.boxes.push(toMm(b));

  // 3) Freistehende horizontale Linien → line/gap (Kanten von Kästchen/Tabellen und Rasterlinien ausgenommen).
  const isBoxEdge = (s: HSeg): boolean => {
    const ivs: [number, number][] = [];
    for (const b of boxList) {
      const nearTop = Math.abs(s.cy - b.y) < px(1.5);
      const nearBottom = Math.abs(s.cy - (b.y + b.h)) < px(1.5);
      if (!nearTop && !nearBottom) continue;
      const a = Math.max(s.x1, b.x - px(1));
      const e = Math.min(s.x2, b.x + b.w + px(1));
      if (e > a) ivs.push([a, e]);
    }
    return coveredLength(ivs) > 0.6 * (s.x2 - s.x1);
  };
  const free: HSeg[] = [];
  for (const s of hSegs) {
    const r: PxRect = { x: s.x1, y: s.cy - s.h / 2, w: s.x2 - s.x1, h: s.h };
    if (inGrid(r) || isBoxEdge(s)) continue;
    free.push(s);
  }
  const ink = (x0: number, y0: number, x1: number, y1: number): number =>
    countInk(bin, x0, y0, x1, y1);
  for (const s of free) {
    const len = s.x2 - s.x1;
    const lineTop = s.cy - s.h / 2 - px(0.6);
    const rowTop = s.cy - px(5);
    const area = (px(15) * (lineTop - rowTop)) | 0;
    const textLeft = ink(s.x1 - px(15), rowTop, s.x1 - px(0.8), lineTop) > area * 0.01;
    const textRight = ink(s.x2 + px(0.8), rowTop, s.x2 + px(15), lineTop) > area * 0.01;
    const isGap = len < px(LONG_LINE_MM) && (textLeft || textRight);
    let hPx: number;
    if (isGap) {
      // Textzeilenhöhe aus dem Text neben der Lücke (oberste Tinte über der Grundlinie).
      const xa = textLeft ? s.x1 - px(15) : s.x2 + px(0.8);
      const xb = textLeft ? s.x1 - px(0.8) : s.x2 + px(15);
      const top = inkTop(bin, xa, xb, lineTop, px(8), px(1.2));
      hPx = Math.min(px(7), Math.max(px(3.5), (s.cy - (top ?? s.cy - px(3.6))) * 1.15));
    } else {
      // Abstand zur nächsten Tinte (Textzeile oder Linie) darüber.
      const maxUp = px(LINE_FIELD_MAX_MM);
      const thr = Math.max(3, len * 0.01);
      let dist = maxUp;
      for (let d = 0; d < maxUp; d++) {
        const y = Math.round(lineTop - d);
        if (y < 0) break;
        if (ink(s.x1, y, s.x2, y + 1) > thr) {
          dist = d + (s.cy - lineTop);
          break;
        }
      }
      hPx = Math.min(px(LINE_FIELD_MAX_MM), Math.max(px(LINE_FIELD_MIN_MM), dist));
    }
    fields.push({
      pageIndex,
      kind: isGap ? "gap" : "line",
      rect: toMm({ x: s.x1, y: s.cy - hPx, w: len, h: hPx }),
      linePitchMm: null,
      confidence: isGap ? 0.6 : len >= px(LONG_LINE_MM) ? 0.8 : 0.65,
      source: "raster",
    });
    snap.lines.push({ y: round2(mm(s.cy)), x1: round2(mm(s.x1)), x2: round2(mm(s.x2)) });
  }
  // Tabellen-/Kastenkanten als zusätzliche Einrastlinien.
  for (const s of hSegs)
    if (!free.includes(s) && !inGrid({ x: s.x1, y: s.cy - 1, w: s.x2 - s.x1, h: 2 }))
      snap.lines.push({ y: round2(mm(s.cy)), x1: round2(mm(s.x1)), x2: round2(mm(s.x2)) });

  // 4) Freiflächen: Weißraum ≥ 30×10 mm unter einer Aufgabenzeile („4.“, „a)“ …).
  for (const r of freeAreas(occ, fields, bin, pxPerMm)) fields.push({ ...r, pageIndex });

  return {
    fields: fields.map((f) => ({ ...f, rect: roundRect(f.rect) })),
    snap: { lines: dedupeLines(snap.lines), boxes: snap.boxes.map(roundRect) },
  };
}

const round2 = (v: number): number => Math.round(v * 100) / 100;
const roundRect = (r: RectMm): RectMm => ({
  x: round2(r.x),
  y: round2(r.y),
  w: round2(r.w),
  h: round2(r.h),
});

function dedupeLines(lines: SnapLine[]): SnapLine[] {
  const out: SnapLine[] = [];
  for (const l of lines)
    if (!out.some((o) => Math.abs(o.y - l.y) < 0.5 && o.x1 < l.x2 && l.x1 < o.x2)) out.push(l);
  return out.slice(0, 2000);
}

function pxIou(a: PxRect, b: PxRect): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = ix * iy;
  return i / (a.w * a.h + b.w * b.h - i);
}

function dedupeBoxes(boxes: BoxCand[]): BoxCand[] {
  const out: BoxCand[] = [];
  for (const b of boxes) if (!out.some((o) => pxIou(o, b) > 0.5)) out.push(b);
  return out;
}

function coveredLength(ivs: [number, number][]): number {
  ivs.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cs = Number.NEGATIVE_INFINITY;
  let ce = Number.NEGATIVE_INFINITY;
  for (const [a, e] of ivs) {
    if (a > ce) {
      if (ce > cs) total += ce - cs;
      cs = a;
      ce = e;
    } else ce = Math.max(ce, e);
  }
  if (ce > cs) total += ce - cs;
  return total;
}

function countInk(b: Bin, x0: number, y0: number, x1: number, y1: number): number {
  const xa = Math.max(0, Math.round(x0));
  const xb = Math.min(b.W, Math.round(x1));
  const ya = Math.max(0, Math.round(y0));
  const yb = Math.min(b.H, Math.round(y1));
  let n = 0;
  for (let y = ya; y < yb; y++) {
    const o = y * b.W;
    for (let x = xa; x < xb; x++) if (b.d[o + x]) n++;
  }
  return n;
}

/**
 * Oberste Tintenzeile über `yStart` in [xa, xb): sucht bis `maxUp` nach oben und hört nach einer
 * Leerstrecke von `gap` auf (nicht in die Zeile darüber springen). null = keine Tinte.
 */
function inkTop(
  b: Bin,
  xa: number,
  xb: number,
  yStart: number,
  maxUp: number,
  gap: number,
): number | null {
  let top: number | null = null;
  let blank = 0;
  for (let d = 0; d < maxUp; d++) {
    const y = Math.round(yStart - d);
    if (y < 0) break;
    if (countInk(b, xa, y, xb, y + 1) > 0) {
      top = y;
      blank = 0;
    } else if (top !== null && ++blank > gap) break;
  }
  return top;
}

/** Bounding-Rects der Konturen einer Maske. */
function rects(cv: Cv, mask: Cv): PxRect[] {
  const cs = new cv.MatVector();
  const hi = new cv.Mat();
  try {
    cv.findContours(mask, cs, hi, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    const out: PxRect[] = [];
    const n = cs.size();
    for (let i = 0; i < n; i++) {
      const c = cs.get(i);
      const r = cv.boundingRect(c);
      c.delete();
      out.push({ x: r.x, y: r.y, w: r.width, h: r.height });
    }
    return out;
  } finally {
    release(cs, hi);
  }
}

/** Horizontale Linien: leicht vertikal dilatieren (Restschräglage), dann Opening mit langem Kernel. */
function extractH(cv: Cv, bin: Cv, len: number): HSeg[] {
  const dil = new cv.Mat();
  const out = new cv.Mat();
  const k1 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(1, 3));
  const k2 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(len, 1));
  try {
    cv.dilate(bin, dil, k1);
    cv.morphologyEx(dil, out, cv.MORPH_OPEN, k2);
    return rects(cv, out).map((r) => ({ x1: r.x, x2: r.x + r.w, cy: r.y + r.h / 2, h: r.h }));
  } finally {
    release(dil, out, k1, k2);
  }
}

function extractV(cv: Cv, bin: Cv, len: number): VSeg[] {
  const dil = new cv.Mat();
  const out = new cv.Mat();
  const k1 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 1));
  const k2 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(1, len));
  try {
    cv.dilate(bin, dil, k1);
    cv.morphologyEx(dil, out, cv.MORPH_OPEN, k2);
    return rects(cv, out).map((r) => ({ y1: r.y, y2: r.y + r.h, cx: r.x + r.w / 2, w: r.w }));
  } finally {
    release(dil, out, k1, k2);
  }
}

/** Kollineare Stücke zusammenfügen; zu dicke Balken (gefüllte Flächen) verwerfen. */
function mergeH(segs: HSeg[], px: (m: number) => number): HSeg[] {
  const ok = segs.filter((s) => s.h <= Math.max(px(2), (s.x2 - s.x1) * 0.035));
  ok.sort((a, b) => a.cy - b.cy || a.x1 - b.x1);
  const out: HSeg[] = [];
  for (const s of ok) {
    const m = out.find(
      (o) => Math.abs(o.cy - s.cy) < px(1) && s.x1 <= o.x2 + px(3) && o.x1 <= s.x2 + px(3),
    );
    if (m) {
      const l1 = m.x2 - m.x1;
      const l2 = s.x2 - s.x1;
      m.cy = (m.cy * l1 + s.cy * l2) / (l1 + l2);
      m.x1 = Math.min(m.x1, s.x1);
      m.x2 = Math.max(m.x2, s.x2);
      m.h = Math.max(m.h, s.h);
    } else out.push({ ...s });
  }
  return out;
}

function mergeV(segs: VSeg[], px: (m: number) => number): VSeg[] {
  const ok = segs.filter((s) => s.w <= Math.max(px(2), (s.y2 - s.y1) * 0.035));
  ok.sort((a, b) => a.cx - b.cx || a.y1 - b.y1);
  const out: VSeg[] = [];
  for (const s of ok) {
    const m = out.find(
      (o) => Math.abs(o.cx - s.cx) < px(1) && s.y1 <= o.y2 + px(3) && o.y1 <= s.y2 + px(3),
    );
    if (m) {
      m.y1 = Math.min(m.y1, s.y1);
      m.y2 = Math.max(m.y2, s.y2);
      m.w = Math.max(m.w, s.w);
    } else out.push({ ...s });
  }
  return out;
}

/**
 * Kästchen/Zellen als rechteckige Löcher in der (geschlossenen) Binärmaske (RETR_CCOMP): jede
 * Tabellenzelle ist ein Loch der Gitterkomponente. Mit großem Closing-Kernel (`smallOnly`) werden
 * gestrichelte Kästchen geschlossen; dann zählen nur kleine Löcher (< 8 mm). Kleine Löcher müssen
 * zusätzlich einen dünnen, fast geschlossenen Rahmen und freie Umgebung haben (keine Buchstaben-Punzen).
 */
function extractBoxes(
  cv: Cv,
  binMat: Cv,
  bin: Bin,
  px: (m: number) => number,
  kernel: number,
  smallOnly: boolean,
): BoxCand[] {
  const closed = new cv.Mat();
  const k = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(kernel, kernel));
  const cs = new cv.MatVector();
  const hi = new cv.Mat();
  const out: BoxCand[] = [];
  try {
    cv.morphologyEx(binMat, closed, cv.MORPH_CLOSE, k);
    const cl: Bin = { d: closed.data as Uint8Array, W: bin.W, H: bin.H };
    cv.findContours(closed, cs, hi, cv.RETR_CCOMP, cv.CHAIN_APPROX_SIMPLE);
    const n = cs.size();
    const h = hi.data32S as Int32Array;
    const minPx = px(MIN_BOX_MM);
    const smallPx = px(SINGLE_CHAR_MM);
    for (let i = 0; i < n; i++) {
      if ((h[i * 4 + 3] as number) < 0) continue; // nur Löcher (haben einen Elternteil)
      const c = cs.get(i);
      try {
        const r = cv.boundingRect(c);
        if (r.width < minPx || r.height < minPx) continue;
        if (r.width > bin.W * 0.95 && r.height > bin.H * 0.95) continue;
        const small = r.width < smallPx && r.height < smallPx;
        if (smallOnly && !small) continue;
        const area = cv.contourArea(c);
        // Konturfläche läuft über Pixelmitten: (w−1)·(h−1) ist das passende Vollrechteck.
        if (area < (small ? 0.9 : 0.85) * (r.width - 1) * (r.height - 1)) continue;
        const rect: PxRect = { x: r.x - 1, y: r.y - 1, w: r.width + 2, h: r.height + 2 };
        if (small) {
          const ar = r.width / r.height;
          if (ar < 0.4 || ar > 2.5) continue;
          // Rahmen (0–0,6 mm außen) fast geschlossen, Umgebung (0,8–1,6 mm außen) weitgehend leer.
          if (frameCoverage(cl, rect, Math.max(2, px(0.6))) < 0.85) continue;
          if (ringFill(bin, rect, px(0.8), px(1.6)) > 0.3) continue;
        }
        const m = Math.round(px(0.6));
        let inked = false;
        if (r.width > 2 * m + 2 && r.height > 2 * m + 2) {
          const iw = r.width - 2 * m;
          const ih = r.height - 2 * m;
          inked = countInk(bin, r.x + m, r.y + m, r.x + m + iw, r.y + m + ih) > 0.004 * iw * ih + 2;
        }
        out.push({ ...rect, inked });
      } finally {
        c.delete();
      }
    }
    return out;
  } finally {
    release(closed, k, cs, hi);
  }
}

/** Anteil der Umfangspositionen, an denen innerhalb von `d` px nach außen Tinte liegt (Rahmen geschlossen?). */
function frameCoverage(b: Bin, r: PxRect, d: number): number {
  const x0 = Math.round(r.x);
  const y0 = Math.round(r.y);
  const x1 = Math.round(r.x + r.w);
  const y1 = Math.round(r.y + r.h);
  const D = Math.round(d);
  let hit = 0;
  let total = 0;
  for (let x = x0; x < x1; x++) {
    total += 2;
    if (countInk(b, x, y0 - D, x + 1, y0 + 1) > 0) hit++;
    if (countInk(b, x, y1 - 1, x + 1, y1 + D) > 0) hit++;
  }
  for (let y = y0; y < y1; y++) {
    total += 2;
    if (countInk(b, x0 - D, y, x0 + 1, y + 1) > 0) hit++;
    if (countInk(b, x1 - 1, y, x1 + D, y + 1) > 0) hit++;
  }
  return total ? hit / total : 0;
}

/** Tintenanteil eines Rings um `r` zwischen Abstand `d0` und `d1` (px). */
function ringFill(b: Bin, r: PxRect, d0: number, d1: number): number {
  const outer = countInk(b, r.x - d1, r.y - d1, r.x + r.w + d1, r.y + r.h + d1);
  const inner = countInk(b, r.x - d0, r.y - d0, r.x + r.w + d0, r.y + r.h + d0);
  const area = (r.w + 2 * d1) * (r.h + 2 * d1) - (r.w + 2 * d0) * (r.h + 2 * d0);
  return area > 0 ? (outer - inner) / area : 0;
}

interface Grid {
  rect: PxRect;
  pitch: number;
  karo: boolean;
}

/** Regelmäßige Linienscharen (4–10 mm Abstand) → Raster; mit passenden Vertikalen → Karo. */
function detectGrids(hs: HSeg[], vs: VSeg[], px: (m: number) => number): Grid[] {
  const sorted = [...hs].sort((a, b) => a.cy - b.cy);
  const used = new Set<HSeg>();
  const grids: Grid[] = [];
  const overlap = (a: HSeg, b: HSeg): number =>
    (Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) / Math.min(a.x2 - a.x1, b.x2 - b.x1);
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i] as HSeg;
    if (used.has(a)) continue;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j] as HSeg;
      const d = b.cy - a.cy;
      if (d > px(10.5)) break;
      if (d < px(3.8) || used.has(b) || overlap(a, b) < 0.7) continue;
      const chain = [a, b];
      let pitch = d;
      let last = b;
      for (let k = j + 1; k < sorted.length; k++) {
        const c = sorted[k] as HSeg;
        const dd = c.cy - last.cy;
        if (dd > pitch * 2.2) break;
        const steps = Math.round(dd / pitch);
        if (steps < 1 || Math.abs(dd - steps * pitch) > pitch * 0.15 || overlap(a, c) < 0.7)
          continue;
        chain.push(c);
        last = c;
        pitch = (last.cy - a.cy) / Math.round((last.cy - a.cy) / pitch);
      }
      const x1 = median(chain.map((s) => s.x1));
      const x2 = median(chain.map((s) => s.x2));
      const y1 = a.cy;
      const y2 = last.cy;
      const verts = vs
        .filter(
          (v) =>
            v.cx > x1 - px(1) &&
            v.cx < x2 + px(1) &&
            Math.min(v.y2, y2) - Math.max(v.y1, y1) > 0.5 * (y2 - y1),
        )
        .sort((p, q) => p.cx - q.cx);
      let karo = false;
      if (verts.length >= 3) {
        const diffs = verts.slice(1).map((v, n) => v.cx - (verts[n] as VSeg).cx);
        const md = median(diffs);
        karo = Math.abs(md - pitch) < pitch * 0.2;
      }
      if (chain.length >= 6 || (karo && chain.length >= 3)) {
        for (const s of chain) used.add(s);
        let gx1 = x1;
        let gx2 = x2;
        if (karo) {
          gx1 = Math.max(x1, (verts[0] as VSeg).cx);
          gx2 = Math.min(x2, (verts[verts.length - 1] as VSeg).cx);
        }
        grids.push({ rect: { x: gx1, y: y1, w: gx2 - gx1, h: y2 - y1 }, pitch, karo });
        break;
      }
    }
  }
  return grids;
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? (s[s.length >> 1] as number) : 0;
}

/** Belegung im 1-mm-Raster (Mittelwert der Binärmaske je Zelle). */
function occupancy(cv: Cv, bin: Cv, pxPerMm: number): Occupancy {
  const cols = Math.max(1, Math.round(bin.cols / pxPerMm));
  const rows = Math.max(1, Math.round(bin.rows / pxPerMm));
  const small = new cv.Mat();
  try {
    cv.resize(bin, small, new cv.Size(cols, rows), 0, 0, cv.INTER_AREA);
    const data = new Uint8Array(small.data);
    for (let i = 0; i < data.length; i++) data[i] = (data[i] as number) > 6 ? 1 : 0;
    return { data, cols, rows };
  } finally {
    small.delete();
  }
}

/**
 * Freiflächen (Konfidenz 0,4): leeres Band (volle Inhaltsbreite, ≥ 10 mm) direkt unter einer
 * Textzeile, die mit einem kurzen Block beginnt (Aufzählung wie „4.“ oder „a)“, ohne OCR).
 * Höhe auf 80 mm begrenzt. Bereits erkannte Felder zählen als belegt, Seitenränder (10 mm) bleiben frei.
 */
function freeAreas(
  occ: Occupancy,
  fields: FieldSuggestion[],
  bin: Bin,
  pxPerMm: number,
): Omit<FieldSuggestion, "pageIndex">[] {
  const { cols, rows } = occ;
  const m = PAGE_MARGIN_MM;
  const xa = m;
  const xb = cols - m;
  if (xb - xa < FREE_MIN_W_MM) return [];
  const grid = occ.data.slice();
  for (const f of fields) {
    const r = f.rect;
    for (let y = Math.max(0, Math.floor(r.y)); y < Math.min(rows, Math.ceil(r.y + r.h)); y++)
      for (let x = Math.max(0, Math.floor(r.x)); x < Math.min(cols, Math.ceil(r.x + r.w)); x++)
        grid[y * cols + x] = 2; // Feld
  }
  const ink: boolean[] = [];
  const field: boolean[] = [];
  const minX: number[] = [];
  for (let y = 0; y < rows; y++) {
    let i = false;
    let f = false;
    let mx = xb;
    for (let x = xa; x < xb; x++) {
      const v = grid[y * cols + x] as number;
      if (v === 1) {
        i = true;
        mx = Math.min(mx, x);
      } else if (v === 2) f = true;
    }
    ink.push(i);
    field.push(f);
    minX.push(mx);
  }
  const out: Omit<FieldSuggestion, "pageIndex">[] = [];
  let y = m;
  while (y < rows - m) {
    if (ink[y] || field[y]) {
      y++;
      continue;
    }
    let e = y;
    while (e < rows - m && !ink[e] && !field[e]) e++;
    // Textzeile direkt darüber: zusammenhängende Tintenzeilen ohne Felder, 2–7 mm hoch.
    let t = y - 1;
    while (t >= m && ink[t] && !field[t] && y - t <= 8) t--;
    const lineH = y - 1 - t;
    if (lineH >= 2 && lineH <= 7 && !field[t]) {
      let left = xb;
      for (let k = t + 1; k < y; k++) left = Math.min(left, minX[k] as number);
      const top = y + 1;
      const bottom = Math.min(e - 1, top + FREE_MAX_H_MM);
      const w = xb - left;
      if (
        bottom - top >= FREE_MIN_H_MM &&
        w >= FREE_MIN_W_MM &&
        startsWithLabel(bin, pxPerMm, left, t + 1, y, xb)
      )
        out.push({
          kind: "free",
          rect: { x: left, y: top, w, h: bottom - top },
          linePitchMm: null,
          confidence: 0.4,
          source: "raster",
        });
    }
    y = e;
  }
  return out;
}

/**
 * Beginnt die Textzeile (mm-Zeilen [y0, y1), ab Spalte `left`) mit einem kurzen Block (≤ 5 mm),
 * gefolgt von einer Lücke ≥ 0,8 mm und weiterem Text? (Aufzählungszeichen wie „4.“, „a)“.)
 */
function startsWithLabel(
  bin: Bin,
  pxPerMm: number,
  left: number,
  y0: number,
  y1: number,
  right: number,
): boolean {
  const xa = Math.max(0, Math.floor((left - 1) * pxPerMm));
  const xb = Math.min(bin.W, Math.ceil(right * pxPerMm));
  const ya = Math.max(0, Math.floor(y0 * pxPerMm));
  const yb = Math.min(bin.H, Math.ceil(y1 * pxPerMm));
  const col = (x: number): boolean => {
    for (let y = ya; y < yb; y++) if (bin.d[y * bin.W + x]) return true;
    return false;
  };
  let x = xa;
  while (x < xb && !col(x)) x++;
  const start = x;
  if (x >= xb) return false;
  let blank = 0;
  const minGap = 0.8 * pxPerMm;
  while (x < xb) {
    if (col(x)) blank = 0;
    else if (++blank >= minGap) break;
    x++;
  }
  const blockW = x - blank - start;
  if (blockW > 5 * pxPerMm || x >= xb) return false;
  while (x < xb && !col(x)) x++;
  return x < xb && x - (start + blockW) < 6 * pxPerMm;
}
