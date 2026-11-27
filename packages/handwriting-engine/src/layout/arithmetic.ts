/**
 * Schriftliches Rechnen (Spec 03 §4.3, Spec 04 §6 REQ-ENG-011, REQ-RMP-022):
 * exakt eine Ziffer pro Kästchen, ausgerichtet am Papier-Raster aus `paperGeometry()`
 * (`Row.grid`), auf nicht-kariertem Papier an einem virtuellen Raster gleicher Größe (5 mm).
 *
 * - Ziffernhöhe 3,8 mm bei 5-mm-Kästchen (proportional bei anderen Rastern), Ziffer in ihrem
 *   Kästchen zentriert; Breite höchstens 88 % des Kästchens. Wackeln nur innerhalb des Kästchens
 *   (die Tinte bleibt mit ≥ 0,3 mm Rand im Kästchen).
 * - Übertragszeile (`small`): eigene Kästchenzeile, Ziffern ×0,6 in der unteren rechten Ecke.
 * - Striche (`line`) liegen auf der Kästchenlinie zwischen zwei Zeilen und belegen keine Zeile;
 *   doppelt = zwei Striche ±0,35 mm.
 * - Die erste Kästchenzeile steht auf der Grundlinie der aktuellen Schreibzeile; alle davon
 *   überdeckten Schreibzeilen werden verbraucht.
 */
import type { Block } from "@gng/markup";
import {
  type BlockState,
  flow,
  handLine,
  type Lead,
  openLine,
  type Placed,
  renderWord,
} from "./engine.ts";
import { glyphInk, mathGlyph } from "./math.ts";
import type { Row } from "./rows.ts";

type ArithmeticBlock = Extract<Block, { type: "arithmetic" }>;

const VIRTUAL_CELL_MM = 5;
const DIGIT_HEIGHT_RATIO = 3.8 / 5;
const MAX_WIDTH_RATIO = 0.88;
const CELL_MARGIN_MM = 0.3;
const SMALL = 0.6;
const DEG = Math.PI / 180;
const sin0 = Math.sin;

/** Arithmetik-Zeichen → Mathe-Zeichen (gleiche Profil-Kandidaten wie im Formelsatz). */
const CHAR_MAP: Record<string, string> = { "-": "−", "*": "·", x: "·" };

