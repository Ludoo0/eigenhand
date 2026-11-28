/**
 * Vektorpfad (Spec 05 §5): Linien, Unterstrich-Folgen, Rechtecke, Tabellen und Karo-Raster aus pdfjs
 * (`getOperatorList()` + `getTextContent()`). Alles in mm, Ursprung oben links, y nach unten.
 *
 * Ablauf: Operatorliste mit eigenem CTM-Stack ablaufen → achsparallele Segmente (gestrichen oder dünne
 * gefüllte Rechtecke) → kollinear zusammenfügen → Zusammenhangskomponenten aus sich kreuzenden H/V-Segmenten
 * → je Komponente Karo-Raster (`grid_area`), Zellen (Tabelle bzw. einzelnes Rechteck → `box`) oder freie
 * Linien (`line`). Dazu Unterstrich-/Punktfolgen im Text (`line` bzw. `gap`).
 *
 * pdfjs 6.x: `constructPath`-Args = `[paintOp, [Float32Array pathData], minMax]`, pathData mit DrawOPS
 * (0 moveTo, 1 lineTo, 2 curveTo, 3 quadraticCurveTo, 4 closePath) in Benutzerkoordinaten (CTM nicht angewandt).
 */
import { MM_PER_PT, type PDFPageProxy, pdfjs } from "./pdfjs.ts";
import type { FieldSuggestion, PageSnap, RectMm, SnapLine } from "./types.ts";

export interface VectorResult {
  fields: FieldSuggestion[];
  snap: PageSnap;
  /** Linien/Rechtecke gefunden (WorksheetPageMeta.hasVectorLines) */
  hasVectorLines: boolean;
  /** Seite hat Textinhalt (sonst Scan → Rasterpfad) */
  hasText: boolean;
  /** Seite enthält Rasterbilder (z. B. Scan, Bild-PDF) */
  hasImages: boolean;
}

// ---------------------------------------------------------------- Grenzen & Toleranzen (mm)
const MAX_OPS = 400_000;
const MAX_SEGMENTS = 20_000;
const MAX_TEXT_ITEMS = 10_000;
const MAX_GRID_CELLS = 40_000;
const MAX_SNAP = 2000;
/** |Δy| bzw. |Δx| darunter gilt ein Segment als achsparallel */
const AXIS_TOL = 0.35;
/** gefülltes Rechteck dünner als das = Linie */
const THIN_FILL = 1;
const MIN_SEG = 0.5;
const MERGE_POS_TOL = 0.4;
const MERGE_GAP = 1.2;
/** auch Kästchen aus Strichstücken mit offenen Ecken (gestrichelt) */
const CROSS_TOL = 1.2;
const CLUSTER_TOL = 0.6;
const COVER_TOL = 1.2;
const MIN_LINE_LEN = 15;
const LINE_H_MAX = 9;
const LINE_H_MIN = 5;
const MIN_CELL = 2.5;
const BOX_MIN = 5;
const SINGLE_CHAR_MAX = 8;
const SINGLE_CHAR_MIN = 2.5;
/** flaches Rechteck in einer Textzeile = Lücke (unterricht.schule-Lückentexte) */
const GAP_BOX_MAX_H = 9;
const GAP_MAX_LEN = 60;
const GRID_PITCH_MIN = 3.5;
const GRID_PITCH_MAX = 10.5;

type Matrix = [number, number, number, number, number, number];

const OPS = pdfjs.OPS;
const DRAW_MOVE = 0;
const DRAW_LINE = 1;
const DRAW_CURVE = 2;
const DRAW_QUAD = 3;
const DRAW_CLOSE = 4;

const STROKE_OPS = new Set<number>([
  OPS.stroke,
  OPS.closeStroke,
  OPS.fillStroke,
  OPS.eoFillStroke,
  OPS.closeFillStroke,
  OPS.closeEOFillStroke,
]);
const FILL_OPS = new Set<number>([
  OPS.fill,
  OPS.eoFill,
  OPS.fillStroke,
  OPS.eoFillStroke,
  OPS.closeFillStroke,
  OPS.closeEOFillStroke,
]);
const CLOSE_OPS = new Set<number>([OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
const IMAGE_OPS = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject]);
const IMAGE_GROUP_OPS = new Set<number>([
  OPS.paintInlineImageXObjectGroup,
  OPS.paintImageXObjectRepeat,
  OPS.paintImageMaskXObjectGroup,
  OPS.paintImageMaskXObjectRepeat,
]);

/** m1 nach m2 (wie pdfjs `Util.transform`). */
function mul(m1: Matrix, m2: Matrix): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function asMatrix(v: unknown): Matrix | null {
  if (!v || typeof (v as ArrayLike<number>).length !== "number") return null;
  const a = v as ArrayLike<number>;
  if (a.length < 6) return null;
  const m: Matrix = [a[0], a[1], a[2], a[3], a[4], a[5]] as Matrix;
  return m.every(Number.isFinite) ? m : null;
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

// ---------------------------------------------------------------- Farben
/** Helligkeit 0..1 oder null (unbekannt, z. B. Muster) */
function luminance(args: unknown, kind: "rgb" | "gray"): number | null {
  const a = args as unknown[] | null;
  const v = a?.[0];
  if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)) {
    const n = Number.parseInt(v.slice(1), 16);
    return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  }
  if (kind === "gray" && typeof v === "number") return v > 1 ? v / 255 : v;
  if (kind === "rgb" && a && a.length >= 3 && a.every((x) => typeof x === "number")) {
    const [r, g, b] = a as number[];
    const s = Math.max(r as number, g as number, b as number) > 1 ? 255 : 1;
    return (0.299 * (r as number) + 0.587 * (g as number) + 0.114 * (b as number)) / s;
  }
  return null;
}

const isWhite = (l: number | null): boolean => l !== null && l > 0.95;

// ---------------------------------------------------------------- Segmente
interface HSeg {
  y: number;
  x1: number;
  x2: number;
  /** Lückentoleranz beim Zusammenfügen (gestrichelte Linien: Strichlücke) */
  tol?: number;
}
interface VSeg {
  x: number;
  y1: number;
  y2: number;
  tol?: number;
}

interface Collector {
  h: HSeg[];
  v: VSeg[];
  images: boolean;
  /** sichtbare Bildflächen (mm), z. B. QR-Codes in Infokästen */
  imageRects: RectMm[];
  /** weiß gefüllte Rechtecke (unsichtbar, aber Hinweis auf Lückenkästen mit Unterstrich) */
  hintRects: RectMm[];
  /** Sehnen gestrichener Eckbögen (verbinden H- und V-Kanten abgerundeter Kästen) */
  chords: Edge[];
  /** kleine gefüllte Rechtecke je CTM (QR-Code-Module werden als Gruppe erkannt) */
  smallFills: Map<string, RectMm[]>;
  /** Strichlücke (mm) des gerade gezeichneten Pfads */
  dashTol: number;
}

