/**
 * Synthetische Demo-Glyphenbibliothek für Entwicklung und Tests (kein Ersatz für echte Proben).
 * Einfache Druckschrift aus Skelett-Strichen, deterministisch über den Seed (ADR-0008).
 * Einheit: x-Höhe = 1, Grundlinie y = 0, y wächst nach unten.
 */
import {
  createRng,
  type Glyph,
  type GlyphLibrary,
  type GlyphVariant,
  hashString,
  type Point,
  type Stroke,
} from "@gng/ink-core";
import { getTemplateSet } from "./templates.ts";
import { ENGINE_VERSION } from "./version.ts";

export interface DemoLibraryOptions {
  /** Varianten pro Zeichen (Default 3). */
  variants?: number;
  /** Bigramme aus dem Set "verbindungen" als Ligaturen erzeugen (Default true). */
  ligatures?: boolean;
  /** Mathe- und Griechisch-Symbole (Sets „mathe“, „griechisch“) erzeugen (Default true). */
  math?: boolean;
}

type Pt = [number, number];
type Skel = Pt[][];

const STEP = 0.06;
const MS_PER_POINT = 8;

/** Kreis-/Ellipsenbogen; Winkel in Grad, 0 = rechts, 90 = unten (y nach unten). */
function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Pt[] {
  const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 10));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return out;
}

/** Verkettet Teilpfade zu einer Polylinie. */
const path = (...parts: Pt[][]): Pt[] => parts.flat();
const line = (...pts: Pt[]): Pt[] => pts;
/** Kurzer Strich als Punkt (i/j/Umlaute). */
const tick = (x: number, y: number): Pt[] => [
  [x, y - 0.04],
  [x, y + 0.04],
];
/** Kleiner Kreis als Satzzeichen-Punkt. */
const dot = (x: number, y: number): Pt[] => arc(x, y, 0.06, 0.06, 0, 360);
/** Komma-Haken nach unten. */
const tail = (x: number, y: number): Pt[] =>
  line([x + 0.05, y - 0.08], [x + 0.05, y + 0.02], [x - 0.04, y + 0.3]);

const H = 1.7;
const bowl = (): Pt[] => arc(0.4, -0.5, 0.4, 0.5, -40, -320);
const stemUp = (top: number): Pt[] => line([0.8, -1], [0.8, top]);

