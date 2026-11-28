/**
 * Kern des Layouts (Spec 04 §3–§5): Wortaufbau, Variation, Verbindungen, Zeilen- und
 * Seitenumbruch. Arbeitet ausschließlich auf Schreibzeilen (`Row`) aus `rows.ts`.
 *
 * Zufall (ADR-0008): blockRng → fork(`line${n}`) → fork(`w${k}`) → fork(`g${i}`).
 * n = Zeilenzähler im Block, k = Wort in der Zeile, i = Glyphe im Wort. Die Variantenwahl
 * läuft über einen eigenen Block-Strom (`blockRng.fork("variants")`), weil sie vor dem
 * Zeilenumbruch feststehen muss. Kein Zustand wandert von Block zu Block.
 */
import type { Rng } from "@gng/ink-core";
import { type Block, type Inline, type SourceSpan, validateTex, type Warning } from "@gng/markup";
import type { EngineParams, LayoutTraceEvent } from "../types.ts";
import { layoutArithmetic } from "./arithmetic.ts";
import type { Lookup } from "./glyphs.ts";
import { type MathEnv, type PreparedMath, placeMath, prepareMath } from "./math.ts";
import { createNoise2, type Noise2 } from "./noise.ts";
import type { Cursor, Row } from "./rows.ts";
import {
  type CharInfo,
  MARK_STRIKE,
  MARK_UNDERLINE,
  type MissingKind,
  type ShapedGlyph,
  Shaper,
  VariantPicker,
} from "./shape.ts";

/** Ausgabestrich in Seitenkoordinaten (mm), noch ungerundet. */
export interface OutStroke {
  xs: number[];
  ys: number[];
  ts: number[];
  ps: number[] | null;
}

const ELASTIC_FREQ = 0.6;
/** Schreibgeschwindigkeit für konstruierte Striche/Verbindungen (ms pro mm) */
const MS_PER_MM = 10;
const MAX_WARNINGS_PER_CHAR = 50;
const CONNECT_TANGENT_MM = 1.5;
const MERGE_DISTANCE_MM = 3;
const DEG = Math.PI / 180;

export class LayoutContext {
  readonly pages: OutStroke[][] = [];
  readonly warnings: Warning[] = [];
  readonly overflow: SourceSpan[] = [];
  readonly jBase: number;
  readonly noiseX: Noise2;
  readonly noiseY: Noise2;
  private readonly missingCount = new Map<string, number>();
  /** Länge des Quelltexts, auf den sich die Spans gerade beziehen */
  sourceLen = 0;
  source = "";
  /** Feld, das gerade gesetzt wird (Feld-Targets): Warnungen tragen `fieldId`/`pageIndex` */
  field: { id: string; pageIndex: number } | null = null;
  /** true, sobald kein Platz mehr ist (Rest = overflow) */
  stopped = false;
  /** nominelle x-Höhe (für Einzüge hinter Listen-/Aufgaben-Labels) */
  nominalXh = 3;
  /** Erstzeilen-Einzug von Absätzen (mm, 0 = aus) */
  firstLineIndentMm = 0;
  /** zusätzlicher Abstand zwischen Blöcken (mm, 0 = aus) */
  paragraphMm = 0;

  constructor(
    readonly p: EngineParams,
    readonly lookup: Lookup,
    seed: number,
    readonly trace: ((e: LayoutTraceEvent) => void) | undefined,
  ) {
    this.jBase = 2 * (1 - p.neatness);
    this.noiseX = createNoise2(seed, "x");
    this.noiseY = createNoise2(seed, "y");
  }

  warn(code: Warning["code"], message: string, span?: SourceSpan): void {
    const w: Warning = { code, message };
    if (span) w.span = span;
    if (this.field) {
      w.fieldId = this.field.id;
      w.pageIndex = this.field.pageIndex;
    }
    this.warnings.push(w);
  }

  missing(c: CharInfo, kind: MissingKind): void {
    const n = this.missingCount.get(c.ch) ?? 0;
    this.missingCount.set(c.ch, n + 1);
    if (n >= MAX_WARNINGS_PER_CHAR) return;
    const msg =
      kind === "substitute"
        ? `Keine Glyphe für „${c.ch}“ im Profil – Ersatz durch Groß-/Kleinbuchstaben`
        : `Keine Glyphe für „${c.ch}“ im Profil – Platzhalter (im Export leer)`;
    this.warn("missing_glyph", msg, { start: c.start, end: c.end });
  }

  /** Fehlende Mathe-Glyphe, durch ein konstruiertes Zeichen ersetzt (Spec 04 §6). */
  constructedGlyph(ch: string, span: SourceSpan): void {
    const id = `constructed:${ch}`;
    const n = this.missingCount.get(id) ?? 0;
    this.missingCount.set(id, n + 1);
    if (n >= MAX_WARNINGS_PER_CHAR) return;
    this.warn(
      "missing_glyph",
      `Keine Glyphe für „${ch}“ im Profil – konstruiertes Zeichen (im Recorder nachtragen)`,
      span,
    );
  }