function addSeg(c: Collector, x1: number, y1: number, x2: number, y2: number): void {
  if (c.h.length + c.v.length >= MAX_SEGMENTS) return;
  const dx = Math.abs(x2 - x1);
  const dy = Math.abs(y2 - y1);
  const tol = c.dashTol;
  if (dy <= AXIS_TOL && dx >= MIN_SEG)
    c.h.push({ y: (y1 + y2) / 2, x1: Math.min(x1, x2), x2: Math.max(x1, x2), tol });
  else if (dx <= AXIS_TOL && dy >= MIN_SEG)
    c.v.push({ x: (x1 + x2) / 2, y1: Math.min(y1, y2), y2: Math.max(y1, y2), tol });
}

function addRectEdges(c: Collector, r: RectMm): void {
  addSeg(c, r.x, r.y, r.x + r.w, r.y);
  addSeg(c, r.x, r.y + r.h, r.x + r.w, r.y + r.h);
  addSeg(c, r.x, r.y, r.x, r.y + r.h);
  addSeg(c, r.x + r.w, r.y, r.x + r.w, r.y + r.h);
}

interface Edge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  curve: boolean;
}
interface SubPath {
  edges: Edge[];
  curve: boolean;
}

/** pathData aus den constructPath-Args (robust gegen leichte Formatänderungen). */
export function pathDataOf(args: unknown): ArrayLike<number> | null {
  const a = args as unknown[] | null;
  if (!a || a.length < 2) return null;
  const p = a[1] as unknown;
  if (p instanceof Float32Array || p instanceof Float64Array) return p;
  if (Array.isArray(p)) {
    const first = p[0] as unknown;
    if (typeof first === "number") return p as number[];
    if (first && typeof (first as ArrayLike<number>).length === "number")
      return first as ArrayLike<number>;
  }
  return null;
}

function parseSubPaths(data: ArrayLike<number>, m: Matrix, forceClose: boolean): SubPath[] {
  const out: SubPath[] = [];
  const k = MM_PER_PT;
  const tx = (x: number, y: number): [number, number] => [
    (m[0] * x + m[2] * y + m[4]) * k,
    (m[1] * x + m[3] * y + m[5]) * k,
  ];
  let cur: SubPath | null = null;
  let start: [number, number] = [0, 0];
  let last: [number, number] = [0, 0];
  const finish = (close: boolean): void => {
    if (!cur) return;
    if (close && (last[0] !== start[0] || last[1] !== start[1]))
      cur.edges.push({ x1: last[0], y1: last[1], x2: start[0], y2: start[1], curve: false });
    if (cur.edges.length) out.push(cur);
    cur = null;
  };
  const n = data.length;
  let i = 0;
  while (i < n) {
    const op = data[i] as number;
    if (op === DRAW_MOVE) {
      finish(forceClose);
      if (i + 2 >= n) break;
      start = tx(data[i + 1] as number, data[i + 2] as number);
      last = start;
      cur = { edges: [], curve: false };
      i += 3;
    } else if (op === DRAW_LINE) {
      if (i + 2 >= n) break;
      const p = tx(data[i + 1] as number, data[i + 2] as number);
      if (!cur) {
        cur = { edges: [], curve: false };
        start = last;
      }
      if (p[0] !== last[0] || p[1] !== last[1])
        cur.edges.push({ x1: last[0], y1: last[1], x2: p[0], y2: p[1], curve: false });
      last = p;
      i += 3;
    } else if (op === DRAW_CURVE || op === DRAW_QUAD) {
      const len = op === DRAW_CURVE ? 6 : 4;
      if (i + len >= n) break;
      const p = tx(data[i + len - 1] as number, data[i + len] as number);
      if (!cur) {
        cur = { edges: [], curve: false };
        start = last;
      }
      // winzige Kurven (Eckenrundung < 0,6 mm) gelten als gerade
      let cx1 = Math.min(last[0], p[0]);
      let cx2 = Math.max(last[0], p[0]);
      let cy1 = Math.min(last[1], p[1]);
      let cy2 = Math.max(last[1], p[1]);
      for (let q = 1; q < len - 1; q += 2) {
        const cp = tx(data[i + q] as number, data[i + q + 1] as number);
        cx1 = Math.min(cx1, cp[0]);
        cx2 = Math.max(cx2, cp[0]);
        cy1 = Math.min(cy1, cp[1]);
        cy2 = Math.max(cy2, cp[1]);
      }
      const curve = cx2 - cx1 > 0.6 || cy2 - cy1 > 0.6;
      cur.edges.push({ x1: last[0], y1: last[1], x2: p[0], y2: p[1], curve });
      if (curve) cur.curve = true;
      last = p;
      i += len + 1;
    } else if (op === DRAW_CLOSE) {
      finish(true);
      last = start;
      i += 1;
    } else break; // unbekannter Befehl: Rest verwerfen
  }
  finish(forceClose);
  return out;
}

