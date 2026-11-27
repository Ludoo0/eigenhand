/**
 * Vorverarbeitete Glyphenbibliothek (Spec 04 §3.1): Lookup-Maps und Punkte als Float64Array.
 * Wird einmal pro Bibliotheks-Objekt gebaut und per WeakMap gecacht (Performance, Spec 04 §9).
 * Einheit: x-Höhe = 1, Grundlinie y = 0, y nach unten.
 */
import type { Glyph, GlyphLibrary, GlyphVariant } from "@gng/ink-core";

/** Strich in Glyph-Einheiten: xy verschränkt (x0, y0, x1, y1 …), t in ms, p optional. */
export interface CStroke {
  n: number;
  xy: Float64Array;
  t: Float64Array;
  /** null, wenn mindestens einem Punkt der Druck fehlt */
  p: Float64Array | null;
}

export interface Anchor {
  x: number;
  y: number;
}

export interface CVariant {
  id: string;
  strokes: CStroke[];
  advance: number;
  bbox: { x: number; y: number; w: number; h: number };
  entry: Anchor | null;
  exit: Anchor | null;
  /** Index des Strichs, der in `entry` beginnt (−1 = keiner) */
  entryStroke: number;
  /** Index des Strichs, der in `exit` endet (−1 = keiner) */
  exitStroke: number;
  /** Trema-Punkte (nur für ä/ö/ü-Varianten, lazy) */
  dots?: CStroke[] | null;
}

export interface CGlyph {
  key: string;
  kind: Glyph["kind"];
  variants: CVariant[];
}

/** Ersatz-Auflösung eines Zeichens ohne eigene Glyphe (REQ-MKP-021). */
export type Resolution =
  | { type: "direct"; glyph: CGlyph }
  /** bekannte Abbildung auf eine Zeichenfolge (z. B. ẞ → SS) */
  | { type: "seq"; glyphs: CGlyph[] }
  /** Umlaut aus Grundbuchstabe + Trema; `dots` = Glyphe, deren Punkte übernommen werden */
  | { type: "umlaut"; base: CGlyph; dots: CGlyph | null }
  /** Groß-/Kleinbuchstabe, skaliert (mit Warnung) */
  | { type: "case"; glyph: CGlyph; scale: number }
  /** Hoch-/tiefgestellte Ziffer aus der normalen Ziffer (z. B. ² = kleine, angehobene 2) */
  | { type: "script"; glyph: CGlyph; scale: number; dy: number }
  /** Platzhalter (mit Warnung) */
  | { type: "none" };

export interface Lookup {
  chars: Map<string, CGlyph>;
  ligatures: Map<string, CGlyph>;
  math: Map<string, CGlyph>;
  /** Codepoint-Längen vorhandener Ligaturen (absteigend, max. 3) */
  ligatureLengths: number[];
  resolved: Map<string, Resolution>;
}

const EPS = 1e-3;

export function compileVariant(v: GlyphVariant): CVariant {
  const strokes: CStroke[] = [];
  for (const s of v.strokes) {
    const n = s.points.length;
    if (n === 0) continue;
    const xy = new Float64Array(n * 2);
    const t = new Float64Array(n);
    let p: Float64Array | null = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const pt = s.points[i];
      if (!pt) continue;
      xy[2 * i] = pt.x;
      xy[2 * i + 1] = pt.y;
      t[i] = pt.t;
      if (p !== null) {
        if (pt.p === undefined) p = null;
        else p[i] = pt.p;
      }
    }
    strokes.push({ n, xy, t, p });
  }
  const near = (s: CStroke, k: number, a: Anchor) =>
    Math.abs((s.xy[2 * k] ?? Number.NaN) - a.x) < EPS &&
    Math.abs((s.xy[2 * k + 1] ?? Number.NaN) - a.y) < EPS;
  let entryStroke = -1;
  let exitStroke = -1;
  if (v.entry) {
    const a = v.entry;
    entryStroke = strokes.findIndex((s) => near(s, 0, a));
  }
  if (v.exit) {
    const a = v.exit;
    for (let i = strokes.length - 1; i >= 0; i--) {
      const s = strokes[i] as CStroke;
      if (near(s, s.n - 1, a)) {
        exitStroke = i;
        break;
      }
    }
  }
  return {
    id: v.id,
    strokes,
    advance: v.advance,
    bbox: v.bbox,
    entry: v.entry,
    exit: v.exit,
    entryStroke,
    exitStroke,
  };
}

const cache = new WeakMap<GlyphLibrary, Lookup>();

export function getLookup(library: GlyphLibrary): Lookup {
  const hit = cache.get(library);
  if (hit) return hit;
  const lookup: Lookup = {
    chars: new Map(),
    ligatures: new Map(),
    math: new Map(),
    ligatureLengths: [],
    resolved: new Map(),
  };
  const lengths = new Set<number>();
  for (const g of library.glyphs) {
    if (g.variants.length === 0) continue;
    const cg: CGlyph = { key: g.key, kind: g.kind, variants: g.variants.map(compileVariant) };
    const map =
      g.kind === "ligature"
        ? lookup.ligatures
        : g.kind === "math_symbol"
          ? lookup.math
          : lookup.chars;
    // Bei doppelten Schlüsseln gewinnt der erste Eintrag (deterministisch)
    if (!map.has(g.key)) map.set(g.key, cg);
    if (g.kind === "ligature") {
      const len = Array.from(g.key).length;
      if (len >= 2 && len <= 3) lengths.add(len);
    }
  }
  lookup.ligatureLengths = [...lengths].sort((a, b) => b - a);
  cache.set(library, lookup);
  return lookup;
}