  /** Kein Platz mehr ab Quellposition `start`. */
  overflowFrom(start: number): void {
    if (this.stopped) return;
    this.stopped = true;
    const span = { start: Math.min(start, this.sourceLen), end: this.sourceLen };
    this.overflow.push(span);
    this.warn(
      "overflow",
      this.field
        ? "Text passt nicht ins Feld"
        : "Text passt nicht mehr auf die verfügbaren Seiten/Felder",
      span,
    );
  }

  push(page: number, s: OutStroke): void {
    while (this.pages.length <= page) this.pages.push([]);
    (this.pages[page] as OutStroke[]).push(s);
  }
}

// ---------------------------------------------------------------- Tokenisierung

/** `end` = Quell-Ende; folgt ein Token ohne Leerzeichen (start === end davor), wird es angehängt. */
export type Token =
  | { kind: "word"; glyphs: ShapedGlyph[]; start: number; end: number }
  | { kind: "math"; prep: PreparedMath; start: number; end: number }
  | { kind: "break"; start: number; end: number };

const WS = /\s/u;

/**
 * Lesbarer Text-Fallback einer nicht setzbaren Formel: Befehls-Backslashes und Steuerzeichen
 * entfallen (sonst Platzhalter-Warnungen für `\`), z. B. `\foo{x}` → `foo{x}`.
 */
function texFallbackText(tex: string): string {
  return tex.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").replace(/\\(?=[a-zA-Z])/g, "");
}

/** Zerlegt Inlines in Zeichen mit Quellpositionen; Leerraum trennt Wörter. */
function inlineChars(ctx: LayoutContext, inlines: Inline[]): (CharInfo | "space" | "break")[] {
  const out: (CharInfo | "space" | "break")[] = [];
  const src = ctx.source;
  for (const node of inlines) {
    if (node.type === "break") {
      out.push("break");
      continue;
    }
    let text: string;
    let marks = 0;
    let exact = true;
    if (node.type === "math") {
      // Text-Fallback einer Formel (Warnung kommt vom Aufrufer)
      text = texFallbackText(node.tex);
      exact = false;
    } else {
      text = node.text;
      for (const m of node.marks ?? [])
        marks |= m === "underline" ? MARK_UNDERLINE : m === "strike" ? MARK_STRIKE : 0;
    }
    let pos = node.span.start;
    for (const ch of text) {
      if (ch === "\n") {
        out.push("break");
        continue;
      }
      if (WS.test(ch)) {
        out.push("space");
        if (exact) {
          const idx = src.indexOf(ch, pos);
          if (idx >= 0 && idx < node.span.end) pos = idx + ch.length;
        }
        continue;
      }
      let start = node.span.start;
      let end = node.span.end;
      if (exact) {
        const idx = src.indexOf(ch, pos);
        if (idx >= 0 && idx + ch.length <= node.span.end) {
          start = idx;
          end = idx + ch.length;
          pos = end;
        }
      }
      out.push({ ch, start, end, marks });
    }
  }
  return out;
}

// ---------------------------------------------------------------- Block-Zustand

export class BlockState {
  readonly picker: VariantPicker;
  readonly shaper: Shaper;
  /** Zeilenzähler im Block (für fork(`line${n}`)) */
  n = 0;
  constructor(
    readonly ctx: LayoutContext,
    readonly cursor: Cursor,
    readonly rng: Rng,
  ) {
    this.picker = new VariantPicker(rng.fork("variants"));
    this.shaper = new Shaper(ctx.lookup, this.picker, {
      ligatures: ctx.p.connections,
      onMissing: (c, k) => ctx.missing(c, k),
    });
  }

  get mathEnv(): MathEnv {
    const ctx = this.ctx;
    return {
      lookup: ctx.lookup,
      shaper: this.shaper,
      missing: (ch, span, kind) => {
        if (kind === "constructed") ctx.constructedGlyph(ch, span);
        else ctx.missing({ ch, start: span.start, end: span.end, marks: 0 }, kind);
      },
    };
  }

  /** Bereitet eine Formel vor; bei Fehlern `null` (Warnung `unsupported_tex` ist dann gesetzt). */
  math(tex: string, display: boolean, span: SourceSpan, validate: boolean): PreparedMath | null {
    if (validate) {
      const issue = validateTex(tex)[0];
      if (issue) {
        this.ctx.warn("unsupported_tex", `${issue.message} – Formel wird als Text gesetzt`, span);
        return null;
      }
    }
    const res = prepareMath(this.mathEnv, tex, display, span);
    if ("error" in res) {
      this.ctx.warn("unsupported_tex", `${res.error} – Formel wird als Text gesetzt`, span);
      return null;
    }
    return res;
  }