function bboxOf(edges: Edge[]): RectMm {
  let x1 = Number.POSITIVE_INFINITY;
  let y1 = Number.POSITIVE_INFINITY;
  let x2 = Number.NEGATIVE_INFINITY;
  let y2 = Number.NEGATIVE_INFINITY;
  for (const e of edges) {
    x1 = Math.min(x1, e.x1, e.x2);
    x2 = Math.max(x2, e.x1, e.x2);
    y1 = Math.min(y1, e.y1, e.y2);
    y2 = Math.max(y2, e.y1, e.y2);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Achsparalleles Rechteck aus geraden Kanten (alle Kanten liegen auf dem Rand der bbox)? */
function rectOf(sp: SubPath): RectMm | null {
  if (sp.curve || sp.edges.length < 3 || sp.edges.length > 12) return null;
  const b = bboxOf(sp.edges);
  const t = 0.5;
  const onEdge = (x: number, y: number): boolean =>
    Math.abs(x - b.x) <= t ||
    Math.abs(x - b.x - b.w) <= t ||
    Math.abs(y - b.y) <= t ||
    Math.abs(y - b.y - b.h) <= t;
  for (const e of sp.edges) {
    const tiny = Math.hypot(e.x2 - e.x1, e.y2 - e.y1) < 0.6;
    const axis = tiny || Math.abs(e.x1 - e.x2) <= AXIS_TOL || Math.abs(e.y1 - e.y2) <= AXIS_TOL;
    if (!axis || !onEdge(e.x1, e.y1) || !onEdge(e.x2, e.y2)) return null;
  }
  return b;
}

/** Abgerundetes Rechteck: gerade, achsparallele Kanten an allen vier Seiten der bbox. */
function roundedRectOf(sp: SubPath): RectMm | null {
  const b = bboxOf(sp.edges);
  if (b.w < BOX_MIN || b.h < BOX_MIN) return null;
  const t = 0.5;
  let top = 0;
  let bottom = 0;
  let left = 0;
  let right = 0;
  for (const e of sp.edges) {
    if (e.curve) continue;
    if (Math.abs(e.y1 - e.y2) <= AXIS_TOL) {
      const len = Math.abs(e.x2 - e.x1);
      if (Math.abs(e.y1 - b.y) <= t) top += len;
      else if (Math.abs(e.y1 - b.y - b.h) <= t) bottom += len;
    } else if (Math.abs(e.x1 - e.x2) <= AXIS_TOL) {
      const len = Math.abs(e.y2 - e.y1);
      if (Math.abs(e.x1 - b.x) <= t) left += len;
      else if (Math.abs(e.x1 - b.x - b.w) <= t) right += len;
    }
  }
  const okW = (v: number): boolean => v >= 0.4 * b.w;
  const okH = (v: number): boolean => v >= 0.4 * b.h;
  return okW(top) && okW(bottom) && okH(left) && okH(right) ? b : null;
}

interface GState {
  ctm: Matrix;
  /** größte Strichlücke von setDash (Benutzereinheiten), 0 = durchgezogen */
  dashOff: number;
  stroke: number | null;
  fill: number | null;
}

/** Operatorliste ablaufen: sichtbare achsparallele Segmente + Bild-Flag. */
function collectSegments(
  fnArray: ArrayLike<number>,
  argsArray: ArrayLike<unknown>,
  viewport: Matrix,
  pageAreaPt: number,
): Collector {
  const c: Collector = {
    h: [],
    v: [],
    images: false,
    imageRects: [],
    hintRects: [],
    chords: [],
    smallFills: new Map(),
    dashTol: 0,
  };
  let gs: GState = { ctm: [1, 0, 0, 1, 0, 0], dashOff: 0, stroke: 0, fill: 0 };
  const stack: GState[] = [];
  const n = Math.min(fnArray.length, MAX_OPS);
  for (let i = 0; i < n; i++) {
    const fn = fnArray[i] as number;
    const args = argsArray[i];
    switch (fn) {
      case OPS.save:
        stack.push({ ...gs });
        break;
      case OPS.restore:
        gs = stack.pop() ?? gs;
        break;
      case OPS.transform: {
        const m = asMatrix(args);
        if (m) gs.ctm = mul(gs.ctm, m);
        break;
      }
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...gs });
        const m = asMatrix((args as unknown[] | null)?.[0]);
        if (m) gs.ctm = mul(gs.ctm, m);
        break;
      }
      case OPS.paintFormXObjectEnd:
        gs = stack.pop() ?? gs;
        break;
      case OPS.setStrokeRGBColor:
      case OPS.setStrokeCMYKColor:
      case OPS.setStrokeColor:
      case OPS.setStrokeColorN:
        gs.stroke = luminance(args, "rgb");
        break;
      case OPS.setDash: {
        const arr = (args as unknown[] | null)?.[0] as ArrayLike<number> | undefined;
        let off = 0;
        if (arr && arr.length >= 2)
          for (let q = 1; q < arr.length; q += 2) off = Math.max(off, Number(arr[q]) || 0);
        gs.dashOff = off;
        break;
      }
      case OPS.setStrokeGray:
        gs.stroke = luminance(args, "gray");
        break;
      case OPS.setFillRGBColor:
      case OPS.setFillCMYKColor:
      case OPS.setFillColor:
      case OPS.setFillColorN:
        gs.fill = luminance(args, "rgb");
        break;
      case OPS.setFillGray:
        gs.fill = luminance(args, "gray");
        break;
      case OPS.constructPath:
        handlePath(c, args, gs, viewport);
        break;
      default:
        if (IMAGE_OPS.has(fn) || fn === OPS.paintImageMaskXObject) {
          // Bild füllt das Einheitsquadrat unter der CTM: nur nennenswerte Flächen zählen (> 1 % der Seite)
          const m = gs.ctm;
          const area = Math.abs(m[0] * m[3] - m[1] * m[2]);
          if (area > 0.01 * pageAreaPt) c.images = true;
          if (c.imageRects.length < 500) {
            const d = mul(viewport, m);
            const xs = [d[4], d[0] + d[4], d[2] + d[4], d[0] + d[2] + d[4]].map(
              (v) => v * MM_PER_PT,
            );
            const ys = [d[5], d[1] + d[5], d[3] + d[5], d[1] + d[3] + d[5]].map(
              (v) => v * MM_PER_PT,
            );
            const x = Math.min(...xs);
            const y = Math.min(...ys);
            c.imageRects.push({ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y });
          }
        } else if (IMAGE_GROUP_OPS.has(fn)) c.images = true;
    }
  }
  // viele kleine gefüllte Rechtecke unter derselben CTM = QR-Code/Muster → wie Bild behandeln
  for (const rects of c.smallFills.values()) {
    if (rects.length >= 40) {
      const x1 = Math.min(...rects.map((r) => r.x));
      const y1 = Math.min(...rects.map((r) => r.y));
      const x2 = Math.max(...rects.map((r) => r.x + r.w));
      const y2 = Math.max(...rects.map((r) => r.y + r.h));
      c.imageRects.push({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      continue;
    }
    for (const r of rects) addFilledRect(c, r);
  }
  c.smallFills.clear();
  return c;
}

function addFilledRect(c: Collector, r: RectMm): void {
  if (r.h < THIN_FILL && r.w >= MIN_SEG) addSeg(c, r.x, r.y + r.h / 2, r.x + r.w, r.y + r.h / 2);
  else if (r.w < THIN_FILL && r.h >= MIN_SEG)
    addSeg(c, r.x + r.w / 2, r.y, r.x + r.w / 2, r.y + r.h);
}

function handlePath(c: Collector, args: unknown, gs: GState, viewport: Matrix): void {
  const paintOp = (args as unknown[] | null)?.[0];
  if (typeof paintOp !== "number") return;
  const stroke = STROKE_OPS.has(paintOp) && !isWhite(gs.stroke);
  const fill = FILL_OPS.has(paintOp) && !isWhite(gs.fill);
  const whiteFill = FILL_OPS.has(paintOp) && isWhite(gs.fill) && !stroke;
  if (!stroke && !fill && !whiteFill) return; // endPath/Clip oder unsichtbar
  const data = pathDataOf(args);
  if (!data) return;
  const m = mul(viewport, gs.ctm);
  const subs = parseSubPaths(data, m, fill || whiteFill || CLOSE_OPS.has(paintOp));
  c.dashTol =
    stroke && gs.dashOff > 0
      ? Math.min(8, gs.dashOff * Math.hypot(m[0], m[1]) * MM_PER_PT * 1.15)
      : 0;
  if (whiteFill) {
    for (const sp of subs) {
      const r = rectOf(sp);
      if (r && r.w >= BOX_MIN && r.h >= 2 && r.h < GAP_BOX_MAX_H && c.hintRects.length < 2000)
        c.hintRects.push(r);
    }
    return;
  }
  // gefüllter Rahmen (äußeres + inneres Rechteck): sichtbare Seiten als dünne Balken
  if (!stroke && subs.length === 2) {
    const a = rectOf(subs[0] as SubPath);
    const b = rectOf(subs[1] as SubPath);
    if (a && b) {
      const [o, i] = a.w * a.h >= b.w * b.h ? [a, b] : [b, a];
      const top = i.y - o.y;
      const bottom = o.y + o.h - (i.y + i.h);
      const left = i.x - o.x;
      const right = o.x + o.w - (i.x + i.w);
      if ([top, bottom, left, right].every((d) => d > -0.3 && d < 3)) {
        if (top > 0.1) addSeg(c, o.x, o.y + top / 2, o.x + o.w, o.y + top / 2);
        if (bottom > 0.1) addSeg(c, o.x, o.y + o.h - bottom / 2, o.x + o.w, o.y + o.h - bottom / 2);
        if (left > 0.1) addSeg(c, o.x + left / 2, o.y, o.x + left / 2, o.y + o.h);
        if (right > 0.1) addSeg(c, o.x + o.w - right / 2, o.y, o.x + o.w - right / 2, o.y + o.h);
        return;
      }
    }
  }
  for (const sp of subs) {
    if (sp.curve) {
      const rr = roundedRectOf(sp);
      if (rr && (stroke || (gs.fill !== null && gs.fill > 0.6))) addRectEdges(c, rr);
      else if (stroke && c.chords.length < 4000)
        for (const e of sp.edges) {
          const dx = Math.abs(e.x2 - e.x1);
          const dy = Math.abs(e.y2 - e.y1);
          if (e.curve && dx > 0.3 && dy > 0.3 && dx < 15 && dy < 15) c.chords.push(e);
        }
      continue;
    }
    if (stroke) {
      for (const e of sp.edges) addSeg(c, e.x1, e.y1, e.x2, e.y2);
      continue;
    }
    // nur gefüllt: dünne Balken = Linien, helle Flächen = Rechteck, sonst (Glyphen, Flächen) ignorieren
    const r = rectOf(sp);
    if (!r) continue;
    if (Math.max(r.w, r.h) < 6) {
      const key = gs.ctm.map((v) => v.toFixed(3)).join(",");
      const list = c.smallFills.get(key) ?? [];
      list.push(r);
      c.smallFills.set(key, list);
    } else if (r.h < THIN_FILL || r.w < THIN_FILL) addFilledRect(c, r);
    else if (gs.fill !== null && gs.fill > 0.6 && r.w >= BOX_MIN && r.h >= BOX_MIN)
      addRectEdges(c, r);
  }
}

/** Kollineare Segmente zusammenfügen (gleiche Lage, Überlappung oder kleine Lücke). */
function mergeH(segs: HSeg[]): HSeg[] {
  const s = [...segs].sort((a, b) => a.y - b.y || a.x1 - b.x1);
  const out: HSeg[] = [];
  let band: HSeg[] = [];
  const flush = (): void => {
    band.sort((a, b) => a.x1 - b.x1);
    let cur: HSeg | null = null;
    for (const g of band) {
      if (cur && g.x1 <= cur.x2 + Math.max(MERGE_GAP, cur.tol ?? 0, g.tol ?? 0)) {
        cur.x2 = Math.max(cur.x2, g.x2);
        cur.tol = Math.max(cur.tol ?? 0, g.tol ?? 0);
        cur.y = (cur.y + g.y) / 2;
      } else {
        if (cur) out.push(cur);
        cur = { ...g };
      }
    }
    if (cur) out.push(cur);
    band = [];
  };
  for (const g of s) {
    if (band.length && g.y - (band[0] as HSeg).y > MERGE_POS_TOL) flush();
    band.push(g);
  }
  flush();
  return out;
}

function mergeV(segs: VSeg[]): VSeg[] {
  return mergeH(segs.map((v) => ({ y: v.x, x1: v.y1, x2: v.y2, tol: v.tol }))).map((h) => ({
    x: h.y,
    y1: h.x1,
    y2: h.x2,
    tol: h.tol,
  }));
}

/** Werte clustern (sortiert, Toleranz zum Clusteranfang), liefert Mittelwerte. */
function cluster(values: number[], tol: number): number[] {
  const s = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  let group: number[] = [];
  for (const v of s) {
    if (group.length && v - (group[0] as number) > tol) {
      out.push(group.reduce((a, b) => a + b, 0) / group.length);
      group = [];
    }
    group.push(v);
  }
  if (group.length) out.push(group.reduce((a, b) => a + b, 0) / group.length);
  return out;
}

const nearestIdx = (arr: number[], v: number): number => {
  let best = 0;
  for (let i = 1; i < arr.length; i++)
    if (Math.abs((arr[i] as number) - v) < Math.abs((arr[best] as number) - v)) best = i;
  return best;
};

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** Gleichmäßiger Abstand (Karo/Lineatur)? Liefert den Abstand oder null. */
function uniformPitch(pos: number[]): number | null {
  if (pos.length < 2) return null;
  const d: number[] = [];
  for (let i = 1; i < pos.length; i++) d.push((pos[i] as number) - (pos[i - 1] as number));
  const p = median(d);
  if (p < GRID_PITCH_MIN || p > GRID_PITCH_MAX) return null;
  return d.every((x) => Math.abs(x - p) <= 0.3) ? p : null;
}

class UnionFind {
  private p: Int32Array;
  constructor(n: number) {
    this.p = new Int32Array(n);
    for (let i = 0; i < n; i++) this.p[i] = i;
  }
  find(i: number): number {
    let r = i;
    while (this.p[r] !== r) r = this.p[r] as number;
    while (this.p[i] !== r) {
      const nx = this.p[i] as number;
      this.p[i] = r;
      i = nx;
    }
    return r;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p[ra] = rb;
  }
}

/** Intervalle [a,b] zusammenfassen */
function unionIntervals(iv: [number, number][]): [number, number][] {
  const s = [...iv].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const x of s) {
    const last = out[out.length - 1];
    if (last && x[0] <= last[1] + MERGE_GAP) last[1] = Math.max(last[1], x[1]);
    else out.push([x[0], x[1]]);
  }
  return out;
}

