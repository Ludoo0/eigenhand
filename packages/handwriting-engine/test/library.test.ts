import { expect, test } from "bun:test";
import { GlyphLibrary } from "@gng/ink-core";
import {
  buildLibrary,
  computeCoverage,
  type NormalizedSample,
  normalizeSample,
} from "../src/index.ts";
import { circle, line, sample } from "./helpers.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const PID = "22222222-2222-4222-8222-222222222222";
const build = (samples: NormalizedSample[]) =>
  buildLibrary({ id: ID, profileId: PID, version: 1, samples });

function o(variant: number, r = 2): NormalizedSample {
  return normalizeSample(sample("basis.o", [circle(12 + variant * 0.1, 16 - r, r)], variant));
}
const l = (variant: number) =>
  normalizeSample(sample("basis.l", [line(12 + variant * 0.1, 16, 12, 8)], variant));

test("Bibliothek besteht das Schema, Glyphen sortiert", () => {
  const { library } = build([o(0), o(1), l(0)]);
  expect(GlyphLibrary.safeParse(library).success).toBe(true);
  expect(library.glyphs.map((g) => g.key)).toEqual(["l", "o"]);
  expect(library.glyphs[1]?.variants.length).toBe(2);
  expect(library.metrics.xHeightMm).toBeCloseTo(4, 1);
  expect(library.metrics.ascenderRatio).toBeCloseTo(2, 1);
  expect(library.metrics.descenderRatio).toBe(0.8);
  expect(library.metrics.meanStrokeWidthMm).toBe(0.5);
});

test("leeres Profil: glyphs [] und gültig", () => {
  const { library } = build([]);
  expect(library.glyphs).toEqual([]);
  expect(GlyphLibrary.safeParse(library).success).toBe(true);
  expect(build([normalizeSample(sample("basis.a", []))]).library.glyphs).toEqual([]);
});

test("contentHash unabhängig von der Reihenfolge, ändert sich mit dem Inhalt", () => {
  const s = [o(0), o(1), o(2), l(0)];
  const a = build(s);
  const b = build([...s].reverse());
  expect(a).toEqual(b);
  expect(build(s.slice(0, 3)).library.contentHash).not.toBe(a.library.contentHash);
});

test("Umskalierung auf gemessene x-Höhe, Eingabe wird nicht mutiert", () => {
  const big = [0, 1, 2].map((i) => o(i, 2.5));
  const snapshot = JSON.stringify(big);
  const { library } = build(big);
  expect(JSON.stringify(big)).toBe(snapshot);
  expect(library.metrics.xHeightMm).toBeCloseTo(5, 1);
  const v = library.glyphs[0]?.variants[0];
  expect(v?.bbox.h).toBeCloseTo(1, 1);
  expect(v?.bbox.y).toBeCloseTo(-1, 1);
});

test("size_outlier (REQ-SMP-014)", () => {
  const s = [o(0), o(1), o(2), o(3, 3.2)];
  const out = build(s).issues.filter((i) => i.issue.code === "size_outlier");
  expect(out.length).toBe(1);
  expect(out[0]?.variantId).toBe(s[3]?.variant?.id as string);
  expect(out[0]?.issue.severity).toBe("warning");
  expect(build([o(0), o(1), o(2)]).issues).toEqual([]);
});

test("xheight_deviation (REQ-SMP-015)", () => {
  const c = normalizeSample(sample("basis.c", [circle(12, 14, 2)]));
  const e = normalizeSample(sample("basis.e", [circle(12, 14, 2)]));
  const big = normalizeSample(sample("basis.a", [circle(12, 12.5, 3.5)]));
  const dev = build([o(0), c, e, big]).issues.filter((i) => i.issue.code === "xheight_deviation");
  expect(dev.map((d) => d.fieldKey)).toEqual(["basis.a"]);
});

test("Abdeckung: 2 Varianten von b sind partial", () => {
  const mk = (k: string, n: number) =>
    Array.from({ length: n }, () => ({ fieldKey: k, valid: true }));
  const rep = computeCoverage([
    ...mk("basis.b", 2),
    ...mk("basis.a", 4),
    { fieldKey: "basis.c", valid: false },
  ]);
  const items = rep.sets.find((s) => s.set === "basis")?.items ?? [];
  expect(items.find((i) => i.key === "b")?.status).toBe("partial");
  expect(items.find((i) => i.key === "a")?.status).toBe("complete");
  expect(items.find((i) => i.key === "c")?.status).toBe("missing");
  expect(rep.sparse.map((s) => s.fieldKey)).toEqual(["basis.b"]);
  expect(rep.missing).toContain("basis.c");
  expect(rep.missing).not.toContain("basis.b");
  expect(rep.usable).toBe(false);
  expect(rep.sets.some((s) => s.set === "mathe")).toBe(false);
  expect(computeCoverage([], 2).sets.some((s) => s.set === "mathe")).toBe(true);
});

test("Abdeckung: vollständiges Basis-Set ist nutzbar, Ratio gekappt", () => {
  const all = computeCoverage([]).sets.find((s) => s.set === "basis")?.items ?? [];
  const samples = all.flatMap((i) =>
    Array.from({ length: i.wanted + 2 }, () => ({ fieldKey: i.fieldKey, valid: true })),
  );
  const rep = computeCoverage(samples);
  expect(rep.usable).toBe(true);
  expect(rep.sets.find((s) => s.set === "basis")?.ratio).toBe(1);
  expect(rep.ratio).toBeLessThan(1);
  expect(rep.ratio).toBeGreaterThan(0.8);
  expect(computeCoverage([]).ratio).toBe(0);
});
