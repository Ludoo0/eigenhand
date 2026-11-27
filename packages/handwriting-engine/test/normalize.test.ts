import { expect, test } from "bun:test";
import { GlyphVariant, type Point, type Stroke } from "@gng/ink-core";
import { normalizeSample } from "../src/index.ts";
import { circle, GUIDE, line, sample } from "./helpers.ts";

test("o als Kreis: Grundlinie y=0, x-Höhe ≈ 1 Einheit, gültige GlyphVariant", () => {
  const r = normalizeSample(sample("basis.o", [circle(12, 14, 2)]));
  expect(r.valid).toBe(true);
  expect(r.key).toBe("o");
  expect(r.glyphKind).toBe("char");
  const v = r.variant as NonNullable<typeof r.variant>;
  expect(GlyphVariant.safeParse(v).success).toBe(true);
  expect(v.bbox.y).toBeCloseTo(-1, 1);
  expect(v.bbox.h).toBeCloseTo(1, 1);
  expect(v.bbox.x).toBeCloseTo(0, 3);
  expect(v.advance).toBeCloseTo(v.bbox.w + 0.15, 3);
  expect(r.stats.topAboveBaselineMm).toBeCloseTo(4, 1);
  expect(r.unitMm).toBe(4);
});

test("waagerechte Linie auf der Grundlinie ergibt y ≈ 0", () => {
  const r = normalizeSample(sample("basis.-", [line(4, 16, 14, 16)]));
  const v = r.variant as NonNullable<typeof r.variant>;
  for (const p of v.strokes[0]?.points ?? []) expect(Math.abs(p.y * r.unitMm)).toBeLessThan(0.2);
});

test("Punktabstand 0,25 mm ±0,05", () => {
  const r = normalizeSample(sample("basis.l", [line(12, 16, 12, 8)]));
  const pts = (r.variant as NonNullable<typeof r.variant>).strokes[0]?.points ?? [];
  expect(pts.length).toBeGreaterThan(20);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as Point;
    const b = pts[i] as Point;
    const d = Math.hypot(b.x - a.x, b.y - a.y) * r.unitMm;
    expect(Math.abs(d - 0.25)).toBeLessThan(0.05);
  }
});

test("Oberlänge negativ, Entry/Exit des Hauptstrichs", () => {
  const r = normalizeSample(sample("basis.l", [line(12, 16, 12, 8)]));
  const v = r.variant as NonNullable<typeof r.variant>;
  expect(v.bbox.y).toBeCloseTo(-2, 1);
  expect(v.entry?.y).toBeCloseTo(0, 2);
  expect(v.exit?.y).toBeCloseTo(-2, 2);
});

test("Neigung: nach rechts geneigte Linie positiv", () => {
  const right = normalizeSample(sample("basis.l", [line(10, 16, 14, 8)]));
  const left = normalizeSample(sample("basis.l", [line(14, 16, 10, 8)]));
  const up = normalizeSample(sample("basis.l", [line(12, 16, 12, 8)]));
  expect(right.stats.slantDeg).toBeCloseTo(26.57, 0);
  expect(left.stats.slantDeg).toBeCloseTo(-26.57, 0);
  expect(up.stats.slantDeg).toBeCloseTo(0, 1);
  const down = normalizeSample(sample("basis.l", [line(14, 8, 10, 16)]));
  expect(down.stats.slantDeg).toBeCloseTo(26.57, 0);
});

test("Determinismus und deterministische UUID", () => {
  const a = normalizeSample(sample("basis.o", [circle(12, 14, 2)]));
  const b = normalizeSample(sample("basis.o", [circle(12, 14, 2)]));
  expect(a).toEqual(b);
  const c = normalizeSample(sample("basis.o", [circle(12, 14, 2)], 1));
  expect(c.variant?.id).not.toBe(a.variant?.id);
  const fixed = normalizeSample({
    ...sample("basis.o", [circle(12, 14, 2)]),
    id: "11111111-1111-4111-8111-111111111111",
  });
  expect(fixed.variant?.id).toBe("11111111-1111-4111-8111-111111111111");
});

test("Druck bleibt weg, wenn nicht vorhanden; wird sonst interpoliert", () => {
  const without = normalizeSample(sample("basis.l", [line(12, 16, 12, 8)]));
  expect(without.variant?.strokes[0]?.points.every((p) => p.p === undefined)).toBe(true);
  const withP = normalizeSample(sample("basis.l", [line(12, 16, 12, 8, true)]));
  const pts = withP.variant?.strokes[0]?.points ?? [];
  expect(pts[0]?.p).toBeCloseTo(0.3, 2);
  expect(pts[pts.length - 1]?.p).toBeCloseTo(0.7, 2);
  expect(withP.variant?.strokes[0]?.widthMm).toBeUndefined();
});