const covers = (iv: [number, number][] | undefined, a: number, b: number): boolean =>
  !!iv?.some(([s, e]) => s <= a + COVER_TOL && e >= b - COVER_TOL);

interface Structure {
  /** Zellen (≥ 1); Komponente mit genau einer Zelle = einzelnes Rechteck */
  cells: RectMm[];
  grid: { rect: RectMm; pitch: number } | null;
}

/** Zellen bzw. Karo-Raster einer Komponente aus H/V-Segmenten. */
function analyzeComponent(hs: HSeg[], vs: VSeg[]): Structure {
  const ys = cluster(
    hs.map((h) => h.y),
    CLUSTER_TOL,
  );
  const xs = cluster(
    vs.map((v) => v.x),
    CLUSTER_TOL,
  );
  const none: Structure = { cells: [], grid: null };
  if (ys.length < 2 || xs.length < 2) return none;
  const rows = ys.length - 1;
  const cols = xs.length - 1;
  // Karo-Raster: ≥ 4×4 Kästchen, ≥ 48 insgesamt, gleicher Abstand in x und y
  if (rows >= 4 && cols >= 4 && rows * cols >= 48) {
    const py = uniformPitch(ys);
    const px = uniformPitch(xs);
    if (py !== null && px !== null && Math.abs(px - py) <= 0.6) {
      const x1 = Math.min(...hs.map((h) => h.x1));
      const x2 = Math.max(...hs.map((h) => h.x2));
      const y1 = Math.min(...vs.map((v) => v.y1));
      const y2 = Math.max(...vs.map((v) => v.y2));
      return {
        cells: [],
        grid: { rect: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }, pitch: (px + py) / 2 },
      };
    }
  }
  if (rows * cols > MAX_GRID_CELLS) return none;
  const hIv: [number, number][][] = ys.map(() => []);
  for (const h of hs) hIv[nearestIdx(ys, h.y)]?.push([h.x1, h.x2]);
  const vIv: [number, number][][] = xs.map(() => []);
  for (const v of vs) vIv[nearestIdx(xs, v.x)]?.push([v.y1, v.y2]);
  const hU = hIv.map(unionIntervals);
  const vU = vIv.map(unionIntervals);
  const used = new Uint8Array(rows * cols);
  const cells: RectMm[] = [];
  for (let i = 0; i < rows; i++) {
    const top = ys[i] as number;
    for (let j = 0; j < cols; j++) {
      if (used[i * cols + j]) continue;
      const left = xs[j] as number;
      if (!covers(vU[j], top, ys[i + 1] as number)) continue;
      // rechte Wand suchen (verbundene Spalten), dann untere Kante (verbundene Zeilen)
      let k = j + 1;
      while (k < xs.length && !covers(vU[k], top, ys[i + 1] as number)) k++;
      if (k >= xs.length) continue;
      const right = xs[k] as number;
      if (!covers(hU[i], left, right)) continue;
      let m = i + 1;
      while (m < ys.length && !covers(hU[m], left, right)) m++;
      if (m >= ys.length) continue;
      const bottom = ys[m] as number;
      if (!covers(vU[j], top, bottom) || !covers(vU[k], top, bottom)) continue;
      for (let a = i; a < m; a++) for (let b = j; b < k; b++) used[a * cols + b] = 1;
      if (right - left >= MIN_CELL && bottom - top >= MIN_CELL)
        cells.push({ x: left, y: top, w: right - left, h: bottom - top });
    }
  }
  return { cells, grid: null };
}