export function layoutArithmetic(
  st: BlockState,
  block: ArithmeticBlock,
  indent: number,
  lead: { lead: Lead; indent: number } | null,
): void {
  const ctx = st.ctx;
  const cursor = st.cursor;
  let ind = indent;
  if (lead) {
    flow(st, [], {
      indent: lead.indent,
      leadIndent: indent,
      lead: lead.lead,
      sizeMul: 1,
      heading2: false,
      start: block.span.start,
    });
    ind = lead.indent;
    if (ctx.stopped) return;
  }
  const digitRows = block.rows.filter((r) => r.kind === "digits").length;
  if (digitRows === 0) return;
  let cols = 0;
  for (const r of block.rows)
    cols = Math.max(cols, r.kind === "digits" ? r.cells.length : r.to + 1);

  let row: Row | null = cursor.next();
  if (!row) {
    ctx.overflowFrom(block.span.start);
    return;
  }
  const geom = (r: Row) => {
    const c = r.grid?.cellMm ?? VIRTUAL_CELL_MM;
    const ox = r.grid ? r.grid.originX : r.left;
    const x = ox + Math.ceil((r.left + ind - ox) / c - 1e-9) * c;
    const top = r.baselineY - c;
    return { c, x, top, bottom: top + digitRows * c };
  };
  let g = geom(row);
  // passt nicht mehr auf die Seite → neue Seite (einmal)
  if (g.bottom > row.areaBottom + 1e-6) {
    const prevPage = row.page;
    cursor.newPage();
    const r2 = cursor.next();
    if (!r2) {
      ctx.overflowFrom(block.span.start);
      return;
    }
    row = r2;
    g = geom(row);
    if (row.page !== prevPage && g.bottom > row.areaBottom + 1e-6)
      ctx.warn("word_too_long", "Rechnung ist länger als eine Seite", block.span);
  }
  if (g.x + cols * g.c > row.right + g.c + 1e-6)
    ctx.warn("word_too_long", "Rechnung ist breiter als die Zeile", block.span);
  // überdeckte Schreibzeilen verbrauchen
  for (let peek = cursor.peek(); peek && peek.page === row.page; peek = cursor.peek()) {
    if (peek.baselineY - peek.xHeight * 1.8 >= g.bottom - 1e-6) break;
    cursor.next();
  }

  const { c } = g;
  const page = row.page;
  const line = openLine(st, row, 1);
  line.slope = 0;
  const rng = st.rng.fork("arith");
  const env = st.mathEnv;
  const p = ctx.p;
  const J = line.J;
  const digitH = DIGIT_HEIGHT_RATIO * c;

  let ri = 0;
  for (let li = 0; li < block.rows.length; li++) {
    const r = block.rows[li] as ArithmeticBlock["rows"][number];
    if (r.kind === "line") {
      const y = g.top + ri * c;
      const lr = rng.fork(`l${li}`);
      const x0 = g.x + r.from * c + 0.2;
      const x1 = g.x + (r.to + 1) * c - 0.2;
      const offs = r.double ? [-0.35, 0.35] : [0];
      offs.forEach((o, k) =>
        handLine(ctx, page, x0, x1, () => y + o, lr.fork(`d${k}`), Math.min(J, 0.6), false),
      );
      continue;
    }
    const span = r.span ?? block.span;
    const placed: Placed[] = [];
    const cells: { x: number; y: number; w: number; h: number }[] = [];
    const cy0 = g.top + ri * c;
    r.cells.forEach((raw, col) => {
      if (raw === null || raw === " ") return;
      const ch = CHAR_MAP[raw] ?? raw;
      const sg = mathGlyph(env, ch, span);
      const ink = sg ? glyphInk(sg) : null;
      if (!sg || !ink) return;
      const cr = rng.fork(`r${li}c${col}`);
      const iw = ink.x1 - ink.x0;
      const ih = ink.y1 - ink.y0;
      const isDigit = /\p{N}/u.test(raw);
      const ref = isDigit ? ih : 1.7;
      let k = digitH / Math.max(0.3, ref);
      if (iw > 0) k = Math.min(k, (MAX_WIDTH_RATIO * c) / iw);
      if (ih > 0) k = Math.min(k, (MAX_WIDTH_RATIO * c) / ih);
      if (r.small) k *= SMALL;
      const cell = { x: g.x + col * c, y: cy0, w: c, h: c };
      // Zielmitte der Tinte
      let tx = cell.x + c / 2;
      let ty = cell.y + c / 2;
      if (r.small) {
        tx = cell.x + c - CELL_MARGIN_MM - 0.2 - (k * iw) / 2;
        ty = cell.y + c - CELL_MARGIN_MM - 0.2 - (k * ih) / 2;
      } else if (raw === "," || raw === ".") ty = cell.y + c - 0.9 - (k * ih) / 2;
      // Wackeln, aber innerhalb des Kästchens
      const jx = 0.3 * J * cr.range(-1, 1);
      const jy = 0.3 * J * cr.range(-1, 1);
      const rot = p.rotJitterDeg * 0.5 * J * cr.range(-1, 1) * DEG;
      const sh = Math.tan((p.slantDeg * 0.5 + p.shearJitterDeg * 0.4 * J * cr.range(-1, 1)) * DEG);
      const f = 1 + p.scaleJitter * 0.5 * J * cr.range(-1, 1);
      const pf = 1 + p.pressureJitter * J * cr.range(-1, 1);
      const s = k * f;
      // halbe Ausdehnung nach Scherung/Rotation plus elastische Verzerrung (Spec 04 §4)
      const slack = 0.1 + p.elasticAmpMm * J;
      const halfW = (s * iw) / 2 + (s * ih * (Math.abs(sh) + Math.abs(sin0(rot)))) / 2 + slack;
      const halfH = (s * ih) / 2 + (s * iw * Math.abs(sin0(rot))) / 2 + slack;
      const clampC = (v: number, lo: number, hi: number) =>
        lo > hi ? (lo + hi) / 2 : v < lo ? lo : v > hi ? hi : v;
      tx = clampC(tx + jx, cell.x + CELL_MARGIN_MM + halfW, cell.x + c - CELL_MARGIN_MM - halfW);
      ty = clampC(ty + jy, cell.y + CELL_MARGIN_MM + halfH, cell.y + c - CELL_MARGIN_MM - halfH);
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const a = s * cos;
      const b = s * (-sh * cos - sin);
      const cc = s * sin;
      const d = s * (cos - sh * sin);
      // Ursprung so, dass die Tintenmitte (mx, my) auf (tx, ty) landet
      const mx = (ink.x0 + ink.x1) / 2;
      const my = (ink.y0 + ink.y1) / 2;
      const ox = tx - (a * mx + b * my);
      const oy = ty - (cc * mx + d * my);
      placed.push({ g: sg, x: ox, s, a, b, c: cc, d, dy: oy - line.row.baselineY, pf });
      cells.push(cell);
    });
    renderWord(st, line, placed, 0, { source: "arithmetic", cells });
    ri++;
  }
}
