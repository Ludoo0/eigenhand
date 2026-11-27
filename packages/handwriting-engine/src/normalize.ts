/**
 * Normalisierung einer Probe zur Glyph-Variante (Spec 02 §4–§5).
 * Eingabe in mm (Feldkoordinaten, y nach unten), Ausgabe in Einheiten der x-Höhe,
 * Grundlinie y = 0 (Oberlängen negativ). Rein, deterministisch, isomorph.
 */
import { type GlyphVariant, hashString, type Point, type Stroke } from "@gng/ink-core";
import type {
  NormalizedSample,
  NormalizeOptions,
  QualityIssue,
  SampleInput,
  SampleStats,
} from "./sample-types.ts";
import { findTemplateField } from "./templates.ts";

const MIN_STROKE_LENGTH_MM = 0.3;
const RESAMPLE_STEP_MM = 0.25;
const SMOOTH_SIGMA_MM = 0.3;
const MAX_POINTS = 5000;
const DEFAULT_TRAILING = 0.15;
const MIN_ADVANCE = 0.2;
const MIN_INK_MM = 3;
/**
 * Abweichung von REQ-SMP-012: Satzzeichen sind kurz (ein Punkt), daher gilt dort statt 3 mm
 * nur eine Mindest-Tintenlänge von 0,5 mm.
 */
const MIN_INK_PUNCTUATION_MM = 0.5;
const PUNCTUATION = new Set([..."., ;:!?-–'\"„“".replace(" ", "")]);
/** Erwartete Mindest-Strichzahl (REQ-SMP-016, nur Hinweis). */
const MIN_STROKES: Record<string, number> = Object.fromEntries(
  [...'ijäöüÄÖÜ!?;:„“"'].map((c) => [c, 2]),
);

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;

function strokeLength(pts: readonly { x: number; y: number }[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as Point;
    const b = pts[i] as Point;
    l += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return l;
}

/** Schritt 1: Duplikate entfernen (Δt = 0 und gleiche Position). */
function dedupe(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (prev && p.t === prev.t && p.x === prev.x && p.y === prev.y) continue;
    out.push(p);
  }
  return out;
}

/** Fehlende optionale Kanäle mit dem letzten bekannten Wert füllen; `null`, wenn nie vorhanden. */
function channel(points: readonly Point[], key: "p" | "tiltX" | "tiltY"): number[] | null {
  const first = points.find((q) => q[key] !== undefined);
  if (!first) return null;
  let last = first[key] as number;
  return points.map((q) => {
    const v = q[key];
    if (v !== undefined) last = v;
    return last;
  });
}

interface Resampled {
  x: number[];
  y: number[];
  t: number[];
  p: number[] | null;
  tx: number[] | null;
  ty: number[] | null;
}

