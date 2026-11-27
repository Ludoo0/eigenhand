/**
 * Mathe-Layout (Spec 04 §6, REQ-ENG-010, REQ-RMP-022): MathJax-Boxen → Profil-Glyphen.
 *
 * Ablauf:
 * 1. `prepareMath` (beim Tokenisieren, vor dem Zeilenumbruch): TeX setzen (MathJax, gecacht), jede
 *    Box durch eine Profil-Glyphe ersetzen (Bounding-Box-Fit, Regeln pro Symbolklasse), Bruch-,
 *    Wurzel- und Überstriche aus der tatsächlichen Tinte der Glyphen ableiten. Einheit: x-Höhe = 1,
 *    Grundlinie y = 0, y nach unten. Kein Zufall in diesem Schritt.
 * 2. `placeMath` (beim Setzen in die Zeile): Skalierung auf die x-Höhe der Zeile und gedämpfter
 *    Jitter (×0,6) aus dem Wort-Zufallsstrom.
 *
 * Skalierungsregeln (Spec 04 §6 „Handschriftisierung“):
 * - 1 em = 1/0,442 x-Höhen (x-Höhe der MathJax-TeX-Schrift), horizontale Positionen ×1,15.
 * - Hoch-/Tiefstellungen ×1,1 der MathJax-Größe.
 * - Ziffern/Variablen/Text (mn, mi, mtext): Grundlinie wie MathJax, Größe = x-Höhe × Schriftgrad,
 *   verkleinert (bis ×0,75), wenn die Profil-Glyphe nicht in die MathJax-Box passt.
 * - Operatoren (mo): vertikal auf die Mitte der MathJax-Box zentriert (Profil-Proben stehen oft
 *   anders zur Grundlinie). `, . ;` bleiben auf der Grundlinie.
 * - Große Operatoren (∑ ∫ ∏): gleichmäßig auf die Box-Höhe skaliert.
 * - Große Klammern und Wurzelhaken: auf die Box gestreckt (vertikal), Strichbreite bleibt.
 * - Bruchstrich: über die breitere Tinte von Zähler/Nenner plus 0,5–1 mm Überstand, leichter Bogen.
 *   Zähler und Nenner halten mindestens 0,2 x-Höhen Abstand zum Strich (sonst verschoben).
 */
import type { Rng } from "@gng/ink-core";
import type { SourceSpan } from "@gng/markup";
import { constructedMathVariant } from "../demo.ts";
import { convertTex } from "../math/support.ts";
import type { MathBox, MathGlyphItem, MathInk } from "../math/types.ts";
import { type CStroke, type CVariant, compileVariant, type Lookup, resolveChar } from "./glyphs.ts";
import type { MissingKind, ShapedGlyph, Shaper } from "./shape.ts";

const EM = 1 / 0.442;
const HF = 1.15;
const SCRIPT_GROW = 1.1;
const FRAC_GAP = 0.2;
const JITTER_DAMP = 0.6;
const DEG = Math.PI / 180;

/** MathJax-Zeichen → Profil-Schlüssel in Reihenfolge (mehrere Zeichen = Folge). */
const CANDIDATES: Record<string, string[]> = {
  "−": ["−", "-", "–"],
  "-": ["−", "-", "–"],
  "⋅": ["·", "⋅"],
  "∗": ["∗", "*", "·"],
  "*": ["·", "*"],
  "′": ["'", "’"],
  "″": ["''"],
  "⋯": ["···", "..."],
  "…": ["...", "…"],
  "∣": ["|"],
  "∶": [":"],
  ε: ["ε", "ϵ"],
  ϵ: ["ε", "ϵ"],
  φ: ["φ", "ϕ"],
  ϕ: ["φ", "ϕ"],
  "∑": ["∑", "Σ"],
  "∏": ["∏", "Π"],
  "≔": [":="],
  "∥": ["∥", "||"],
};

const STRETCHY = new Set(["(", ")", "[", "]", "{", "}", "|", "‖", "⟨", "⟩"]);
const LARGE_OPS = new Set(["∑", "∫", "∏", "∮", "⋃", "⋂"]);
const BASELINE_PUNCT = new Set([",", ".", ";"]);

/** Gesetzte Glyphe eines Mathe-Ausdrucks (vor Jitter, Einheit x-Höhe). */
interface MGlyph {
  g: ShapedGlyph;
  /** Ursprung der Glyphe */
  ox: number;
  oy: number;
  sx: number;
  sy: number;
}

interface MLine {
  x0: number;
  x1: number;
  y: number;
  /** Überstand je Seite in mm [min, max] */
  overshoot: [number, number];
  bow: number;
}

export interface PreparedMath {
  glyphs: MGlyph[];
  lines: MLine[];
  width: number;
  ascent: number;
  descent: number;
  /** linke Tintenkante (kann < 0 sein, z. B. Überstand) */
  minX: number;
}