test("gleiche t bei verschiedener Position bleibt erlaubt, Duplikate werden entfernt", () => {
  const s: Stroke = {
    points: [
      { x: 10, y: 16, t: 0 },
      { x: 10, y: 16, t: 0 },
      { x: 10, y: 12, t: 0 },
      { x: 10, y: 8, t: 20 },
    ],
  };
  const r = normalizeSample(sample("basis.l", [s]));
  expect(r.valid).toBe(true);
  expect(r.stats.inkLengthMm).toBeCloseTo(8, 0);
});

test("Kurzstriche werden verworfen, sehr lange Striche bleiben unter 5000 Punkten", () => {
  const r = normalizeSample(sample("basis.l", [line(12, 16, 12, 8), line(5, 5, 5.1, 5)]));
  expect(r.stats.strokeCount).toBe(1);
  const long: Stroke = {
    points: [
      { x: 0, y: 0, t: 0 },
      { x: 5000, y: 0, t: 10 },
    ],
  };
  const big = normalizeSample(sample("basis.o", [long]));
  const pts = big.variant?.strokes[0]?.points ?? [];
  expect(pts.length).toBeLessThanOrEqual(5000);
  expect(GlyphVariant.safeParse(big.variant).success).toBe(true);
});

test("Satzprobe: variant null, Stats vorhanden", () => {
  const r = normalizeSample({
    fieldKey: "saetze.01",
    variant: 0,
    guide: { widthMm: 180, heightMm: 20, baselineMm: 13, xHeightMm: 3 },
    strokes: [line(5, 13, 100, 13)],
  });
  expect(r.variant).toBeNull();
  expect(r.glyphKind).toBeNull();
  expect(r.valid).toBe(true);
  expect(r.stats.inkLengthMm).toBeGreaterThan(90);
});

test("Qualität: empty", () => {
  const r = normalizeSample(sample("basis.a", []));
  expect(r.valid).toBe(false);
  expect(r.variant).toBeNull();
  expect(r.issues.map((i) => i.code)).toEqual(["empty"]);
  expect(normalizeSample(sample("basis.a", [line(5, 5, 5.1, 5)])).issues[0]?.code).toBe("empty");
});

test("Qualität: too_little_ink, Satzzeichen-Ausnahme", () => {
  const a = normalizeSample(sample("basis.a", [line(10, 12, 11.5, 12)]));
  expect(a.issues.some((i) => i.code === "too_little_ink" && i.severity === "error")).toBe(true);
  expect(a.valid).toBe(false);
  expect(normalizeSample(sample("basis..", [line(10, 15.5, 10.8, 15.5)])).valid).toBe(true);
  expect(normalizeSample(sample("basis.1", [line(10, 15.5, 10.8, 15.5)])).valid).toBe(false);
});

test("Qualität: out_of_bounds ist nur Warnung", () => {
  const r = normalizeSample(sample("basis.l", [line(12, 16, 12, -8)]));
  expect(r.issues.some((i) => i.code === "out_of_bounds" && i.severity === "warning")).toBe(true);
  expect(r.valid).toBe(true);
  expect(r.variant).not.toBeNull();
  const ok = normalizeSample(sample("basis.l", [line(12, 16, 12, -3)]));
  expect(ok.issues.some((i) => i.code === "out_of_bounds")).toBe(false);
});

test("Qualität: stroke_count als Info für i", () => {
  const r = normalizeSample(sample("basis.i", [line(12, 16, 12, 12)]));
  expect(r.issues.find((i) => i.code === "stroke_count")?.severity).toBe("info");
  expect(r.valid).toBe(true);
  const two = normalizeSample(sample("basis.i", [line(12, 16, 12, 12), line(12, 9.5, 12, 10.2)]));
  expect(two.issues.some((i) => i.code === "stroke_count")).toBe(false);
});

test("opts.xHeightMm ändert die Einheit; unbekanntes Feld wirft", () => {
  const r = normalizeSample(sample("basis.l", [line(12, 16, 12, 8)]), { xHeightMm: 2 });
  expect(r.unitMm).toBe(2);
  expect(r.variant?.bbox.h).toBeCloseTo(4, 1);
  expect(() =>
    normalizeSample({ fieldKey: "basis.nope", variant: 0, strokes: [], guide: GUIDE }),
  ).toThrow();
});

test("Performance: < 2 ms pro Feld", () => {
  const input = sample("basis.o", [circle(12, 14, 2)]);
  normalizeSample(input);
  const t0 = performance.now();
  for (let i = 0; i < 50; i++) normalizeSample(input);
  expect((performance.now() - t0) / 50).toBeLessThan(2);
});