  tokens(inlines: Inline[]): Token[] {
    const out: Token[] = [];
    let run: Inline[] = [];
    const flushRun = () => {
      if (run.length === 0) return;
      const chars = inlineChars(this.ctx, run);
      run = [];
      let word: CharInfo[] = [];
      const flush = () => {
        if (word.length === 0) return;
        out.push({
          kind: "word",
          glyphs: this.shaper.shapeWord(word),
          start: word[0]?.start ?? 0,
          end: word[word.length - 1]?.end ?? 0,
        });
        word = [];
      };
      for (const c of chars) {
        if (c === "space") flush();
        else if (c === "break") {
          flush();
          const s = out[out.length - 1]?.start ?? 0;
          out.push({ kind: "break", start: s, end: -1 });
        } else word.push(c);
      }
      flush();
    };
    for (const node of inlines) {
      if (node.type !== "math") {
        run.push(node);
        continue;
      }
      const prep = this.math(node.tex, false, node.span, node.notation !== "simple");
      if (!prep) {
        run.push(node);
        continue;
      }
      flushRun();
      out.push({ kind: "math", prep, start: node.span.start, end: node.span.end });
    }
    flushRun();
    return out;
  }

  shapeText(text: string, start: number, end: number): ShapedGlyph[] {
    const chars: CharInfo[] = [];
    for (const ch of text) if (!WS.test(ch)) chars.push({ ch, start, end, marks: 0 });
    return this.shaper.shapeWord(chars);
  }
}

// ---------------------------------------------------------------- Zeile

export interface LineState {
  row: Row;
  rng: Rng;
  /** Jitter-Faktor (neatness × fatigue) */
  J: number;
  /** Größenfaktor (fatigue) */
  sizeF: number;
  start: number;
  x: number;
  right: number;
  slope: number;
  midX: number;
  /** Wortzähler in der Zeile */
  k: number;
  /** gesetzte Glyphen für Unter-/Durchstreichung */
  extents: { x0: number; x1: number; marks: number }[];
  /** größte Unterlänge (Formeln) in mm unter der Grundlinie */
  maxDesc: number;
  /** Quell-Ende des zuletzt gesetzten Tokens (Anhängen ohne Wortabstand) */
  lastEnd: number;
}

export interface Placed {
  g: ShapedGlyph;
  x: number;
  s: number;
  a: number;
  b: number;
  c: number;
  d: number;
  dy: number;
  pf: number;
}

interface Measured {
  placed: Placed[];
  width: number;
  space: number;
}

export function openLine(st: BlockState, row: Row, sizeMul: number): LineState {
  const { p, jBase } = st.ctx;
  const span = row.areaBottom - row.areaTop;
  const frac = span > 0 ? Math.min(1, Math.max(0, (row.baselineY - row.areaTop) / span)) : 0;
  const J = jBase * (1 + p.fatigue * frac);
  const rng = st.rng.fork(`line${st.n++}`);
  const mj = rng.next() * p.marginJitterMm * J;
  const rj = rng.range(0, 4) * Math.min(1, J);
  const width = Math.max(1, row.right - row.left);
  const slope = (rng.range(-1, 1) * p.lineDriftMm * J * row.driftMul) / width;
  void sizeMul;
  return {
    row,
    rng,
    J,
    sizeF: 1 + 0.05 * p.fatigue * frac,
    start: row.left + mj,
    x: row.left + mj,
    right: row.right - rj,
    slope,
    midX: (row.left + row.right) / 2,
    k: 0,
    extents: [],
    maxDesc: 0,
    lastEnd: -2,
  };
}

/** Buchstabenabstand: `letterSpacingMm` bzw. 0,1 · x-Höhe, plus Zuschlag aus dem Dokument-Layout. */
function letterSpacing(p: EngineParams, xh: number): number {
  const ls = p.letterSpacingMm ?? 0.1 * xh;
  return p.letterSpacingExtraMm !== undefined ? ls + p.letterSpacingExtraMm : ls;
}

function measure(
  st: BlockState,
  line: LineState,
  glyphs: ShapedGlyph[],
  wordRng: Rng,
  sizeMul: number,
): Measured {
  const p = st.ctx.p;
  const xh = line.row.xHeight * sizeMul;
  const J = line.J;
  let meanWs = p.wordSpacingMm?.mean ?? 1.1 * xh;
  let sigmaWs = p.wordSpacingMm?.sigma ?? 0.2 * xh;
  if (p.wordSpacingScale !== undefined) {
    meanWs *= p.wordSpacingScale;
    sigmaWs *= p.wordSpacingScale;
  }
  let space = wordRng.normal(meanWs, sigmaWs * J);
  space = Math.min(2 * meanWs, Math.max(0.5 * meanWs, space));
  const ls = letterSpacing(p, xh);
  const base = xh * line.sizeF;
  const placed: Placed[] = [];
  let x = 0;
  let width = 0;
  for (let i = 0; i < glyphs.length; i++) {
    const g = glyphs[i] as ShapedGlyph;
    const r = wordRng.fork(`g${i}`);
    const s = base * (1 + p.scaleJitter * J * r.range(-1, 1));
    const rot = p.rotJitterDeg * J * r.range(-1, 1) * DEG;
    const k = Math.tan((p.slantDeg + p.shearJitterDeg * J * r.range(-1, 1)) * DEG);
    const dy = p.baselineJitterMm * J * r.range(-1, 1);
    const pf = 1 + p.pressureJitter * J * r.range(-1, 1);
    const lsj = 0.05 * xh * J * r.range(-1, 1);
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    placed.push({
      g,
      x,
      s,
      a: s * cos,
      b: s * (-k * cos - sin),
      c: s * sin,
      d: s * (cos - k * sin),
      dy,
      pf,
    });
    width = x + g.advance * s;
    x = width + ls + lsj;
  }
  return { placed, width, space };
}