/**
 * Abgerundete Ecken: Ein Eckbogen verbindet das Ende einer H-Kante mit dem einer V-Kante.
 * Beide Kanten werden bis zur gedachten Ecke verlängert, damit der Kasten als Rechteck erkannt wird.
 */
function closeRoundedCorners(hs: HSeg[], vs: VSeg[], chords: Edge[]): void {
  const tol = 1;
  for (const ch of chords) {
    for (const [ax, ay, bx, by] of [
      [ch.x1, ch.y1, ch.x2, ch.y2],
      [ch.x2, ch.y2, ch.x1, ch.y1],
    ] as [number, number, number, number][]) {
      const h = hs.find(
        (s) => Math.abs(s.y - ay) < tol && (Math.abs(s.x1 - ax) < tol || Math.abs(s.x2 - ax) < tol),
      );
      if (!h) continue;
      const v = vs.find(
        (s) => Math.abs(s.x - bx) < tol && (Math.abs(s.y1 - by) < tol || Math.abs(s.y2 - by) < tol),
      );
      if (!v) continue;
      if (Math.abs(h.x1 - ax) < tol) h.x1 = Math.min(h.x1, v.x);
      else h.x2 = Math.max(h.x2, v.x);
      if (Math.abs(v.y1 - by) < tol) v.y1 = Math.min(v.y1, h.y);
      else v.y2 = Math.max(v.y2, h.y);
      break;
    }
  }
}

// ---------------------------------------------------------------- Text
interface TextBox {
  x: number;
  /** Oberkante (Grundlinie − 0,8 × Schriftgrad) */
  y: number;
  w: number;
  h: number;
  baseline: number;
  fontMm: number;
  str: string;
  /** nur Unterstriche/Punkte/Leerzeichen */
  onlyRuns: boolean;
}

interface TextRun {
  x1: number;
  x2: number;
  baseline: number;
  fontMm: number;
  /** anderer Text links bzw. rechts in derselben Zeile */
  before: boolean;
  after: boolean;
  item: TextBox;
}

const RUN_RE = /_{3,}|[.…](?:\s?[.…])+/g;

/** Ungefähre Helvetica-Breiten (1/1000 em) für die Lage der Folge im Item. */
function charWeight(ch: string): number {
  if (ch === "_") return 556;
  if (ch === "…") return 1000;
  if (" .,:;!'|".includes(ch)) return 278;
  if ("ijl".includes(ch)) return 222;
  if ("Iftr()[]-".includes(ch)) return 310;
  if ("mM".includes(ch)) return 833;
  if ("wW".includes(ch)) return 800;
  if (/[A-ZÄÖÜ]/.test(ch)) return 667;
  return 556;
}

interface TextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
}