/** Die von `layout()` benötigten Teile (vermeidet Import von engine.ts). */
export interface MathEnv {
  lookup: Lookup;
  shaper: Shaper;
  missing: (ch: string, span: SourceSpan, kind: MissingKind | "constructed") => void;
}

// ---------------------------------------------------------------- Glyphen

const inkCache = new WeakMap<CStroke[], MathInk | null>();

function strokesInk(strokes: CStroke[]): MathInk | null {
  if (inkCache.has(strokes)) return inkCache.get(strokes) ?? null;
  let b: MathInk | null = null;
  for (const s of strokes)
    for (let i = 0; i < s.n; i++) {
      const x = s.xy[2 * i] as number;
      const y = s.xy[2 * i + 1] as number;
      if (!b) b = { x0: x, y0: y, x1: x, y1: y };
      else {
        if (x < b.x0) b.x0 = x;
        if (x > b.x1) b.x1 = x;
        if (y < b.y0) b.y0 = y;
        if (y > b.y1) b.y1 = y;
      }
    }
  inkCache.set(strokes, b);
  return b;
}

/** Tinten-Box einer gesetzten Glyphe in Glyph-Einheiten. */
export function glyphInk(g: ShapedGlyph): MathInk | null {
  let b: MathInk | null = null;
  for (const part of g.parts) {
    const pb = strokesInk(part.strokes);
    if (!pb) continue;
    const dy = part.dy ?? 0;
    const q = {
      x0: part.dx + part.s * pb.x0,
      x1: part.dx + part.s * pb.x1,
      y0: part.s * pb.y0 + dy,
      y1: part.s * pb.y1 + dy,
    };
    b = b ? union(b, q) : q;
  }
  return b;
}

function union(a: MathInk, b: MathInk): MathInk {
  return {
    x0: Math.min(a.x0, b.x0),
    y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
  };
}

const constructedCompiled = new Map<string, CVariant | null>();

function constructed(ch: string): CVariant | null {
  let v = constructedCompiled.get(ch);
  if (v === undefined) {
    const raw = constructedMathVariant(ch);
    v = raw ? compileVariant(raw) : null;
    constructedCompiled.set(ch, v);
  }
  return v;
}

function isDirect(lookup: Lookup, ch: string): boolean {
  return resolveChar(lookup, ch).type === "direct";
}

/** Fasst eine Glyphenfolge (z. B. „···“) zu einer Glyphe zusammen. */
function combine(glyphs: ShapedGlyph[], span: SourceSpan): ShapedGlyph | null {
  if (glyphs.length === 0) return null;
  if (glyphs.length === 1) return glyphs[0] as ShapedGlyph;
  const parts: ShapedGlyph["parts"] = [];
  let x = 0;
  for (const g of glyphs) {
    for (const p of g.parts) parts.push({ ...p, dx: p.dx + x });
    x += g.advance + 0.1;
  }
  const first = glyphs[0] as ShapedGlyph;
  return { ...first, parts, advance: x - 0.1, start: span.start, end: span.end };
}

function plain(g: ShapedGlyph, span: SourceSpan): ShapedGlyph {
  return {
    ...g,
    entry: null,
    exit: null,
    entryStroke: -1,
    exitStroke: -1,
    marks: 0,
    start: span.start,
    end: span.end,
  };
}

/** Profil-Glyphe für ein Mathe-Zeichen: Kandidaten → konstruierter Ersatz → Text-Fallback. */
export function mathGlyph(env: MathEnv, ch: string, span: SourceSpan): ShapedGlyph | null {
  const chars = (s: string) =>
    Array.from(s).map((c) => ({ ch: c, start: span.start, end: span.end, marks: 0 }));
  for (const cand of CANDIDATES[ch] ?? [ch]) {
    if (Array.from(cand).every((c) => isDirect(env.lookup, c))) {
      const g = combine(env.shaper.shapeWord(chars(cand)), span);
      return g ? plain(g, span) : null;
    }
  }
  const cv = constructed(ch);
  if (cv) {
    env.missing(ch, span, "constructed");
    return {
      key: ch,
      variantId: cv.id,
      parts: [{ strokes: cv.strokes, dx: 0, s: 1 }],
      advance: cv.advance,
      entry: null,
      exit: null,
      entryStroke: -1,
      exitStroke: -1,
      start: span.start,
      end: span.end,
      marks: 0,
      first: ch,
      last: ch,
    };
  }
  const g = combine(env.shaper.shapeWord(chars(ch)), span);
  return g ? plain(g, span) : null;
}

// ---------------------------------------------------------------- Vorbereitung