// ---------------------------------------------------------------- Strich-Ausgabe

function isUpper(ch: string): boolean {
  return ch !== ch.toLowerCase() && ch === ch.toUpperCase();
}
const DIGIT_OR_PUNCT = /[\p{N}\p{P}\p{S}]/u;

function canConnect(p: EngineParams, l: ShapedGlyph, r: ShapedGlyph): boolean {
  if (!l.exit || !r.entry || l.exitStroke < 0 || r.entryStroke < 0) return false;
  if (!p.connectAfterUppercase && isUpper(l.last)) return false;
  if (DIGIT_OR_PUNCT.test(l.last) || DIGIT_OR_PUNCT.test(r.first)) return false;
  if (p.noConnectBefore.includes(r.first) || p.noConnectBefore.includes(r.first.toLowerCase()))
    return false;
  return true;
}

/** Richtung (Einheitsvektor) über die letzten bzw. ersten `CONNECT_TANGENT_MM` eines Strichs. */
function tangent(s: OutStroke, atEnd: boolean): [number, number] {
  const n = s.xs.length;
  const i0 = atEnd ? n - 1 : 0;
  const step = atEnd ? -1 : 1;
  const x0 = s.xs[i0] as number;
  const y0 = s.ys[i0] as number;
  let px = x0;
  let py = y0;
  let len = 0;
  for (let i = i0 + step; i >= 0 && i < n; i += step) {
    const x = s.xs[i] as number;
    const y = s.ys[i] as number;
    len += Math.hypot(x - px, y - py);
    px = x;
    py = y;
    if (len >= CONNECT_TANGENT_MM) break;
  }
  const dx = atEnd ? x0 - px : px - x0;
  const dy = atEnd ? y0 - py : py - y0;
  const l = Math.hypot(dx, dy);
  return l > 1e-9 ? [dx / l, dy / l] : [1, 0];
}

/** Kubische Bézier von L-Ende zu R-Anfang; hängt an L an (Abstand < 3 mm) oder liefert eigenen Strich. */
function connect(L: OutStroke, R: OutStroke): OutStroke | "merged" {
  const nl = L.xs.length - 1;
  const x0 = L.xs[nl] as number;
  const y0 = L.ys[nl] as number;
  const x3 = R.xs[0] as number;
  const y3 = R.ys[0] as number;
  const d = Math.hypot(x3 - x0, y3 - y0);
  const [ax, ay] = tangent(L, true);
  const [bx, by] = tangent(R, false);
  const x1 = x0 + (ax * d) / 3;
  const y1 = y0 + (ay * d) / 3;
  const x2 = x3 - (bx * d) / 3;
  const y2 = y3 - (by * d) / 3;
  const m = Math.max(3, Math.ceil(d / 0.25));
  const dur = d * MS_PER_MM;
  const pl = L.ps ? (L.ps[nl] as number) : null;
  const pr = R.ps ? (R.ps[0] as number) : null;
  const bez = (f: number, out: OutStroke, t0: number) => {
    const u = 1 - f;
    out.xs.push(u * u * u * x0 + 3 * u * u * f * x1 + 3 * u * f * f * x2 + f * f * f * x3);
    out.ys.push(u * u * u * y0 + 3 * u * u * f * y1 + 3 * u * f * f * y2 + f * f * f * y3);
    out.ts.push(t0 + dur * f);
    if (out.ps && pl !== null && pr !== null) out.ps.push(pl + (pr - pl) * f);
  };
  if (d < MERGE_DISTANCE_MM) {
    const tl = L.ts[nl] as number;
    if (!L.ps || !R.ps) L.ps = null;
    for (let k = 1; k < m; k++) bez(k / m, L, tl);
    const tOff = tl + dur - (R.ts[0] as number);
    for (let i = 0; i < R.xs.length; i++) {
      L.xs.push(R.xs[i] as number);
      L.ys.push(R.ys[i] as number);
      L.ts.push((R.ts[i] as number) + tOff);
      if (L.ps && R.ps) L.ps.push(R.ps[i] as number);
    }
    return "merged";
  }
  const s: OutStroke = { xs: [], ys: [], ts: [], ps: pl !== null && pr !== null ? [] : null };
  for (let k = 0; k <= m; k++) bez(k / m, s, 0);
  return s;
}