const BASE: Record<string, Skel> = {
  // Kleinbuchstaben
  a: [path(bowl(), line([0.8, -1], [0.8, 0]))],
  b: [path(line([0, -1.8], [0, 0], [0, -0.5]), arc(0.4, -0.5, 0.4, 0.5, 180, 540))],
  c: [arc(0.45, -0.5, 0.4, 0.5, -40, -320)],
  d: [path(bowl(), line([0.8, -1.8], [0.8, 0]))],
  e: [path(line([0.05, -0.5], [0.8, -0.5]), arc(0.4, -0.5, 0.4, 0.5, 0, -300))],
  f: [path(arc(0.65, -1.45, 0.35, 0.35, -45, -180), line([0.3, 0])), line([0, -1], [0.65, -1])],
  g: [path(bowl(), line([0.8, -1], [0.8, 0.2]), arc(0.4, 0.2, 0.4, 0.5, 0, 150))],
  h: [path(line([0, -1.8], [0, 0], [0, -0.6]), arc(0.4, -0.6, 0.4, 0.4, 180, 360), line([0.8, 0]))],
  i: [line([0.05, -1], [0.05, 0]), tick(0.05, -1.4)],
  j: [path(line([0.4, -1], [0.4, 0.4]), arc(0.1, 0.4, 0.3, 0.3, 0, 150)), tick(0.4, -1.4)],
  k: [line([0, -1.8], [0, 0], [0, -0.4], [0.7, -1], [0.15, -0.45], [0.75, 0])],
  l: [line([0.05, -1.8], [0.05, 0])],
  m: [
    path(
      line([0, -1], [0, 0], [0, -0.65]),
      arc(0.35, -0.65, 0.35, 0.35, 180, 360),
      line([0.7, 0], [0.7, -0.65]),
      arc(1.05, -0.65, 0.35, 0.35, 180, 360),
      line([1.4, 0]),
    ),
  ],
  n: [path(line([0, -1], [0, 0], [0, -0.6]), arc(0.4, -0.6, 0.4, 0.4, 180, 360), line([0.8, 0]))],
  o: [arc(0.4, -0.5, 0.4, 0.5, -90, 270)],
  p: [path(line([0, -1], [0, 0.7], [0, -0.5]), arc(0.4, -0.5, 0.4, 0.5, 180, 540))],
  q: [path(bowl(), line([0.8, -1], [0.8, 0.7]))],
  r: [path(line([0, -1], [0, 0], [0, -0.6]), arc(0.4, -0.6, 0.4, 0.4, 180, 300))],
  s: [path(arc(0.4, -0.75, 0.35, 0.25, -20, -270), arc(0.4, -0.25, 0.4, 0.25, -90, 160))],
  t: [
    path(line([0.3, -1.5], [0.3, -0.25]), arc(0.6, -0.25, 0.3, 0.25, 180, 100)),
    line([0, -1], [0.65, -1]),
  ],
  u: [path(line([0, -1], [0, -0.4]), arc(0.4, -0.4, 0.4, 0.4, 180, 0), stemUp(0), line([0.8, 0]))],
  v: [line([0, -1], [0.4, 0], [0.8, -1])],
  w: [line([0, -1], [0.25, 0], [0.5, -0.7], [0.75, 0], [1, -1])],
  x: [line([0, -1], [0.8, 0]), line([0.8, -1], [0, 0])],
  y: [line([0, -1], [0.4, 0]), line([0.8, -1], [0.4, 0], [0.1, 0.7])],
  z: [line([0, -1], [0.8, -1], [0, 0], [0.8, 0])],
  ß: [
    path(
      line([0.05, 0], [0.05, -1.4]),
      arc(0.4, -1.45, 0.35, 0.35, 180, 400),
      line([0.3, -0.85]),
      arc(0.4, -0.4, 0.4, 0.4, -105, 150),
    ),
  ],
  // Großbuchstaben
  A: [line([0, 0], [0.45, -H], [0.9, 0]), line([0.2, -0.6], [0.7, -0.6])],
  B: [
    path(
      line([0, 0], [0, -H]),
      arc(0, -1.275, 0.65, 0.425, -90, 90),
      arc(0, -0.425, 0.75, 0.425, -90, 90),
    ),
  ],
  C: [arc(0.55, -0.85, 0.5, 0.85, -50, -310)],
  D: [path(line([0, 0], [0, -H]), arc(0, -0.85, 0.85, 0.85, -90, 90))],
  E: [line([0.7, -H], [0, -H], [0, 0], [0.7, 0]), line([0, -0.85], [0.55, -0.85])],
  F: [line([0.7, -H], [0, -H], [0, 0]), line([0, -0.85], [0.55, -0.85])],
  G: [path(arc(0.55, -0.85, 0.5, 0.85, -50, -360), line([0.6, -0.85]))],
  H: [line([0, -H], [0, 0], [0, -0.85], [0.8, -0.85], [0.8, -H], [0.8, 0])],
  I: [line([0.05, -H], [0.05, 0])],
  J: [path(line([0.6, -H], [0.6, -0.4]), arc(0.3, -0.4, 0.3, 0.4, 0, 160))],
  K: [line([0, -H], [0, 0], [0, -0.6], [0.8, -H], [0.25, -0.85], [0.85, 0])],
  L: [line([0, -H], [0, 0], [0.7, 0])],
  M: [line([0, 0], [0, -H], [0.55, -0.4], [1.1, -H], [1.1, 0])],
  N: [line([0, 0], [0, -H], [0.85, 0], [0.85, -H])],
  O: [arc(0.5, -0.85, 0.5, 0.85, -90, 270)],
  P: [path(line([0, 0], [0, -H]), arc(0, -1.2, 0.7, 0.5, -90, 90))],
  Q: [arc(0.5, -0.85, 0.5, 0.85, -90, 270), line([0.6, -0.4], [1, 0.1])],
  R: [path(line([0, 0], [0, -H]), arc(0, -1.2, 0.7, 0.5, -90, 90), line([0.75, 0]))],
  S: [path(arc(0.45, -1.27, 0.4, 0.43, -20, -270), arc(0.45, -0.43, 0.45, 0.43, -90, 160))],
  T: [line([0, -H], [0.9, -H], [0.45, -H], [0.45, 0])],
  U: [path(line([0, -H], [0, -0.5]), arc(0.45, -0.5, 0.45, 0.5, 180, 0), line([0.9, -H]))],
  V: [line([0, -H], [0.45, 0], [0.9, -H])],
  W: [line([0, -H], [0.3, 0], [0.65, -1.2], [1, 0], [1.3, -H])],
  X: [line([0, -H], [0.9, 0]), line([0.9, -H], [0, 0])],
  Y: [line([0, -H], [0.45, -0.85], [0.9, -H], [0.45, -0.85], [0.45, 0])],
  Z: [line([0, -H], [0.85, -H], [0, 0], [0.85, 0])],
  // Ziffern
  "0": [arc(0.4, -0.85, 0.4, 0.85, -90, 270)],
  "1": [line([0, -1.3], [0.3, -H], [0.3, 0])],
  "2": [path(arc(0.4, -1.25, 0.4, 0.45, 180, 400), line([0, 0], [0.8, 0]))],
  "3": [path(arc(0.4, -1.28, 0.38, 0.42, -150, 90), arc(0.4, -0.43, 0.42, 0.43, -90, 150))],
  "4": [line([0.6, 0], [0.6, -H], [0, -0.5], [0.85, -0.5])],
  "5": [path(line([0.7, -H], [0.1, -H], [0.05, -0.9]), arc(0.4, -0.5, 0.4, 0.5, -140, 140))],
  "6": [
    path(
      arc(0.75, -0.9, 0.7, 0.8, 270, 180),
      line([0.05, -0.5]),
      arc(0.4, -0.5, 0.4, 0.5, 180, -180),
    ),
  ],
  "7": [line([0, -H], [0.8, -H], [0.3, 0])],
  "8": [path(arc(0.4, -1.27, 0.35, 0.43, 90, -270), arc(0.4, -0.42, 0.42, 0.42, -90, 270))],
  "9": [
    path(arc(0.4, -1.2, 0.4, 0.5, 0, -360), line([0.8, -0.9]), arc(0.4, -0.9, 0.4, 0.9, 0, 120)),
  ],
  // Satzzeichen
  ".": [dot(0.06, -0.06)],
  ",": [tail(0.05, -0.02)],
  ";": [tail(0.05, -0.02), dot(0.06, -0.75)],
  ":": [dot(0.06, -0.06), dot(0.06, -0.75)],
  "!": [line([0.05, -H], [0.05, -0.5]), dot(0.05, -0.06)],
  "?": [path(arc(0.4, -1.3, 0.4, 0.4, 180, 400), line([0.4, -0.6])), dot(0.4, -0.06)],
  "-": [line([0, -0.5], [0.5, -0.5])],
  "–": [line([0, -0.5], [0.9, -0.5])],
  "(": [arc(0.6, -0.55, 0.55, 1.1, 240, 120)],
  ")": [arc(0, -0.55, 0.55, 1.1, -60, 60)],
  '"': [line([0.05, -H], [0.03, -1.2]), line([0.3, -H], [0.28, -1.2])],
  "„": [tail(0.05, 0), tail(0.3, 0)],
  "“": [line([0.1, -H], [0.1, -1.6], [0.15, -1.35]), line([0.35, -H], [0.35, -1.6], [0.4, -1.35])],
  "'": [line([0.05, -H], [0.03, -1.2])],
  "/": [line([0, 0.1], [0.5, -H])],
};