function fitGlyph(it: MathGlyphItem, g: ShapedGlyph, pb: MathInk): MGlyph {
  const bx0 = it.ink.x0 * EM * HF;
  const bx1 = it.ink.x1 * EM * HF;
  const by0 = it.ink.y0 * EM;
  const by1 = it.ink.y1 * EM;
  const bw = bx1 - bx0;
  const bh = by1 - by0;
  const pw = pb.x1 - pb.x0;
  const ph = pb.y1 - pb.y0;
  const k0 = it.s < 0.99 ? Math.min(1, it.s * SCRIPT_GROW) : it.s;
  const cx = (bx0 + bx1) / 2 - 0;
  const cy = (by0 + by1) / 2;

  const stretchy = STRETCHY.has(it.ch) && (it.assembled || it.ink.y1 - it.ink.y0 > 1.3 * it.s);
  if ((stretchy || it.ch === "√") && ph > 0.05 && bh > 0.05) {
    const sy = bh / ph;
    const sx =
      it.ch === "√" && pw > 0.05
        ? Math.min(bw / pw, sy * 1.2)
        : k0 * Math.min(1.5, Math.max(1, (sy / k0) ** 0.3));
    const ox = it.ch === "√" ? bx0 - sx * pb.x0 : cx - (sx * (pb.x0 + pb.x1)) / 2;
    return { g, ox, oy: by0 - sy * pb.y0, sx, sy };
  }
  let k = k0;
  if (LARGE_OPS.has(it.ch) && ph > 0.05) {
    k = Math.min(3 * k0, Math.max(0.6 * k0, bh / ph));
  } else {
    let fit = k0;
    if (pw > 0.15 && bw > 0.05) fit = Math.min(fit, bw / pw);
    if (ph > 0.3 && bh > 0.3) fit = Math.min(fit, (bh * 1.12) / ph);
    k = Math.min(k0 * 1.0, Math.max(0.75 * k0, fit));
  }
  const ox = cx - (k * (pb.x0 + pb.x1)) / 2;
  const centered = it.cls === "mo" && !BASELINE_PUNCT.has(it.ch);
  const oy = centered || LARGE_OPS.has(it.ch) ? cy - (k * (pb.y0 + pb.y1)) / 2 : it.y * EM;
  return { g, ox, oy, sx: k, sy: k };
}

function mgInk(m: MGlyph, pb: MathInk): MathInk {
  return {
    x0: m.ox + m.sx * pb.x0,
    x1: m.ox + m.sx * pb.x1,
    y0: m.oy + m.sy * pb.y0,
    y1: m.oy + m.sy * pb.y1,
  };
}

function rangeInk(inks: (MathInk | null)[], r: [number, number]): MathInk | null {
  let b: MathInk | null = null;
  for (let i = r[0]; i < r[1]; i++) {
    const q = inks[i];
    if (q) b = b ? union(b, q) : { ...q };
  }
  return b;
}

/** Verschiebt alle Glyphen/Striche eines Item-Bereichs vertikal. */
function shiftRange(
  r: [number, number],
  dy: number,
  byItem: (MGlyph | MLine | null)[],
  inks: (MathInk | null)[],
): void {
  for (let i = r[0]; i < r[1]; i++) {
    const o = byItem[i];
    if (!o) continue;
    if ("g" in o) o.oy += dy;
    else o.y += dy;
    const q = inks[i];
    if (q) {
      q.y0 += dy;
      q.y1 += dy;
    }
  }
}

