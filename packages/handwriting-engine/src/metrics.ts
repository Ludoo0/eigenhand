/**
 * Profil-Metriken aus den Kontrollsätzen (Spec 02 §4 Schritt 6, §5) und Abbildung auf EngineParams.
 * Reine Funktionen, deterministisch (Eingabe wird nach fieldKey sortiert).
 */
import type { ProfileMetrics, Stroke } from "@gng/ink-core";
import type { SampleInput } from "./sample-types.ts";
import { findTemplateField } from "./templates.ts";
import { DEFAULT_ENGINE_PARAMS, type EngineParams } from "./types.ts";

/**
 * Typ aus dem zod-Schema `ProfileMetrics` in `@gng/ink-core` (dort gespeichert als
 * `GlyphLibrary.metrics.profile`): Wortabstand, Drift über 180 mm, Tempo mm/s, Strichbreite.
 */
export type { ProfileMetrics };

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const LINE_MM = 180;
const DEFAULT_WIDTH_MM = 0.5;

function median(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  const n = s.length;
  const mid = n >> 1;
  return n % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

/**
 * Strichbreite in mm – ausdrücklich eine SCHÄTZUNG: Punkte tragen keine Breite, nur optional
 * den Druck p (0–1). Ohne Druck gilt der Kugelschreiber-Standard 0,5 mm; mit Druck
 * `0,5 · (0,6 + 0,8 · mittlererDruck)`, geklemmt auf [0,3; 0,8].
 */
export function estimateStrokeWidthMm(strokes: Stroke[]): number {
  let sum = 0;
  let n = 0;
  for (const s of strokes) {
    for (const p of s.points) {
      if (typeof p.p === "number") {
        sum += p.p;
        n++;
      }
    }
  }
  if (n === 0) return DEFAULT_WIDTH_MM;
  return r4(clamp(DEFAULT_WIDTH_MM * (0.6 + 0.8 * (sum / n)), 0.3, 0.8));
}

interface Interval {
  start: number;
  end: number;
  ys: number[];
}

/** x-Intervalle der Striche, überlappende/berührende zusammengefasst (mit y-Werten je Intervall). */
function mergedIntervals(strokes: Stroke[]): Interval[] {
  const raw: Interval[] = [];
  for (const s of strokes) {
    if (s.points.length === 0) continue;
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    for (const p of s.points) {
      lo = Math.min(lo, p.x);
      hi = Math.max(hi, p.x);
    }
    raw.push({ start: lo, end: hi, ys: s.points.map((p) => p.y) });
  }
  raw.sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Interval[] = [];
  for (const r of raw) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) {
      last.end = Math.max(last.end, r.end);
      for (const y of r.ys) last.ys.push(y);
    } else out.push({ ...r, ys: [...r.ys] });
  }
  return out;
}

interface Segmentation {
  /** Wort-Cluster (gültig) bzw. zusammengefasste Intervalle (ungültig) */
  clusters: Interval[];
  /** Wortlücken in mm, nur wenn gültig */
  wordGaps: number[] | null;
}

function segment(strokes: Stroke[], words: number): Segmentation {
  const iv = mergedIntervals(strokes);
  const fallback: Segmentation = { clusters: iv, wordGaps: null };
  if (words < 2 || iv.length < words) return fallback;
  const gaps = iv.slice(1).map((b, i) => ({ i, g: b.start - (iv[i] as Interval).end }));
  const ranked = [...gaps].sort((a, b) => b.g - a.g || a.i - b.i);
  const wordGaps = ranked.slice(0, words - 1);
  const rest = ranked.slice(words - 1);
  const minWord = Math.min(...wordGaps.map((w) => w.g));
  const maxRest = rest.length ? Math.max(...rest.map((w) => w.g)) : null;
  const ok = maxRest === null ? minWord >= 1 : minWord >= 1.5 * maxRest;
  if (!ok) return fallback;
  const cuts = new Set(wordGaps.map((w) => w.i));
  const clusters: Interval[] = [];
  let cur: Interval | null = null;
  iv.forEach((b, i) => {
    if (cur) {
      cur.end = b.end;
      for (const y of b.ys) cur.ys.push(y);
    } else cur = { start: b.start, end: b.end, ys: [...b.ys] };
    if (cuts.has(i) || i === iv.length - 1) {
      clusters.push(cur);
      cur = null;
    }
  });
  return { clusters, wordGaps: wordGaps.map((w) => w.g) };
}