/** Setzt die Glyphen `placed` ab Wortanfang `wx` in die Zeile. */
export function renderWord(
  st: BlockState,
  line: LineState,
  placed: Placed[],
  wx: number,
  meta: { source?: LayoutTraceEvent["source"]; cells?: LayoutTraceEvent["cell"][] } = {},
): void {
  const ctx = st.ctx;
  const p = ctx.p;
  const amp = p.elasticAmpMm * line.J;
  const { noiseX, noiseY } = ctx;
  const page = line.row.page;
  let prev: { g: ShapedGlyph; out: OutStroke } | null = null;
  for (let pi = 0; pi < placed.length; pi++) {
    const pl = placed[pi] as Placed;
    const g = pl.g;
    const X0 = wx + pl.x;
    const Y0 = line.row.baselineY + line.slope * (X0 - line.midX) + pl.dy;
    line.extents.push({ x0: X0, x1: X0 + g.advance * pl.s, marks: g.marks });
    const outs: OutStroke[] = [];
    for (const part of g.parts) {
      for (const cs of part.strokes) {
        const n = cs.n;
        const xs = new Array<number>(n);
        const ys = new Array<number>(n);
        const ts = new Array<number>(n);
        const ps = cs.p ? new Array<number>(n) : null;
        const xy = cs.xy;
        for (let i = 0; i < n; i++) {
          const gx = part.dx + part.s * (xy[2 * i] as number);
          const gy = part.s * (xy[2 * i + 1] as number) + (part.dy ?? 0);
          let X = X0 + pl.a * gx + pl.b * gy;
          let Y = Y0 + pl.c * gx + pl.d * gy;
          if (amp > 0) {
            const nx = X * ELASTIC_FREQ;
            const ny = Y * ELASTIC_FREQ;
            X += amp * noiseX(nx, ny);
            Y += amp * noiseY(nx, ny);
          }
          xs[i] = X;
          ys[i] = Y;
          ts[i] = cs.t[i] as number;
          if (ps && cs.p) {
            const v = (cs.p[i] as number) * pl.pf;
            ps[i] = v < 0 ? 0 : v > 1 ? 1 : v;
          }
        }
        outs.push({ xs, ys, ts, ps });
      }
    }
    if (ctx.trace) {
      const ev: LayoutTraceEvent = {
        key: g.key,
        variantId: g.variantId,
        page,
        x: X0,
        baselineY: Y0,
        rowBaselineY: line.row.baselineY,
        source: meta.source ?? "text",
      };
      let ink: { x0: number; y0: number; x1: number; y1: number } | null = null;
      for (const o of outs)
        for (let i = 0; i < o.xs.length; i++) {
          const x = o.xs[i] as number;
          const y = o.ys[i] as number;
          if (!ink) ink = { x0: x, y0: y, x1: x, y1: y };
          else {
            ink.x0 = Math.min(ink.x0, x);
            ink.x1 = Math.max(ink.x1, x);
            ink.y0 = Math.min(ink.y0, y);
            ink.y1 = Math.max(ink.y1, y);
          }
        }
      if (ink) ev.ink = ink;
      const cell = meta.cells?.[pi];
      if (cell) ev.cell = cell;
      ctx.trace(ev);
    }
    // Verbindung (Spec 04 §5): Hauptstrich links → Hauptstrich rechts
    let mergedIdx = -1;
    if (p.connections && prev && canConnect(p, prev.g, g)) {
      const R = outs[g.entryStroke];
      if (R) {
        const res = connect(prev.out, R);
        if (res === "merged") {
          mergedIdx = g.entryStroke;
          outs[mergedIdx] = prev.out;
        } else ctx.push(page, res);
      }
    }
    for (let i = 0; i < outs.length; i++) if (i !== mergedIdx) ctx.push(page, outs[i] as OutStroke);
    const ex = g.exitStroke >= 0 ? outs[g.exitStroke] : undefined;
    prev = ex ? { g, out: ex } : null;
  }
}

/** Handgezogene Linie (Unterstreichung, Querstrich, Spiegelstrich) mit leichter Welle. */
export function handLine(
  ctx: LayoutContext,
  page: number,
  x0: number,
  x1: number,
  yAt: (x: number) => number,
  rng: Rng,
  J: number,
  overshoot = true,
): void {
  const jc = Math.min(1, J);
  const a0 = x0 - (overshoot ? rng.range(0.2, 0.8) * jc : 0);
  const a1 = x1 + (overshoot ? rng.range(0.2, 0.8) * jc : 0);
  const tilt0 = rng.range(-0.25, 0.25) * J;
  const tilt1 = rng.range(-0.25, 0.25) * J;
  const amp = rng.range(0.05, 0.15) * J;
  const wl = rng.range(25, 45);
  const phase = rng.range(0, 2 * Math.PI);
  const len = Math.max(0.1, a1 - a0);
  const n = Math.max(2, Math.ceil(len / 1) + 1);
  const e = ctx.p.elasticAmpMm * J;
  const s: OutStroke = { xs: [], ys: [], ts: [], ps: null };
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    let x = a0 + len * f;
    let y = yAt(x) + tilt0 + (tilt1 - tilt0) * f + amp * Math.sin((2 * Math.PI * x) / wl + phase);
    if (e > 0) {
      const nx = x * ELASTIC_FREQ;
      const ny = y * ELASTIC_FREQ;
      x += e * ctx.noiseX(nx, ny);
      y += e * ctx.noiseY(nx, ny);
    }
    s.xs.push(x);
    s.ys.push(y);
    s.ts.push(f * len * MS_PER_MM);
  }
  ctx.push(page, s);
}