/** Schritt 2: bogenlängenbasiert auf ~0,25 mm Abstand resamplen (gleichmäßig verteilt). */
function resample(points: readonly Point[]): Resampled {
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    cum.push((cum[i - 1] as number) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = cum[cum.length - 1] as number;
  const n = Math.min(MAX_POINTS, Math.max(2, Math.round(total / RESAMPLE_STEP_MM) + 1));
  const ch = {
    p: channel(points, "p"),
    tx: channel(points, "tiltX"),
    ty: channel(points, "tiltY"),
  };
  const res: Resampled = {
    x: [],
    y: [],
    t: [],
    p: ch.p ? [] : null,
    tx: ch.tx ? [] : null,
    ty: ch.ty ? [] : null,
  };
  let seg = 0;
  for (let j = 0; j < n; j++) {
    const s = (j * total) / (n - 1);
    while (seg < points.length - 2 && (cum[seg + 1] as number) < s) seg++;
    const a = points[seg] as Point;
    const b = points[seg + 1] as Point;
    const len = (cum[seg + 1] as number) - (cum[seg] as number);
    const f = len > 0 ? Math.min(1, Math.max(0, (s - (cum[seg] as number)) / len)) : 0;
    const lerp = (u: number, v: number) => u + (v - u) * f;
    res.x.push(lerp(a.x, b.x));
    res.y.push(lerp(a.y, b.y));
    res.t.push(lerp(a.t, b.t));
    if (ch.p && res.p) res.p.push(lerp(ch.p[seg] as number, ch.p[seg + 1] as number));
    if (ch.tx && res.tx) res.tx.push(lerp(ch.tx[seg] as number, ch.tx[seg + 1] as number));
    if (ch.ty && res.ty) res.ty.push(lerp(ch.ty[seg] as number, ch.ty[seg + 1] as number));
  }
  return res;
}

/** Schritt 3: Gauß-Glättung auf x/y, Start- und Endpunkt bleiben fest. */
function smooth(r: Resampled): void {
  const n = r.x.length;
  if (n < 3) return;
  const step = strokeLength(r.x.map((x, i) => ({ x, y: r.y[i] as number }))) / (n - 1);
  const sigma = SMOOTH_SIGMA_MM / Math.max(step, 1e-6);
  const radius = Math.max(1, Math.ceil(3 * sigma));
  const w: number[] = [];
  for (let k = 0; k <= radius; k++) w.push(Math.exp(-(k * k) / (2 * sigma * sigma)));
  const sx = r.x.slice();
  const sy = r.y.slice();
  for (let i = 1; i < n - 1; i++) {
    let acc = 0;
    let ax = 0;
    let ay = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = i + k;
      const wk = w[Math.abs(k)] as number;
      acc += wk;
      // Punktspiegelung an Start/Ende hält Geraden gerade und den Punktabstand gleichmäßig.
      if (j < 0 || j >= n) {
        const e = j < 0 ? 0 : n - 1;
        const m = Math.min(n - 1, Math.max(0, j < 0 ? -j : 2 * (n - 1) - j));
        ax += wk * (2 * (r.x[e] as number) - (r.x[m] as number));
        ay += wk * (2 * (r.y[e] as number) - (r.y[m] as number));
      } else {
        ax += wk * (r.x[j] as number);
        ay += wk * (r.y[j] as number);
      }
    }
    sx[i] = ax / acc;
    sy[i] = ay / acc;
  }
  r.x = sx;
  r.y = sy;
}