function collectText(
  items: unknown[],
  styles: Record<string, { fontFamily?: string }>,
  viewport: Matrix,
): { boxes: TextBox[]; runs: TextRun[]; hasText: boolean } {
  const boxes: TextBox[] = [];
  const raw: { box: TextBox; runs: { x1: number; x2: number; s: number; e: number }[] }[] = [];
  let hasText = false;
  const k = MM_PER_PT;
  for (const it of items.slice(0, MAX_TEXT_ITEMS) as TextItemLike[]) {
    const str = it.str;
    if (typeof str !== "string" || !str.trim()) continue;
    hasText = true;
    const t = it.transform;
    if (!t || t.length < 6 || !(it.width && it.width > 0)) continue;
    const [a, b, c, d, e, f] = t as [number, number, number, number, number, number];
    const dirLen = Math.hypot(a, b) || 1;
    const fontPt = it.height && it.height > 0 ? it.height : Math.hypot(c, d);
    const w = it.width;
    const p0x = (viewport[0] * e + viewport[2] * f + viewport[4]) * k;
    const p0y = (viewport[1] * e + viewport[3] * f + viewport[5]) * k;
    const ex = e + (w * a) / dirLen;
    const ey = f + (w * b) / dirLen;
    const p1x = (viewport[0] * ex + viewport[2] * ey + viewport[4]) * k;
    const p1y = (viewport[1] * ex + viewport[3] * ey + viewport[5]) * k;
    // nur horizontal (links → rechts) laufender Text in Seitenansicht
    if (Math.abs(p1y - p0y) > 0.5 || p1x <= p0x) continue;
    const scale = Math.hypot(viewport[0], viewport[1]);
    const fontMm = fontPt * scale * k;
    const box: TextBox = {
      x: p0x,
      y: p0y - 0.8 * fontMm,
      w: p1x - p0x,
      h: fontMm,
      baseline: p0y,
      fontMm,
      str,
      onlyRuns: str.replace(RUN_RE, "").trim() === "",
    };
    boxes.push(box);
    const runs: { x1: number; x2: number; s: number; e: number }[] = [];
    RUN_RE.lastIndex = 0;
    const mono = styles[it.fontName ?? ""]?.fontFamily === "monospace";
    const weights = [...str].map((ch) => (mono ? 1 : charWeight(ch)));
    const total = weights.reduce((x, y) => x + y, 0) || 1;
    const prefix = (idx: number): number => {
      let s = 0;
      for (let i = 0; i < idx; i++) s += weights[i] as number;
      return s;
    };
    for (const mt of str.matchAll(RUN_RE)) {
      const token = mt[0];
      if (token[0] !== "_") {
        const dots = [...token].reduce((n, ch) => n + (ch === "…" ? 3 : ch === "." ? 1 : 0), 0);
        if (dots < 4) continue;
      }
      // Index in Codepoints (für Gewichte)
      const s = [...str.slice(0, mt.index)].length;
      const eIdx = s + [...token].length;
      runs.push({
        x1: box.x + (box.w * prefix(s)) / total,
        x2: box.x + (box.w * prefix(eIdx)) / total,
        s,
        e: eIdx,
      });
    }
    if (runs.length) raw.push({ box, runs });
  }
  const runs: TextRun[] = [];
  for (const { box, runs: rs } of raw) {
    const chars = [...box.str];
    for (const r of rs) {
      let before = chars.slice(0, r.s).join("").trim() !== "";
      let after = chars.slice(r.e).join("").replace(RUN_RE, "").trim() !== "";
      for (const o of boxes) {
        if (o === box || o.onlyRuns || Math.abs(o.baseline - box.baseline) > 1.5) continue;
        if (o.x + o.w <= r.x1 + 0.5 && r.x1 - (o.x + o.w) < 20) before = true;
        if (o.x >= r.x2 - 0.5 && o.x - r.x2 < 20) after = true;
      }
      runs.push({
        x1: r.x1,
        x2: r.x2,
        baseline: box.baseline,
        fontMm: box.fontMm,
        before,
        after,
        item: box,
      });
    }
  }
  return { boxes, runs, hasText };
}

// ---------------------------------------------------------------- Hauptfunktion
const center = (r: RectMm): [number, number] => [r.x + r.w / 2, r.y + r.h / 2];
const inside = (r: RectMm, x: number, y: number, pad = 0): boolean =>
  x > r.x + pad && x < r.x + r.w - pad && y > r.y + pad && y < r.y + r.h - pad;
const roundRect = (r: RectMm): RectMm => ({ x: r2(r.x), y: r2(r.y), w: r2(r.w), h: r2(r.h) });

interface LineCand {
  y: number;
  x1: number;
  x2: number;
  conf: number;
  fromText: TextBox | null;
  /** fester Feldrahmen (Lückenkasten), sonst aus Hindernissen berechnet */
  rect?: RectMm | undefined;
}