// ---------------------------------------------------------------- Fließtext

export type Lead = { kind: "bullet" } | { kind: "word"; glyphs: ShapedGlyph[] };

export interface FlowOptions {
  /** Einzug aller Zeilen relativ zum Zeilenanfang (mm) */
  indent: number;
  /** Position des Labels/Spiegelstrichs relativ zum Zeilenanfang (mm) */
  leadIndent: number;
  lead: Lead | null;
  sizeMul: number;
  heading2: boolean;
  /** Quellposition des Flusses (für overflow ohne Wörter) */
  start: number;
  /** erstes Token jeder Zeile zentrieren (Display-Mathe) */
  center?: boolean;
  /** zusätzlicher Einzug nur der ersten Zeile (Erstzeilen-Einzug von Absätzen, mm) */
  firstIndent?: number;
}

/** Gezogener Strich mit leichtem Bogen (Bruch-, Wurzel-, Überstrich; Spec 04 §6). */
function bowLine(
  ctx: LayoutContext,
  page: number,
  x0: number,
  x1: number,
  yAt: (x: number) => number,
  sag: number,
  J: number,
): void {
  const len = Math.max(0.1, x1 - x0);
  const n = Math.max(2, Math.ceil(len / 0.5) + 1);
  const e = ctx.p.elasticAmpMm * J * JITTER_LINE;
  const s: OutStroke = { xs: [], ys: [], ts: [], ps: null };
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    let x = x0 + len * f;
    let y = yAt(x) - sag * 4 * f * (1 - f);
    if (e > 0) {
      const nx = x * ELASTIC_FREQ;
      const ny = y * ELASTIC_FREQ;
      x += e * ctx.noiseX(nx, ny);
      y += e * ctx.noiseY(nx, ny);
    }
    s.xs.push(x);
    s.ys.push(y);
    s.ts.push(f * len * MS_PER_MM);
  }
  ctx.push(page, s);
}

const JITTER_LINE = 0.6;

/** Setzt eine vorbereitete Formel ab `wx` in die Zeile. */
function renderMath(
  st: BlockState,
  line: LineState,
  prep: PreparedMath,
  wx: number,
  xh: number,
  rng: Rng,
): void {
  const p = st.ctx.p;
  const placed = placeMath(prep, xh, rng, line.J, p);
  renderWord(st, line, placed.glyphs, wx, { source: "math" });
  const base = (x: number) => line.row.baselineY + line.slope * (x - line.midX);
  for (const l of placed.lines)
    bowLine(st.ctx, line.row.page, wx + l.x0, wx + l.x1, (x) => base(x) + l.y, l.sag, line.J);
}

/**
 * Erlaubte Höhe über der Grundlinie: Platz bis zu den Unterlängen der Zeile davor plus 15 %
 * des Zeilenabstands (Unterlängen füllen ihr Band selten ganz aus).
 */
function headroom(row: Row): number {
  return row.roomAbove + 0.15 * row.pitch + 1e-6;
}

/**
 * Hohe Formel: Reicht der Platz über der Zeile nicht, rückt die Zeile um ganze Zeilen nach
 * unten (die übersprungenen Zeilen bleiben leer), wie man es von Hand auch macht.
 */
function makeRoom(st: BlockState, line: LineState, ascent: number): void {
  const first = line.row;
  let row = first;
  for (let guard = 0; guard < 20; guard++) {
    const avail =
      row.page === first.page && row !== first
        ? headroom(first) + (row.baselineY - first.baselineY)
        : headroom(row);
    if (ascent <= avail + 1e-6) break;
    const nxt = st.cursor.peek();
    if (!nxt) break;
    st.cursor.next();
    row = nxt;
  }
  if (row !== first) {
    line.row = row;
    line.midX = (row.left + row.right) / 2;
  }
}

function closeLine(st: BlockState, line: LineState, o: FlowOptions): void {
  const ctx = st.ctx;
  const xh = line.row.xHeight * o.sizeMul;
  const yAt = (off: number) => (x: number) =>
    line.row.baselineY + line.slope * (x - line.midX) + off;
  let r = 0;
  for (const [bit, off] of [
    [MARK_UNDERLINE, 0.35 * xh],
    [MARK_STRIKE, -0.5 * xh],
  ] as const) {
    let run: { x0: number; x1: number } | null = null;
    const flush = () => {
      if (run)
        handLine(ctx, line.row.page, run.x0, run.x1, yAt(off), line.rng.fork(`m${r++}`), line.J);
      run = null;
    };
    for (const e of line.extents) {
      if (e.marks & bit) {
        if (run) run.x1 = e.x1;
        else run = { x0: e.x0, x1: e.x1 };
      } else flush();
    }
    flush();
  }
  if (o.heading2 && line.extents.length > 0) {
    const first = line.extents[0] as { x0: number };
    const last = line.extents[line.extents.length - 1] as { x1: number };
    handLine(ctx, line.row.page, first.x0, last.x1, yAt(0.6 * xh), line.rng.fork("h2"), line.J);
  }
}