/** Umlaute: Grundbuchstabe plus zwei Punkt-Striche. */
function withDots(base: Skel, y: number): Skel {
  const xs = base.flat().map((p) => p[0]);
  const x0 = Math.min(...xs);
  const w = Math.max(...xs) - x0;
  return [...base, tick(x0 + w * 0.3, y), tick(x0 + w * 0.7, y)];
}
BASE["ä"] = withDots(BASE.a as Skel, -1.45);
BASE["ö"] = withDots(BASE.o as Skel, -1.45);
BASE["ü"] = withDots(BASE.u as Skel, -1.45);
BASE["Ä"] = withDots(BASE.A as Skel, -2.05);
BASE["Ö"] = withDots(BASE.O as Skel, -2.05);
BASE["Ü"] = withDots(BASE.U as Skel, -2.05);

/** Wellenlinie (für ≈). */
function wave(x0: number, x1: number, y: number, amp: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= 12; i++) {
    const f = i / 12;
    out.push([x0 + (x1 - x0) * f, y - amp * Math.sin(f * 2 * Math.PI)]);
  }
  return out;
}

/** Liegende Acht (∞) als ein Strich. */
function lemniscate(): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * 2 * Math.PI;
    const d = 1 + Math.sin(a) ** 2;
    out.push([0.6 + (0.6 * Math.cos(a)) / d, -0.5 + (0.6 * Math.sin(a) * Math.cos(a)) / d]);
  }
  return out;
}