/** Bekannte Abbildungen (REQ-MKP-021 Stufe 1); Kandidaten in Reihenfolge. */
const MAPPINGS: Record<string, string[]> = {
  "…": ["..."],
  "–": ["-"],
  "—": ["–", "-"],
  "−": ["-", "–"],
  "‐": ["-"],
  "‑": ["-"],
  "„": ['"', "“"],
  "“": ['"', "„", "”"],
  "”": ['"', "“"],
  '"': ["“", "„", "”"],
  "«": ['"'],
  "»": ['"'],
  "'": ["’", "‘"],
  "’": ["'"],
  "‘": ["'", "’"],
  "‚": [","],
  ẞ: ["SS"],
  "×": ["x"],
  "·": ["."],
  "⋅": ["·", "."],
};

/** Hoch-/tiefgestellte Ziffern (², ³, ₁ …) → Grundziffer (REQ-RMP-020: ² ohne eigene Probe). */
const SCRIPT_DIGITS: Record<string, { base: string; up: boolean }> = Object.fromEntries([
  ...[..."⁰¹²³⁴⁵⁶⁷⁸⁹"].map((c, i) => [c, { base: String(i), up: true }] as const),
  ...[..."₀₁₂₃₄₅₆₇₈₉"].map((c, i) => [c, { base: String(i), up: false }] as const),
]);

const UMLAUT_BASE: Record<string, string> = {
  ä: "a",
  ö: "o",
  ü: "u",
  Ä: "A",
  Ö: "O",
  Ü: "U",
};

function directGlyph(lookup: Lookup, ch: string): CGlyph | undefined {
  return lookup.chars.get(ch) ?? lookup.math.get(ch);
}

/** Löst ein Zeichen auf (Ergebnis pro Bibliothek gecacht). */
export function resolveChar(lookup: Lookup, ch: string): Resolution {
  const hit = lookup.resolved.get(ch);
  if (hit) return hit;
  const res = computeResolution(lookup, ch);
  lookup.resolved.set(ch, res);
  return res;
}

function computeResolution(lookup: Lookup, ch: string): Resolution {
  const direct = directGlyph(lookup, ch);
  if (direct) return { type: "direct", glyph: direct };
  // (a) bekannte Abbildungen
  for (const cand of MAPPINGS[ch] ?? []) {
    const glyphs: CGlyph[] = [];
    for (const c of Array.from(cand)) {
      const g = directGlyph(lookup, c);
      if (!g) break;
      glyphs.push(g);
    }
    if (glyphs.length === Array.from(cand).length) return { type: "seq", glyphs };
  }
  const script = SCRIPT_DIGITS[ch];
  if (script) {
    const g = directGlyph(lookup, script.base);
    if (g) return { type: "script", glyph: g, scale: 0.65, dy: script.up ? -0.95 : 0.35 };
  }
  const baseCh = UMLAUT_BASE[ch];
  if (baseCh !== undefined) {
    const base = directGlyph(lookup, baseCh);
    if (base) {
      const lowerUmlaut = ch.toLowerCase();
      const dots = lowerUmlaut !== ch ? (directGlyph(lookup, lowerUmlaut) ?? null) : null;
      return { type: "umlaut", base, dots };
    }
  }
  // (b) Groß-/Kleinbuchstabe, skaliert
  const lower = ch.toLowerCase();
  const upper = ch.toUpperCase();
  if (lower !== ch && Array.from(lower).length === 1) {
    const g = directGlyph(lookup, lower);
    if (g) return { type: "case", glyph: g, scale: 1.4 };
  }
  if (upper !== ch && Array.from(upper).length === 1) {
    const g = directGlyph(lookup, upper);
    if (g) return { type: "case", glyph: g, scale: 0.7 };
  }
  return { type: "none" };
}

/** Trema-Punkte einer ä/ö/ü-Variante: Striche ganz oberhalb der x-Höhe (lazy gecacht). */
export function dotStrokes(v: CVariant): CStroke[] | null {
  if (v.dots !== undefined) return v.dots;
  const out: CStroke[] = [];
  for (const s of v.strokes) {
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < s.n; i++) {
      const y = s.xy[2 * i + 1] as number;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (maxY < -1.05 && maxY - minY < 0.5) out.push(s);
  }
  v.dots = out.length > 0 ? out : null;
  return v.dots;
}

/** Zwei kurze konstruierte Punkte (Glyph-Einheiten) über `topY`, zentriert um `cx`. */
export function constructedDots(cx: number, topY: number): CStroke[] {
  const y = topY - 0.35;
  const mk = (x: number): CStroke => ({
    n: 2,
    xy: new Float64Array([x, y - 0.04, x + 0.02, y + 0.05]),
    t: new Float64Array([0, 16]),
    p: null,
  });
  return [mk(cx - 0.2), mk(cx + 0.2)];
}

/** Verschiebt Striche um (dx, dy) (Kopie). */
export function shiftStrokes(strokes: CStroke[], dx: number, dy: number): CStroke[] {
  return strokes.map((s) => {
    const xy = new Float64Array(s.xy.length);
    for (let i = 0; i < s.n; i++) {
      xy[2 * i] = (s.xy[2 * i] as number) + dx;
      xy[2 * i + 1] = (s.xy[2 * i + 1] as number) + dy;
    }
    return { n: s.n, xy, t: s.t, p: s.p };
  });
}