/** Setzt eine Token-Folge greedy in Zeilen (Spec 04 §3.4). */
export function flow(st: BlockState, tokens: Token[], o: FlowOptions): void {
  const ctx = st.ctx;
  const cursor = st.cursor;
  let line: LineState | null = null;
  let first = true;

  const open = (start: number): LineState | null => {
    const row = cursor.next();
    if (!row) {
      ctx.overflowFrom(start);
      return null;
    }
    const l = openLine(st, row, o.sizeMul);
    if (first) {
      first = false;
      if (o.lead) renderLead(st, l, o);
      l.x = l.start + o.indent;
      if (o.firstIndent !== undefined) l.x += o.firstIndent;
    } else l.x = l.start + o.indent;
    return l;
  };
  const close = () => {
    if (line) {
      closeLine(st, line, o);
      // tiefe Formel: Folgezeilen überspringen, die sonst hineinragen würden
      const r = line.row;
      const below = r.roomBelow + 0.15 * r.pitch;
      if (line.maxDesc > below + 1e-6 && r.pitch > 0)
        cursor.skip(Math.ceil((line.maxDesc - below) / r.pitch));
    }
    line = null;
  };

  if (tokens.length === 0 && o.lead) {
    line = open(o.start);
    close();
    return;
  }

  for (const tok of tokens) {
    if (ctx.stopped) return;
    if (tok.kind === "break") {
      if (line) close();
      else {
        line = open(tok.start);
        close();
      }
      continue;
    }
    if (tok.kind === "math") {
      let placedMath = false;
      while (!placedMath) {
        if (!line) {
          line = open(tok.start);
          if (!line) return;
        }
        const cur: LineState = line;
        const xh = cur.row.xHeight * o.sizeMul;
        const width = tok.prep.width * xh;
        const ascent = tok.prep.ascent * xh;
        const glued = cur.k > 0 && cur.lastEnd === tok.start;
        const wr = cur.rng.fork(`w${cur.k}`);
        const gap = cur.k === 0 ? 0 : glued ? 0.1 * xh : measure(st, cur, [], wr, o.sizeMul).space;
        if (cur.k > 0 && (cur.x + gap + width > cur.right || ascent > headroom(cur.row))) {
          close();
          continue;
        }
        if (cur.k === 0 && ascent > headroom(cur.row)) makeRoom(st, cur, ascent);
        if (cur.k === 0 && width > cur.right - cur.x)
          ctx.warn("word_too_long", "Formel ist breiter als die Zeile", {
            start: tok.start,
            end: tok.end,
          });
        let x = cur.x + gap;
        if (o.center && cur.k === 0) x += Math.max(0, (cur.right - cur.x - width) / 2);
        renderMath(st, cur, tok.prep, x, xh, wr.fork("math"));
        cur.x = x + width;
        cur.k++;
        cur.lastEnd = tok.end;
        cur.maxDesc = Math.max(cur.maxDesc, tok.prep.descent * xh);
        placedMath = true;
      }
      continue;
    }
    let glyphs = tok.glyphs;
    let warned = false;
    while (glyphs.length > 0) {
      if (!line) {
        line = open(glyphs[0]?.start ?? tok.start);
        if (!line) return;
      }
      const cur: LineState = line;
      const wr = cur.rng.fork(`w${cur.k}`);
      const m = measure(st, cur, glyphs, wr, o.sizeMul);
      const glued = cur.k > 0 && cur.lastEnd === tok.start;
      const gap = cur.k > 0 ? (glued ? 0.1 * cur.row.xHeight * o.sizeMul : m.space) : 0;
      if (cur.x + gap + m.width <= cur.right) {
        renderWord(st, cur, m.placed, cur.x + gap);
        cur.x += gap + m.width;
        cur.k++;
        cur.lastEnd = tok.end;
        break;
      }
      if (cur.k > 0) {
        close();
        continue;
      }
      // Wort breiter als die Zeile: hart umbrechen (Spec 04 §3.4)
      if (!warned) {
        warned = true;
        const g0 = glyphs[0] as ShapedGlyph;
        const gl = glyphs[glyphs.length - 1] as ShapedGlyph;
        ctx.warn("word_too_long", "Wort ist länger als die Zeile und wird umbrochen", {
          start: g0.start,
          end: gl.end,
        });
      }
      const avail = cur.right - cur.x;
      let fit = 1;
      while (fit < m.placed.length) {
        const pl = m.placed[fit] as Placed;
        if (pl.x + pl.g.advance * pl.s > avail) break;
        fit++;
      }
      renderWord(st, cur, m.placed.slice(0, fit), cur.x);
      cur.k++;
      close();
      glyphs = glyphs.slice(fit);
    }
  }
  close();
}