export async function analyzeVector(page: PDFPageProxy, pageIndex: number): Promise<VectorResult> {
  const vp = page.getViewport({ scale: 1 });
  const viewport = asMatrix(vp.transform) ?? [1, 0, 0, -1, 0, vp.height];
  const pageW = vp.width * MM_PER_PT;
  const pageH = vp.height * MM_PER_PT;
  const [ol, tc] = await Promise.all([
    page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE }),
    page.getTextContent(),
  ]);
  const col = collectSegments(ol.fnArray, ol.argsArray, viewport, vp.width * vp.height);
  const text = collectText(
    tc.items as unknown[],
    tc.styles as Record<string, { fontFamily?: string }>,
    viewport,
  );
  const hasVectorLines = col.h.length + col.v.length > 0;

  const hs = mergeH(col.h);
  const vs = mergeV(col.v);
  closeRoundedCorners(hs, vs, col.chords);

  // Zusammenhangskomponenten: H und V, die sich kreuzen oder berühren
  const uf = new UnionFind(hs.length + vs.length);
  const vOrder = vs.map((_, i) => i).sort((a, b) => (vs[a] as VSeg).x - (vs[b] as VSeg).x);
  const vXs = vOrder.map((i) => (vs[i] as VSeg).x);
  const lowerBound = (x: number): number => {
    let lo = 0;
    let hi = vXs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((vXs[mid] as number) < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  hs.forEach((h, hi) => {
    for (let p = lowerBound(h.x1 - CROSS_TOL); p < vXs.length; p++) {
      if ((vXs[p] as number) > h.x2 + CROSS_TOL) break;
      const vi = vOrder[p] as number;
      const v = vs[vi] as VSeg;
      if (h.y >= v.y1 - CROSS_TOL && h.y <= v.y2 + CROSS_TOL) uf.union(hi, hs.length + vi);
    }
  });
  const comps = new Map<number, { h: HSeg[]; v: VSeg[] }>();
  hs.forEach((h, i) => {
    const r = uf.find(i);
    const c = comps.get(r) ?? { h: [], v: [] };
    c.h.push(h);
    comps.set(r, c);
  });
  vs.forEach((v, i) => {
    const r = uf.find(hs.length + i);
    const c = comps.get(r) ?? { h: [], v: [] };
    c.v.push(v);
    comps.set(r, c);
  });

  const grids: { rect: RectMm; pitch: number }[] = [];
  const tableCells: RectMm[] = [];
  const singleRects: RectMm[] = [];
  const freeH: HSeg[] = [];
  for (const c of comps.values()) {
    const st = c.v.length && c.h.length ? analyzeComponent(c.h, c.v) : { cells: [], grid: null };
    if (st.grid) grids.push(st.grid);
    else if (st.cells.length === 1) singleRects.push(st.cells[0] as RectMm);
    else if (st.cells.length > 1) tableCells.push(...st.cells);
    else freeH.push(...c.h);
  }

  // Linienraster (nur waagerecht): ≥ 10 Linien gleicher Ausdehnung, gleicher Abstand < 8 mm
  const longFree = freeH.filter((h) => h.x2 - h.x1 > MIN_LINE_LEN).sort((a, b) => a.y - b.y);
  const inRuling = new Set<HSeg>();
  {
    const groups: HSeg[][] = [];
    for (const h of longFree) {
      const g = groups.find(
        (gr) => Math.abs((gr[0] as HSeg).x1 - h.x1) < 1 && Math.abs((gr[0] as HSeg).x2 - h.x2) < 1,
      );
      if (g) g.push(h);
      else groups.push([h]);
    }
    for (const g of groups) {
      let start = 0;
      for (let i = 1; i <= g.length; i++) {
        const d = i < g.length ? (g[i] as HSeg).y - (g[i - 1] as HSeg).y : -1;
        const d0 = i - start >= 2 ? (g[start + 1] as HSeg).y - (g[start] as HSeg).y : d;
        if (i < g.length && d >= GRID_PITCH_MIN && d < 8 && Math.abs(d - d0) <= 0.3) continue;
        const run = g.slice(start, i);
        if (run.length >= 10) {
          const pitch = uniformPitch(run.map((h) => h.y));
          if (pitch !== null) {
            const first = run[0] as HSeg;
            const last = run[run.length - 1] as HSeg;
            grids.push({
              rect: { x: first.x1, y: first.y, w: first.x2 - first.x1, h: last.y - first.y },
              pitch,
            });
            for (const h of run) inRuling.add(h);
          }
        }
        start = i < g.length && d >= GRID_PITCH_MIN && d < 8 ? i - 1 : i;
      }
    }
  }

  // Linienkandidaten: freie Vektorlinien + Unterstrich-/Punktfolgen
  const lines: LineCand[] = [];
  const vectorGaps: RectMm[] = [];
  for (const h of longFree) {
    if (inRuling.has(h)) continue;
    // Kopf-/Fußzeilen-Trennlinie
    if (h.x2 - h.x1 > 0.7 * pageW && (h.y < 0.1 * pageH || h.y > 0.92 * pageH)) continue;
    // Unterstreichung einer Überschrift: Text direkt darüber über mehr als die halbe Länge
    let covered = 0;
    for (const t of text.boxes) {
      if (t.onlyRuns || h.y - t.baseline < -0.3 || h.y - t.baseline > 4) continue;
      covered += Math.max(0, Math.min(h.x2, t.x + t.w) - Math.max(h.x1, t.x));
    }
    if (covered > 0.6 * (h.x2 - h.x1)) continue;
    // Kasten-Hinweis (weißer Lückenkasten mit Unterstrich an der Unterkante)
    const hint = col.hintRects.find(
      (r) =>
        Math.abs(r.y + r.h - h.y) < 1.2 &&
        Math.abs(r.x - h.x1) < 1.5 &&
        Math.abs(r.x + r.w - h.x2) < 1.5,
    );
    // Linie im Fließtext (Text links/rechts auf derselben Zeile) → Lücke
    let left = false;
    let right = false;
    let fontMm = 0;
    for (const t of text.boxes) {
      if (t.onlyRuns || t.baseline < h.y - 5 || t.baseline > h.y + 1) continue;
      if (t.x + t.w <= h.x1 + 1 && h.x1 - (t.x + t.w) < 20) left = true;
      else if (t.x >= h.x2 - 1 && t.x - h.x2 < 20) right = true;
      else continue;
      fontMm = Math.max(fontMm, t.fontMm);
    }
    const len = h.x2 - h.x1;
    const inLine = (left && right) || len < 30;
    if ((left || right) && (hint || (len < GAP_MAX_LEN && inLine))) {
      const gh = Math.min(LINE_H_MAX, Math.max(3.5, fontMm * 1.6));
      vectorGaps.push(hint ?? { x: h.x1, y: h.y - gh, w: len, h: gh });
      continue;
    }
    lines.push({ y: h.y, x1: h.x1, x2: h.x2, conf: 0.9, fromText: null, rect: hint });
  }
  const gaps: FieldSuggestion[] = vectorGaps.map((r) => ({
    pageIndex,
    kind: "gap" as const,
    rect: roundRect(r),
    linePitchMm: null,
    confidence: 0.75,
    source: "vector" as const,
  }));
  for (const r of text.runs) {
    const len = r.x2 - r.x1;
    if (len < 3) continue;
    const embedded = r.before || r.after;
    if (len < GAP_MAX_LEN && embedded) {
      const h = Math.min(LINE_H_MAX, Math.max(3.5, r.fontMm * 1.25));
      gaps.push({
        pageIndex,
        kind: "gap",
        rect: roundRect({ x: r.x1, y: r.baseline - h, w: len, h }),
        linePitchMm: null,
        confidence: 0.7,
        source: "vector",
      });
      continue;
    }
    if (len < MIN_LINE_LEN) continue;
    // gezeichnete Linie an derselben Stelle gewinnt
    const dup = lines.some(
      (l) =>
        !l.fromText &&
        Math.abs(l.y - r.baseline) < 1.5 &&
        Math.min(l.x2, r.x2) - Math.max(l.x1, r.x1) > 0.5 * len,
    );
    if (!dup) lines.push({ y: r.baseline, x1: r.x1, x2: r.x2, conf: 0.8, fromText: r.item });
  }

  // Höhe der Linienfelder: Abstand zum nächsten Hindernis darüber (Linie, Text), 5–9 mm
  const obstacles: HSeg[] = [
    ...hs,
    ...text.boxes.map((t) => ({ y: t.baseline + 0.2 * t.fontMm, x1: t.x, x2: t.x + t.w })),
    ...lines.map((l) => ({ y: l.y, x1: l.x1, x2: l.x2 })),
  ];
  const lineFields: FieldSuggestion[] = lines.map((l) => {
    if (l.rect)
      return {
        pageIndex,
        kind: "line" as const,
        rect: roundRect(l.rect),
        linePitchMm: null,
        confidence: l.conf,
        source: "vector" as const,
      };
    let best = Number.NEGATIVE_INFINITY;
    for (const o of obstacles) {
      if (o.y >= l.y - 1.5 || o.y <= best) continue;
      if (Math.min(o.x2, l.x2) - Math.max(o.x1, l.x1) <= 0.5) continue;
      best = o.y;
    }
    const h = Math.min(LINE_H_MAX, Math.max(LINE_H_MIN, l.y - best));
    return {
      pageIndex,
      kind: "line",
      rect: roundRect({ x: l.x1, y: l.y - h, w: l.x2 - l.x1, h }),
      linePitchMm: null,
      confidence: l.conf,
      source: "vector",
    };
  });

  // Kästchen und Zellen
  const textCenters = text.boxes.filter((t) => !t.onlyRuns).map((t) => center(t));
  const otherCenters = [
    ...lineFields.map((f) => [f.rect.x + f.rect.w / 2, f.rect.y + f.rect.h] as [number, number]),
    ...gaps.map((g) => center(g.rect)),
  ];
  const boxes: { rect: RectMm; conf: number }[] = [];
  for (const cell of tableCells) {
    if (textCenters.some(([x, y]) => inside(cell, x, y))) continue;
    if (otherCenters.some(([x, y]) => inside(cell, x, y))) continue;
    boxes.push({ rect: cell, conf: 0.9 });
  }
  const pageFrame = (r: RectMm): boolean => r.w >= 0.85 * pageW && r.h >= 0.85 * pageH;
  for (const r of singleRects) {
    if (pageFrame(r) || r.w < SINGLE_CHAR_MIN || r.h < SINGLE_CHAR_MIN) continue;
    if (otherCenters.some(([x, y]) => inside(r, x, y))) continue;
    if (col.imageRects.some((im) => inside(r, ...center(im)))) continue; // Infokasten mit Bild/QR
    // flaches Rechteck in einer Textzeile: Lücke (bzw. Linie, wenn lang und nicht im Fließtext)
    if (r.h < GAP_BOX_MAX_H && r.w >= BOX_MIN) {
      let left = false;
      let right = false;
      for (const t of text.boxes) {
        if (t.onlyRuns) continue;
        const cy = t.y + t.h / 2;
        if (cy < r.y - 1 || cy > r.y + r.h + 1) continue;
        const te = t.x + t.w;
        if (te <= r.x + 1 && r.x - te < 20) left = true;
        if (t.x >= r.x + r.w - 1 && t.x - (r.x + r.w) < 20) right = true;
      }
      if (left || right) {
        const embedded = (left && right) || r.w < 30;
        if (r.w < GAP_MAX_LEN && embedded)
          gaps.push({
            pageIndex,
            kind: "gap",
            rect: roundRect(r),
            linePitchMm: null,
            confidence: 0.75,
            source: "vector",
          });
        else
          lineFields.push({
            pageIndex,
            kind: "line",
            rect: roundRect(r),
            linePitchMm: null,
            confidence: 0.85,
            source: "vector",
          });
        continue;
      }
    }
    if (
      tableCells.some((c) => inside(r, ...center(c))) ||
      singleRects.some((o) => o !== r && inside(r, ...center(o)))
    )
      continue; // Rahmen um andere Felder
    let textArea = 0;
    let textInside = false;
    const baselines: number[] = [];
    for (const t of text.boxes) {
      if (t.onlyRuns) continue;
      const [cx, cy] = center(t);
      if (!inside(r, cx, cy)) continue;
      textInside = true;
      textArea += t.w * t.h;
      if (!baselines.some((b) => Math.abs(b - t.baseline) < 1)) baselines.push(t.baseline);
    }
    // Infokasten (mehrere Textzeilen) bzw. beschrifteter Kasten: kein Feld
    if (textInside && (r.h < 15 || textArea > 0.15 * r.w * r.h || baselines.length >= 2)) continue;
    boxes.push({ rect: r, conf: 0.9 });
  }
  // Einzelzeichen-Kästchen: klein und mit gleichartigem Nachbarn in derselben Zeile
  const small = (r: RectMm): boolean => r.w < SINGLE_CHAR_MAX && r.h < SINGLE_CHAR_MAX;
  const boxFields: FieldSuggestion[] = [];
  for (const b of boxes) {
    const r = b.rect;
    let singleChar = false;
    if (small(r)) {
      singleChar =
        boxes.some(
          (o) =>
            o !== b &&
            small(o.rect) &&
            Math.abs(o.rect.y - r.y) < 1 &&
            Math.abs(o.rect.h - r.h) < 1.5 &&
            Math.abs(o.rect.w - r.w) < 1.5 &&
            Math.abs(center(o.rect)[0] - center(r)[0]) < 3 * Math.max(r.w, o.rect.w),
        ) ||
        // Ankreuzliste: gleich große Kästchen untereinander
        boxes.some(
          (o) =>
            o !== b &&
            small(o.rect) &&
            Math.abs(o.rect.x - r.x) < 1 &&
            Math.abs(o.rect.h - r.h) < 1 &&
            Math.abs(o.rect.w - r.w) < 1 &&
            Math.abs(o.rect.y - r.y) < 20,
        );
      if (!singleChar && (r.w < BOX_MIN || r.h < BOX_MIN)) continue;
    } else if (r.w < BOX_MIN || r.h < BOX_MIN) continue;
    boxFields.push({
      pageIndex,
      kind: "box",
      rect: roundRect(r),
      linePitchMm: null,
      confidence: singleChar ? 0.85 : b.conf,
      source: "vector",
      ...(singleChar ? { singleChar: true } : {}),
    });
  }

  const gridFields: FieldSuggestion[] = grids.map((g) => ({
    pageIndex,
    kind: "grid_area",
    rect: roundRect(g.rect),
    linePitchMm: r2(g.pitch),
    confidence: 0.7,
    source: "vector",
  }));

  // Snap-Kandidaten
  const snapLines: SnapLine[] = [
    ...hs.map((h) => ({ y: h.y, x1: h.x1, x2: h.x2 })),
    ...lines.filter((l) => l.fromText).map((l) => ({ y: l.y, x1: l.x1, x2: l.x2 })),
  ]
    .sort((a, b) => b.x2 - b.x1 - (a.x2 - a.x1))
    .slice(0, MAX_SNAP)
    .map((l) => ({ y: r2(l.y), x1: r2(l.x1), x2: r2(l.x2) }))
    .sort((a, b) => a.y - b.y || a.x1 - b.x1);
  const snapBoxes: RectMm[] = [...tableCells, ...singleRects.filter((r) => !pageFrame(r))]
    .slice(0, MAX_SNAP)
    .map(roundRect);

  return {
    fields: [...lineFields, ...gaps, ...boxFields, ...gridFields],
    snap: { lines: snapLines, boxes: snapBoxes },
    hasVectorLines,
    hasText: text.hasText,
    hasImages: col.images,
  };
}
