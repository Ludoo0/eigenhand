import { expect, test } from "bun:test";
import type { Point, Stroke } from "@gng/ink-core";
import {
  computeProfileMetrics,
  estimateStrokeWidthMm,
  profileMetricsToParams,
} from "../src/metrics.ts";
import type { SampleInput } from "../src/sample-types.ts";
import { resolveParams } from "../src/types.ts";

const GUIDE = { widthMm: 180, heightMm: 20, baselineMm: 13, xHeightMm: 3 };

/** Kurzer senkrechter Strich bei x, Grundlinie y1, 10 Punkte, `ms` ms Dauer. */
function bar(x: number, y1: number, ms = 90, p?: number): Stroke {
  const points: Point[] = [];
  for (let i = 0; i < 10; i++) {
    const pt: Point = { x, y: y1 - 3 + (3 * i) / 9, t: (ms * i) / 9 };
    if (p !== undefined) pt.p = p;
    points.push(pt);
  }
  return { points };
}

/**
 * Satz aus `words` Wörtern: je Wort 3 Striche im Abstand 1 mm (Buchstabenlücken 0,8 mm Strich-
 * breite entfällt: Striche sind senkrecht, Lücke = 1 mm), Wortlücke `gap` mm.
 * Steigung: `rise` mm Anstieg (y nach unten) pro mm x.
 */
function sentence(
  fieldKey: string,
  words: number,
  gap: number,
  opts: { rise?: number; ms?: number; p?: number; letterGap?: number } = {},
): SampleInput {
  const { rise = 0, ms = 90, p, letterGap = 1 } = opts;
  const strokes: Stroke[] = [];
  let x = 5;
  for (let w = 0; w < words; w++) {
    for (let k = 0; k < 3; k++) {
      strokes.push(bar(x, 13 + rise * x, ms, p));
      x += letterGap;
    }
    x += gap - letterGap;
  }
  return { fieldKey, variant: 0, strokes, guide: GUIDE };
}

// saetze.05: "Die Hausaufgaben sind bis Freitag fertig." = 6 Wörter

test("6-Wort-Satz mit klaren Lücken: Wortabstand ≈ Soll", () => {
  const m = computeProfileMetrics([sentence("saetze.05", 6, 4)]);
  expect(m.sentencesUsed).toBe(1);
  expect(m.sentencesTotal).toBe(1);
  expect(m.wordSpacingMm?.mean).toBeCloseTo(4, 3);
  expect(m.wordSpacingMm?.sigma).toBeCloseTo(0, 3);
  expect(m.lineDriftMm).toBeCloseTo(0, 3);
});

test("verwischte Lücken: nicht für Wortabstand, aber für Drift", () => {
  // Wortlücke 1,2 mm gegen Buchstabenlücke 1 mm -> Verhältnis < 1,5
  const m = computeProfileMetrics([sentence("saetze.05", 6, 1.2, { rise: 0.1 })]);
  expect(m.sentencesUsed).toBe(0);
  expect(m.wordSpacingMm).toBeNull();
  expect(m.lineDriftMm).not.toBeNull();
  expect((m.lineDriftMm as number) > 0).toBe(true);
});

test("geneigte Grundlinie: 1 mm über 150 mm ≈ 1,2 mm Drift", () => {
  // 6 Wörter mit Lücke 4 mm decken ~ 6*(3+3)=36 mm ab -> Steigung künstlich per Wortlücke skaliert
  const rise = 1 / 150;
  const s = sentence("saetze.05", 6, 4, { rise });
  const m = computeProfileMetrics([s]);
  expect(m.lineDriftMm).toBeCloseTo(1.2, 1);
});

test("Tempo aus bekannten Zeitstempeln", () => {
  // Jeder Strich: 3 mm in 90 ms = 33,33 mm/s
  const m = computeProfileMetrics([sentence("saetze.05", 6, 4, { ms: 90 })]);
  expect(m.speedMmPerS).toBeCloseTo(33.3333, 3);
  // Striche ohne Dauer werden ignoriert
  const z = computeProfileMetrics([sentence("saetze.05", 6, 4, { ms: 0 })]);
  expect(z.speedMmPerS).toBeNull();
});

test("Strichbreite: ohne Druck 0,5, mit Druck geschätzt und geklemmt", () => {
  expect(estimateStrokeWidthMm([bar(1, 10)])).toBe(0.5);
  expect(estimateStrokeWidthMm([bar(1, 10, 90, 0.5)])).toBeCloseTo(0.5, 4);
  expect(estimateStrokeWidthMm([bar(1, 10, 90, 1)])).toBeCloseTo(0.7, 4);
  expect(estimateStrokeWidthMm([bar(1, 10, 90, 0)])).toBeCloseTo(0.3, 4);
  expect(estimateStrokeWidthMm([bar(1, 10, 90, 5)])).toBe(0.8);
  const m = computeProfileMetrics([sentence("saetze.05", 6, 4, { p: 1 })]);
  expect(m.meanStrokeWidthMm).toBeCloseTo(0.7, 4);
});

test("Reihenfolge der Eingabe ändert das Ergebnis nicht", () => {
  const a = sentence("saetze.05", 6, 4, { rise: 0.01 });
  const b = sentence("saetze.04", 5, 3.5, { rise: 0.02 });
  const c = sentence("saetze.06", 7, 5, { rise: 0.005 });
  const m1 = computeProfileMetrics([a, b, c]);
  const m2 = computeProfileMetrics([c, a, b]);
  expect(m2).toEqual(m1);
});

test("Nicht-Satz-Felder und leere Eingabe", () => {
  const empty = computeProfileMetrics([]);
  expect(empty).toEqual({
    wordSpacingMm: null,
    lineDriftMm: null,
    speedMmPerS: null,
    meanStrokeWidthMm: 0.5,
    sentencesUsed: 0,
    sentencesTotal: 0,
  });
  const other = computeProfileMetrics([
    { fieldKey: "basis.a", variant: 0, strokes: [bar(1, 10)], guide: GUIDE },
  ]);
  expect(other.sentencesTotal).toBe(0);
});

test("profileMetricsToParams: gültige, geklemmte Werte; null-Felder entfallen", () => {
  const p = profileMetricsToParams({
    wordSpacingMm: { mean: 20, sigma: 9 },
    lineDriftMm: 5,
    speedMmPerS: 30,
    meanStrokeWidthMm: 0.6,
    sentencesUsed: 1,
    sentencesTotal: 1,
  });
  expect(p.wordSpacingMm).toEqual({ mean: 6, sigma: 3 });
  expect(p.lineDriftMm).toBe(2);
  expect(p.pen?.widthMm).toBe(0.6);

  const n = profileMetricsToParams(computeProfileMetrics([]));
  expect(n.wordSpacingMm).toBeUndefined();
  expect(n.lineDriftMm).toBeUndefined();

  const real = profileMetricsToParams(computeProfileMetrics([sentence("saetze.05", 6, 4)]));
  const r = resolveParams(real);
  expect(r.wordSpacingMm).toEqual(real.wordSpacingMm);
  expect(r.lineDriftMm).toBe(real.lineDriftMm as number);
  expect(r.pen).toEqual(real.pen as { color: string; widthMm: number });
});