function renderLead(st: BlockState, line: LineState, o: FlowOptions): void {
  const lead = o.lead;
  if (!lead) return;
  const x = line.start + o.leadIndent;
  const xh = line.row.xHeight * o.sizeMul;
  if (lead.kind === "bullet") {
    const y = (xx: number) => line.row.baselineY + line.slope * (xx - line.midX) - 0.5 * xh;
    handLine(st.ctx, line.row.page, x, x + 0.9 * xh, y, line.rng.fork("bullet"), line.J, false);
    return;
  }
  const m = measure(st, line, lead.glyphs, line.rng.fork("lead"), o.sizeMul);
  renderWord(st, line, m.placed, x);
}

/** Nominelle Breite einer Glyphenfolge ohne Jitter (für Einzüge hinter Labels). */
function nominalWidth(ctx: LayoutContext, glyphs: ShapedGlyph[]): number {
  const xh = ctx.nominalXh;
  const ls = letterSpacing(ctx.p, xh);
  let w = 0;
  for (const g of glyphs) w += g.advance * xh + ls;
  return Math.max(0, w - ls);
}

// ---------------------------------------------------------------- Blöcke

/** Setzt einen Block (Spec 03 §3). `indent` = Einzug in mm (verschachtelte Aufgaben). */
export function layoutBlock(
  st: BlockState,
  block: Block,
  indent: number,
  lead: { lead: Lead; indent: number } | null,
): void {
  const ctx = st.ctx;
  if (ctx.stopped) return;
  const base = (o: Partial<FlowOptions>): FlowOptions => ({
    indent: lead ? lead.indent : indent,
    leadIndent: indent,
    lead: lead ? lead.lead : null,
    sizeMul: 1,
    heading2: false,
    start: block.span.start,
    ...o,
  });
  switch (block.type) {
    case "paragraph":
      // Erstzeilen-Einzug nur für Absätze auf oberster Ebene (nicht in Aufgaben/hinter Labels)
      flow(
        st,
        st.tokens(block.inlines),
        base(
          ctx.firstLineIndentMm > 0 && indent === 0 && !lead
            ? { firstIndent: ctx.firstLineIndentMm }
            : {},
        ),
      );
      return;
    case "heading":
      flow(
        st,
        st.tokens(block.inlines),
        base(block.level === 1 ? { sizeMul: 1.25 } : { heading2: true }),
      );
      return;
    case "math": {
      const prep = st.math(block.tex, true, block.span, true);
      if (prep) {
        const tok: Token = { kind: "math", prep, start: block.span.start, end: block.span.end };
        flow(st, [tok], base({ center: !lead }));
        return;
      }
      const inl: Inline[] = [{ type: "text", text: texFallbackText(block.tex), span: block.span }];
      flow(st, st.tokens(inl), base({}));
      return;
    }
    case "list": {
      if (lead) flow(st, [], base({}));
      for (const item of block.items) {
        if (ctx.stopped) return;
        let l: Lead;
        let ind: number;
        if (block.ordered) {
          const glyphs = st.shapeText(
            item.marker,
            item.span.start,
            item.span.start + item.marker.length,
          );
          l = { kind: "word", glyphs };
          ind = indent + Math.max(7, nominalWidth(ctx, glyphs) + 2);
        } else {
          l = { kind: "bullet" };
          ind = indent + 5;
        }
        flow(st, st.tokens(item.inlines), {
          indent: ind,
          leadIndent: indent,
          lead: l,
          sizeMul: 1,
          heading2: false,
          start: item.span.start,
        });
      }
      return;
    }
    case "task": {
      const glyphs = st.shapeText(
        block.label,
        block.span.start,
        block.span.start + block.label.length,
      );
      const ind = indent + nominalWidth(ctx, glyphs) + 2;
      const label: Lead = { kind: "word", glyphs };
      const [firstBlock, ...rest] = block.blocks;
      const inlineFirst =
        firstBlock &&
        (firstBlock.type === "paragraph" ||
          firstBlock.type === "heading" ||
          firstBlock.type === "math");
      if (inlineFirst) layoutBlock(st, firstBlock, indent, { lead: label, indent: ind });
      else {
        flow(st, [], { ...base({}), indent: ind, leadIndent: indent, lead: label });
        if (firstBlock) layoutBlock(st, firstBlock, ind, null);
      }
      for (const b of rest) {
        st.cursor.gap();
        layoutBlock(st, b, ind, null);
      }
      return;
    }
    case "rule": {
      const row = st.cursor.next();
      if (!row) {
        ctx.overflowFrom(block.span.start);
        return;
      }
      const line = openLine(st, row, 1);
      const y = (x: number) => row.baselineY + line.slope * (x - line.midX) - 0.4 * row.xHeight;
      handLine(
        ctx,
        row.page,
        row.left + indent,
        row.right,
        y,
        line.rng.fork("rule"),
        line.J,
        false,
      );
      return;
    }
    case "newpage":
      st.cursor.newPage();
      return;
    case "arithmetic":
      layoutArithmetic(st, block, indent, lead);
      return;
  }
}