/** Median einer nichtleeren Zahlenliste. */
export function medianOf(values: number[]): number {
  const s = values.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

/** Deterministische UUID-v4-Form aus Hashes (32 Hex, Version 4, Variante a). */
function deterministicId(fieldKey: string, variant: number, content: string): string {
  const base = `${fieldKey}|${variant}|${content}`;
  let hex = "";
  for (let i = 0; i < 4; i++) hex += hashString(`${i}#${base}`).toString(16).padStart(8, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Hauptachse: gewichtetes Mittel der Neigung überwiegend vertikaler Segmente (positiv = oben nach rechts). */
function slantDegOf(strokes: { x: number[]; y: number[] }[]): number {
  let sum = 0;
  let weight = 0;
  for (const s of strokes) {
    for (let i = 1; i < s.x.length; i++) {
      let dx = (s.x[i] as number) - (s.x[i - 1] as number);
      let dy = (s.y[i] as number) - (s.y[i - 1] as number);
      if (Math.abs(dy) <= Math.abs(dx)) continue;
      if (dy > 0) {
        dx = -dx;
        dy = -dy;
      }
      const len = Math.hypot(dx, dy);
      sum += len * Math.atan2(dx, -dy);
      weight += len;
    }
  }
  return weight > 0 ? r4((sum / weight) * (180 / Math.PI)) : 0;
}

export function normalizeSample(input: SampleInput, opts: NormalizeOptions = {}): NormalizedSample {
  const field = findTemplateField(input.fieldKey);
  if (!field) throw new Error(`Unbekanntes Probenfeld: ${input.fieldKey}`);
  const { guide } = input;
  const unitMm = opts.xHeightMm ?? guide.xHeightMm;
  const key = field.text;

  // 1. Bereinigung, 2. Resampling, 3. Glättung
  const cleaned: Resampled[] = [];
  for (const s of input.strokes) {
    const pts = dedupe(s.points);
    if (pts.length < 2 || strokeLength(pts) < MIN_STROKE_LENGTH_MM) continue;
    const r = resample(pts);
    smooth(r);
    cleaned.push(r);
  }

  // Statistik in Feldkoordinaten (mm)
  let inkLengthMm = 0;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let mainIdx = 0;
  let mainLen = -1;
  cleaned.forEach((r, idx) => {
    const l = strokeLength(r.x.map((x, i) => ({ x, y: r.y[i] as number })));
    inkLengthMm += l;
    if (l > mainLen) {
      mainLen = l;
      mainIdx = idx;
    }
    for (let i = 0; i < r.x.length; i++) {
      const x = r.x[i] as number;
      const y = r.y[i] as number;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  });
  const empty = cleaned.length === 0;
  const stats: SampleStats = {
    inkLengthMm: r4(inkLengthMm),
    strokeCount: cleaned.length,
    slantDeg: slantDegOf(cleaned),
    bboxMm: empty
      ? { x: 0, y: 0, w: 0, h: 0 }
      : { x: r4(minX), y: r4(minY), w: r4(maxX - minX), h: r4(maxY - minY) },
    topAboveBaselineMm: empty ? 0 : r4(guide.baselineMm - minY),
  };

  // Qualitätsprüfungen
  const issues: QualityIssue[] = [];
  const minInk = PUNCTUATION.has(key) ? MIN_INK_PUNCTUATION_MM : MIN_INK_MM;
  if (empty) {
    issues.push({
      code: "empty",
      reqId: "REQ-SMP-012",
      severity: "error",
      message: "Nichts geschrieben. Bitte das Feld neu ausfüllen.",
    });
  } else if (inkLengthMm < minInk) {
    issues.push({
      code: "too_little_ink",
      reqId: "REQ-SMP-012",
      severity: "error",
      message: "Zu wenig Tinte. Bitte deutlicher und größer schreiben.",
    });
  }
  if (!empty) {
    const mx = guide.widthMm * 0.2;
    const my = guide.heightMm * 0.2;
    if (minX < -mx || maxX > guide.widthMm + mx || minY < -my || maxY > guide.heightMm + my) {
      issues.push({
        code: "out_of_bounds",
        reqId: "REQ-SMP-013",
        severity: "warning",
        message: "Die Schrift ragt über das Feld hinaus: etwas kleiner schreiben.",
      });
    }
    const expected = MIN_STROKES[key];
    if (expected !== undefined && cleaned.length < expected) {
      issues.push({
        code: "stroke_count",
        reqId: "REQ-SMP-016",
        severity: "info",
        message: `Ungewöhnlich wenige Striche (erwartet mindestens ${expected}).`,
      });
    }
  }
  const valid = !issues.some((i) => i.severity === "error");

  let variant: GlyphVariant | null = null;
  if (valid && !empty && field.glyphKind !== null) {
    const strokes: Stroke[] = cleaned.map((r) => ({
      points: r.x.map((x, i) => {
        const pt: Point = {
          x: r4((x - minX) / unitMm),
          y: r4(((r.y[i] as number) - guide.baselineMm) / unitMm),
          t: Math.max(0, Math.round((r.t[i] as number) * 100) / 100),
        };
        if (r.p) pt.p = r4(Math.min(1, Math.max(0, r.p[i] as number)));
        if (r.tx) pt.tiltX = r4(r.tx[i] as number);
        if (r.ty) pt.tiltY = r4(r.ty[i] as number);
        return pt;
      }),
    }));
    const all = strokes.flatMap((s) => s.points);
    const bx = Math.min(...all.map((q) => q.x));
    const by = Math.min(...all.map((q) => q.y));
    const bbox = {
      x: r4(bx),
      y: r4(by),
      w: r4(Math.max(...all.map((q) => q.x)) - bx),
      h: r4(Math.max(...all.map((q) => q.y)) - by),
    };
    const main = strokes[mainIdx] as Stroke;
    const first = main.points[0] as Point;
    const last = main.points[main.points.length - 1] as Point;
    variant = {
      id: input.id ?? deterministicId(input.fieldKey, input.variant, JSON.stringify(strokes)),
      strokes,
      advance: r4(Math.max(MIN_ADVANCE, bbox.w + DEFAULT_TRAILING)),
      entry: { x: first.x, y: first.y },
      exit: { x: last.x, y: last.y },
      bbox,
    };
  }

  return {
    fieldKey: input.fieldKey,
    key,
    glyphKind: field.glyphKind,
    variant,
    issues,
    valid,
    stats,
    unitMm,
  };
}