/** Mathe-Symbole (Set „mathe“) und Griechisch (Set „griechisch“), Glyph-Typ `math_symbol`. */
const MATH_SKEL: Record<string, Skel> = {
  "+": [line([0, -0.5], [0.8, -0.5]), line([0.4, -0.9], [0.4, -0.1])],
  "−": [line([0, -0.5], [0.8, -0.5])],
  "·": [dot(0.06, -0.5)],
  "×": [line([0.1, -0.85], [0.7, -0.15]), line([0.7, -0.85], [0.1, -0.15])],
  "÷": [line([0, -0.5], [0.8, -0.5]), dot(0.4, -0.9), dot(0.4, -0.1)],
  "=": [line([0, -0.7], [0.8, -0.7]), line([0, -0.3], [0.8, -0.3])],
  "≠": [line([0, -0.7], [0.8, -0.7]), line([0, -0.3], [0.8, -0.3]), line([0.55, -1], [0.25, 0])],
  "<": [line([0.8, -0.9], [0, -0.5], [0.8, -0.1])],
  ">": [line([0, -0.9], [0.8, -0.5], [0, -0.1])],
  "≤": [line([0.8, -1.1], [0, -0.75], [0.8, -0.4]), line([0, -0.15], [0.8, -0.15])],
  "≥": [line([0, -1.1], [0.8, -0.75], [0, -0.4]), line([0, -0.15], [0.8, -0.15])],
  "≈": [wave(0, 0.8, -0.7, 0.1), wave(0, 0.8, -0.3, 0.1)],
  "%": [
    arc(0.15, -1.45, 0.15, 0.22, 0, 360),
    line([0, 0], [0.9, -H]),
    arc(0.75, -0.25, 0.15, 0.22, 0, 360),
  ],
  "€": [
    arc(0.6, -0.85, 0.5, 0.85, -50, -310),
    line([0, -1], [0.6, -1]),
    line([0, -0.7], [0.55, -0.7]),
  ],
  "°": [arc(0.2, -1.5, 0.18, 0.18, 0, 360)],
  "[": [line([0.4, -1.65], [0.05, -1.65], [0.05, 0.55], [0.4, 0.55])],
  "]": [line([0, -1.65], [0.35, -1.65], [0.35, 0.55], [0, 0.55])],
  "{": [
    line(
      [0.45, -1.65],
      [0.25, -1.55],
      [0.25, -0.75],
      [0, -0.55],
      [0.25, -0.35],
      [0.25, 0.45],
      [0.45, 0.55],
    ),
  ],
  "}": [
    line(
      [0, -1.65],
      [0.2, -1.55],
      [0.2, -0.75],
      [0.45, -0.55],
      [0.2, -0.35],
      [0.2, 0.45],
      [0, 0.55],
    ),
  ],
  "√": [line([0, -0.6], [0.2, -0.75], [0.45, 0], [0.9, -1.9])],
  π: [line([0, -1], [1, -1]), line([0.3, -1], [0.25, 0]), line([0.7, -1], [0.75, 0])],
  "∞": [lemniscate()],
  "∠": [line([0.9, -1.4], [0, 0], [1, 0])],
  "⊥": [line([0.5, -H], [0.5, 0]), line([0, 0], [1, 0])],
  "∥": [line([0.1, -H], [0.1, 0.2]), line([0.45, -H], [0.45, 0.2])],
  "→": [line([0, -0.5], [1.1, -0.5]), line([0.85, -0.75], [1.1, -0.5], [0.85, -0.25])],
  "⇒": [
    line([0, -0.65], [0.95, -0.65]),
    line([0, -0.35], [0.95, -0.35]),
    line([0.8, -0.9], [1.15, -0.5], [0.8, -0.1]),
  ],
  "─": [line([0, -0.5], [1.5, -0.5])],
  α: [path(arc(0.4, -0.5, 0.38, 0.48, 20, 340), line([0.75, -1.05]))],
  β: [
    path(
      line([0, 0.7], [0, -1.3]),
      arc(0.3, -1.3, 0.3, 0.4, 180, 450),
      arc(0.3, -0.45, 0.4, 0.45, -90, 90),
      line([0, -0.1]),
    ),
  ],
  γ: [line([0, -1], [0.2, -0.8], [0.5, 0.1], [0.4, 0.7], [0.3, 0.1], [0.9, -1])],
  δ: [
    path(
      line([0.7, -1.7], [0.2, -1.6], [0.3, -1.2], [0.7, -0.9]),
      arc(0.4, -0.45, 0.4, 0.45, -50, 310),
    ),
  ],
  λ: [line([0.1, -1.7], [0.9, 0]), line([0.45, -0.9], [0, 0])],
  μ: [
    line([0, 0.7], [0, -1]),
    path(line([0, -0.4]), arc(0.4, -0.4, 0.4, 0.4, 180, 0), line([0.8, -1], [0.8, 0])),
  ],
  σ: [path(line([1, -1], [0.4, -1]), arc(0.4, -0.5, 0.4, 0.5, -90, 270))],
  φ: [arc(0.45, -0.5, 0.45, 0.5, 0, 360), line([0.45, -1.5], [0.45, 0.7])],
  Δ: [line([0, 0], [0.5, -H], [1, 0], [0, 0])],
  Σ: [line([0.9, -H], [0, -H], [0.5, -0.85], [0, 0], [0.9, 0])],
  Ω: [
    path(
      line([0, 0], [0.3, 0], [0.2, -0.3]),
      arc(0.5, -0.95, 0.45, 0.75, 127, 413),
      line([0.7, 0], [1, 0]),
    ),
  ],
  "∫": [line([0.6, -2], [0.45, -2.05], [0.35, -1.8], [0.3, 0.3], [0.2, 0.55], [0.05, 0.5])],
  "∑": [line([1, -2], [0, -2], [0.6, -0.85], [0, 0.3], [1, 0.3])],
  // nur als konstruierter Ersatz im Mathe-Layout (kein Vorlagen-Feld)
  "|": [line([0.05, -H], [0.05, 0.4])],
  "±": [line([0, -0.7], [0.8, -0.7]), line([0.4, -1.1], [0.4, -0.3]), line([0, 0], [0.8, 0])],
  "∓": [line([0, -1.1], [0.8, -1.1]), line([0.4, -0.8], [0.4, 0]), line([0, -0.4], [0.8, -0.4])],
  "∗": [
    line([0.4, -0.85], [0.4, -0.15]),
    line([0.1, -0.7], [0.7, -0.3]),
    line([0.7, -0.7], [0.1, -0.3]),
  ],
};