function percentile(vals: number[], q: number): number {
  const s = [...vals].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))] as number;
}

/** |Steigung| der Grundlinie × 180 mm; null bei < 2 Clustern oder ohne x-Ausdehnung. */
function driftOf(clusters: Interval[]): number | null {
  if (clusters.length < 2) return null;
  const xs = clusters.map((c) => (c.start + c.end) / 2);
  const ys = clusters.map((c) => percentile(c.ys, 0.8));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let sxx = 0;
  let sxy = 0;
  xs.forEach((x, i) => {
    sxx += (x - mx) ** 2;
    sxy += (x - mx) * ((ys[i] as number) - my);
  });
  return sxx > 0 ? Math.abs(sxy / sxx) * LINE_MM : null;
}

/** Tintenlänge / Schreibzeit in mm/s; Striche ohne Dauer werden ignoriert. */
function speedOf(strokes: Stroke[]): number | null {
  let len = 0;
  let time = 0;
  for (const s of strokes) {
    const pts = s.points;
    if (pts.length < 2) continue;
    const dt = (pts[pts.length - 1]?.t ?? 0) - (pts[0]?.t ?? 0);
    if (!(dt > 0)) continue;
    time += dt;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (a && b) len += Math.hypot(b.x - a.x, b.y - a.y);
    }
  }
  return time > 0 ? (len / time) * 1000 : null;
}

export function computeProfileMetrics(sentences: SampleInput[]): ProfileMetrics {
  const used = sentences
    .map((s) => ({ s, field: findTemplateField(s.fieldKey) }))
    .filter((x) => x.field?.kind === "sentence")
    .sort((a, b) => cmp(a.s.fieldKey, b.s.fieldKey) || a.s.variant - b.s.variant);

  const allGaps: number[] = [];
  const drifts: number[] = [];
  const speeds: number[] = [];
  let sentencesUsed = 0;
  for (const { s, field } of used) {
    const words = (field?.text ?? "").split(/\s+/).filter(Boolean).length;
    const seg = segment(s.strokes, words);
    if (seg.wordGaps) {
      sentencesUsed++;
      allGaps.push(...seg.wordGaps);
    }
    const d = driftOf(seg.clusters);
    if (d !== null) drifts.push(d);
    const v = speedOf(s.strokes);
    if (v !== null) speeds.push(v);
  }

  let wordSpacingMm: ProfileMetrics["wordSpacingMm"] = null;
  if (allGaps.length > 0) {
    const mean = allGaps.reduce((a, b) => a + b, 0) / allGaps.length;
    const sigma = Math.sqrt(allGaps.reduce((a, b) => a + (b - mean) ** 2, 0) / allGaps.length);
    wordSpacingMm = { mean: r4(mean), sigma: r4(sigma) };
  }
  return {
    wordSpacingMm,
    lineDriftMm: drifts.length ? r4(clamp(median(drifts), 0, 2)) : null,
    speedMmPerS: speeds.length ? r4(median(speeds)) : null,
    meanStrokeWidthMm: estimateStrokeWidthMm(used.flatMap((x) => x.s.strokes)),
    sentencesUsed,
    sentencesTotal: used.length,
  };
}

/** Nur gemessene (nicht-null) Werte, geklemmt auf die Bereiche von `resolveParams`. */
export function profileMetricsToParams(m: ProfileMetrics): Partial<EngineParams> {
  const out: Partial<EngineParams> = {};
  if (m.wordSpacingMm) {
    const mean = clamp(m.wordSpacingMm.mean, 1.5, 6);
    out.wordSpacingMm = { mean: r4(mean), sigma: r4(clamp(m.wordSpacingMm.sigma, 0, mean / 2)) };
  }
  if (m.lineDriftMm !== null) out.lineDriftMm = clamp(m.lineDriftMm, 0, 2);
  out.pen = { color: DEFAULT_ENGINE_PARAMS.pen.color, widthMm: m.meanStrokeWidthMm };
  return out;
}