/** Ergebnis: vorbereitete Formel oder ein Fehlertext (→ Text-Fallback mit Warnung). */
export function prepareMath(
  env: MathEnv,
  tex: string,
  display: boolean,
  span: SourceSpan,
): PreparedMath | { error: string } {
  const box: MathBox | Error | null = convertTex(tex, display);
  if (box === null) return { error: "Mathe-Unterstützung ist nicht geladen" };
  if (box instanceof Error) return { error: box.message };

  const glyphs: MGlyph[] = [];
  const lines: MLine[] = [];
  const byItem: (MGlyph | MLine | null)[] = [];
  const inks: (MathInk | null)[] = [];
  for (const it of box.items) {
    if (it.kind === "glyph") {
      const g = mathGlyph(env, it.ch, span);
      const pb = g ? glyphInk(g) : null;
      if (!g || !pb) {
        byItem.push(null);
        inks.push(null);
        continue;
      }
      const m = fitGlyph(it, g, pb);
      glyphs.push(m);
      byItem.push(m);
      inks.push(mgInk(m, pb));
      continue;
    }
    const y = it.y * EM;
    let line: MLine;
    if (it.role === "frac") {
      const b = it.b ?? [it.a[1], it.a[1]];
      let num = rangeInk(inks, it.a);
      let den = rangeInk(inks, b);
      if (num && num.y1 > y - FRAC_GAP) {
        shiftRange(it.a, y - FRAC_GAP - num.y1, byItem, inks);
        num = rangeInk(inks, it.a);
      }
      if (den && den.y0 < y + FRAC_GAP) {
        shiftRange(b, y + FRAC_GAP - den.y0, byItem, inks);
        den = rangeInk(inks, b);
      }
      const both = num && den ? union(num, den) : (num ?? den);
      line = {
        x0: both ? both.x0 : it.x0 * EM * HF,
        x1: both ? both.x1 : it.x1 * EM * HF,
        y,
        overshoot: [0.5, 1],
        bow: 0.3,
      };
    } else if (it.role === "sqrt") {
      const rad = rangeInk(inks, it.a);
      const surd = it.surd >= 0 ? inks[it.surd] : null;
      const x0 = surd ? surd.x1 - 0.05 : it.x0 * EM * HF;
      const top = surd ? Math.min(y, surd.y0 + 0.05) : y;
      line = {
        x0,
        x1: Math.max(rad ? rad.x1 + 0.15 : x0 + 0.5, x0 + 0.5),
        y: top,
        overshoot: [0, 0.3],
        bow: 0.15,
      };
    } else {
      const base = rangeInk(inks, it.a);
      line = {
        x0: base ? base.x0 - 0.1 : it.x0 * EM * HF,
        x1: base ? base.x1 + 0.1 : it.x1 * EM * HF,
        y:
          base && it.role === "under"
            ? Math.max(y, base.y1 + 0.15)
            : base
              ? Math.min(y, base.y0 - 0.15)
              : y,
        overshoot: [0.1, 0.4],
        bow: 0.15,
      };
    }
    lines.push(line);
    byItem.push(line);
    inks.push({ x0: line.x0, x1: line.x1, y0: line.y - 0.05, y1: line.y + 0.05 });
  }

  let all: MathInk | null = null;
  for (const q of inks) if (q) all = all ? union(all, q) : { ...q };
  const width = Math.max(box.width * EM * HF, all ? all.x1 : 0);
  return {
    glyphs,
    lines,
    width,
    ascent: Math.max(box.ascent * EM, all ? -all.y0 : 0),
    descent: Math.max(box.descent * EM, all ? all.y1 : 0),
    minX: Math.min(0, all ? all.x0 : 0),
  };
}

// ---------------------------------------------------------------- Setzen

export interface PlacedGlyph {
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

export interface PlacedLine {
  /** relativ zum Formelanfang, mm, inkl. Überstand */
  x0: number;
  x1: number;
  /** relativ zur Grundlinie, mm */
  y: number;
  /** Bogenhöhe in der Mitte (mm, ±) */
  sag: number;
}

export interface JitterParams {
  scaleJitter: number;
  rotJitterDeg: number;
  shearJitterDeg: number;
  slantDeg: number;
  baselineJitterMm: number;
  pressureJitter: number;
}

/** Skaliert auf `xh` (mm) und würfelt den gedämpften Jitter (Strom: `rng.fork("g{i}")`, `l{i}`). */
export function placeMath(
  prep: PreparedMath,
  xh: number,
  rng: Rng,
  J: number,
  p: JitterParams,
): { glyphs: PlacedGlyph[]; lines: PlacedLine[] } {
  const j = J * JITTER_DAMP;
  const glyphs: PlacedGlyph[] = prep.glyphs.map((m, i) => {
    const r = rng.fork(`g${i}`);
    const f = 1 + p.scaleJitter * j * r.range(-1, 1);
    const rot = p.rotJitterDeg * j * r.range(-1, 1) * DEG;
    const k = Math.tan((p.slantDeg + p.shearJitterDeg * j * r.range(-1, 1)) * DEG);
    const dy = p.baselineJitterMm * j * r.range(-1, 1);
    const pf = 1 + p.pressureJitter * j * r.range(-1, 1);
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const sx = m.sx * xh * f;
    const sy = m.sy * xh * f;
    return {
      g: m.g,
      x: m.ox * xh,
      s: sx,
      a: sx * cos,
      b: sy * (-k * cos - sin),
      c: sx * sin,
      d: sy * (cos - k * sin),
      dy: m.oy * xh + dy,
      pf,
    };
  });
  const lines: PlacedLine[] = prep.lines.map((l, i) => {
    const r = rng.fork(`l${i}`);
    const jc = Math.min(1, J);
    const o0 = r.range(l.overshoot[0], l.overshoot[1]);
    const o1 = r.range(l.overshoot[0], l.overshoot[1]);
    return {
      x0: l.x0 * xh - o0,
      x1: l.x1 * xh + o1,
      y: l.y * xh + p.baselineJitterMm * j * r.range(-0.5, 0.5),
      sag: l.bow * jc * r.range(-1, 1),
    };
  });
  return { glyphs, lines };
}