const constructedCache = new Map<string, GlyphVariant | null>();

/**
 * Konstruierte Ersatz-Glyphe für Mathe-Zeichen ohne Profil-Glyphe (Spec 04 §6, REQ-MKP-021):
 * ein schlichtes Skelett, das die Engine wie eine Probe mit Wackeln setzt. `null` = keins.
 */
export function constructedMathVariant(ch: string): GlyphVariant | null {
  const hit = constructedCache.get(ch);
  if (hit !== undefined) return hit;
  const skel = MATH_SKEL[ch] ?? (ch === "(" || ch === ")" || ch === "/" ? BASE[ch] : undefined);
  const v = skel ? finish(`constructed:${ch}`, skel.map(resample)) : null;
  constructedCache.set(ch, v);
  return v;
}

/** Gleichmäßig auf ~STEP Punktabstand umsampeln. */
function resample(pts: Pt[]): Pt[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as Pt;
    const b = pts[i] as Pt;
    cum.push((cum[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1] as number;
  if (total === 0) return [pts[0] as Pt];
  const n = Math.max(1, Math.round(total / STEP));
  const out: Pt[] = [];
  let seg = 1;
  for (let i = 0; i <= n; i++) {
    const d = (total * i) / n;
    while (seg < cum.length - 1 && (cum[seg] as number) < d) seg++;
    const a = pts[seg - 1] as Pt;
    const b = pts[seg] as Pt;
    const c0 = cum[seg - 1] as number;
    const len = (cum[seg] as number) - c0;
    const f = len === 0 ? 0 : (d - c0) / len;
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

function uuid(seed: number, name: string): string {
  let hex = "";
  for (let i = 0; i < 4; i++) {
    hex += hashString(`${seed}|${name}|${i}`).toString(16).padStart(8, "0");
  }
  const variant = "89ab"[Number.parseInt(hex.charAt(16), 16) & 3] as string;
  const h = `${hex.slice(0, 12)}4${hex.slice(13, 16)}${variant}${hex.slice(17)}`;
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

const timed = (pts: Pt[]): Point[] => pts.map(([x, y], i) => ({ x, y, t: i * MS_PER_POINT }));

function finish(id: string, strokesPts: Pt[][]): GlyphVariant {
  const all = strokesPts.flat();
  const minX = Math.min(...all.map((p) => p[0]));
  const minY = Math.min(...all.map((p) => p[1]));
  const maxX = Math.max(...all.map((p) => p[0]));
  const maxY = Math.max(...all.map((p) => p[1]));
  const strokes: Stroke[] = strokesPts.map((s) => ({
    points: timed(s.map(([x, y]) => [x - minX, y] as Pt)),
  }));
  const main = (strokes[0] as Stroke).points;
  const first = main[0] as Point;
  const last = main[main.length - 1] as Point;
  const w = maxX - minX;
  return {
    id,
    strokes,
    advance: Math.max(w + 0.25, 0.35),
    entry: { x: first.x, y: first.y },
    exit: { x: last.x, y: last.y },
    bbox: { x: 0, y: minY, w, h: maxY - minY },
  };
}

/** Wandelt eine fertige Variante in Roh-Punkte zurück (für Ligaturen). */
const rawStrokes = (v: GlyphVariant): Pt[][] =>
  v.strokes.map((s) => s.points.map((p) => [p.x, p.y] as Pt));

function ligature(id: string, parts: GlyphVariant[]): GlyphVariant {
  let main: Pt[] = [];
  const rest: Pt[][] = [];
  let offset = 0;
  for (const part of parts) {
    const [first, ...others] = rawStrokes(part).map((s) =>
      s.map(([x, y]) => [x + offset, y] as Pt),
    ) as [Pt[], ...Pt[][]];
    if (main.length > 0) {
      const a = main[main.length - 1] as Pt;
      const b = first[0] as Pt;
      const n = Math.max(0, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP) - 1);
      for (let i = 1; i <= n; i++) {
        const f = i / (n + 1);
        main.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      }
    }
    main = main.concat(first);
    rest.push(...others);
    offset += part.advance;
  }
  return finish(id, [main, ...rest]);
}

export function createDemoLibrary(seed: number, options: DemoLibraryOptions = {}): GlyphLibrary {
  const variants = Math.max(1, Math.floor(options.variants ?? 3));
  const withLigatures = options.ligatures ?? true;
  const root = createRng(seed);

  const chars = getTemplateSet("basis")
    .fields.filter((f) => f.glyphKind === "char")
    .map((f) => f.text);

  const byKey = new Map<string, GlyphVariant[]>();
  const glyphs: Glyph[] = [];

  const makeVariants = (ch: string, skel: Skel, idPrefix: string): GlyphVariant[] => {
    const sampled = skel.map(resample);
    const list: GlyphVariant[] = [];
    for (let v = 0; v < variants; v++) {
      const rng = root.fork(`${idPrefix === "v" ? "" : `${idPrefix}:`}${ch}#${v}`);
      const sx = 1 + rng.range(-0.04, 0.04);
      const sy = 1 + rng.range(-0.04, 0.04);
      const slant = Math.tan((rng.range(-3, 3) * Math.PI) / 180);
      const pts = sampled.map((s) =>
        s.map(([x, y]) => {
          const yy = y * sy;
          return [x * sx - yy * slant + rng.range(-0.02, 0.02), yy + rng.range(-0.02, 0.02)] as Pt;
        }),
      );
      list.push(finish(uuid(seed, `${idPrefix}:${ch}:${v}`), pts));
    }
    return list;
  };

  for (const ch of chars) {
    const skel = BASE[ch];
    if (!skel) continue;
    const list = makeVariants(ch, skel, "v");
    byKey.set(ch, list);
    glyphs.push({ key: ch, kind: "char", variants: list });
  }

  if (options.math ?? true) {
    for (const set of ["mathe", "griechisch"] as const) {
      for (const f of getTemplateSet(set).fields) {
        if (f.glyphKind !== "math_symbol") continue;
        const skel = MATH_SKEL[f.text];
        if (!skel) continue;
        glyphs.push({
          key: f.text,
          kind: "math_symbol",
          variants: makeVariants(f.text, skel, "m"),
        });
      }
    }
  }

  if (withLigatures) {
    for (const f of getTemplateSet("verbindungen").fields) {
      const parts = [...f.text].map((c) => byKey.get(c));
      if (parts.some((p) => !p)) continue;
      const list: GlyphVariant[] = [];
      for (let v = 0; v < variants; v++) {
        list.push(
          ligature(
            uuid(seed, `l:${f.text}:${v}`),
            (parts as GlyphVariant[][]).map((p) => p[v % p.length] as GlyphVariant),
          ),
        );
      }
      glyphs.push({ key: f.text, kind: "ligature", variants: list });
    }
  }

  let h = 0;
  for (const g of glyphs) {
    for (const v of g.variants) {
      const s = v.strokes
        .map((st) => st.points.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).join(";"))
        .join("|");
      h = hashString(`${h}:${g.key}:${hashString(s)}`);
    }
  }

  return {
    id: uuid(seed, "library"),
    profileId: uuid(seed, "profile"),
    version: 1,
    engineVersion: ENGINE_VERSION,
    contentHash: `demo-${seed}-${h.toString(16).padStart(8, "0")}`,
    metrics: {
      xHeightMm: 3,
      ascenderRatio: 1.8,
      descenderRatio: 0.7,
      meanSlantDeg: 0,
      meanStrokeWidthMm: 0.5,
    },
    glyphs,
  };
}
