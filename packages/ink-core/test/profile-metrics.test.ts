import { expect, test } from "bun:test";
import { GlyphLibrary, ProfileMetrics } from "../src/index.ts";

const base = {
  id: "11111111-1111-4111-8111-111111111111",
  profileId: "22222222-2222-4222-8222-222222222222",
  version: 1,
  engineVersion: "0.2.0",
  contentHash: "x",
  metrics: {
    xHeightMm: 3,
    ascenderRatio: 1.8,
    descenderRatio: 0.7,
    meanSlantDeg: 0,
    meanStrokeWidthMm: 0.5,
  },
  glyphs: [],
};

const profile: ProfileMetrics = {
  wordSpacingMm: { mean: 3.2, sigma: 0.6 },
  lineDriftMm: 0.8,
  speedMmPerS: 42.5,
  meanStrokeWidthMm: 0.52,
  sentencesUsed: 6,
  sentencesTotal: 8,
};

test("GlyphLibrary-Parse behält metrics.profile", () => {
  const lib = GlyphLibrary.parse({ ...base, metrics: { ...base.metrics, profile } });
  expect(lib.metrics.profile).toEqual(profile);
});

test("alte Bibliotheken ohne profile bleiben gültig", () => {
  const lib = GlyphLibrary.parse(base);
  expect(lib.metrics.profile).toBeUndefined();
});

test("profile mit null-Werten (nicht messbar) ist gültig, falsche Form nicht", () => {
  const nulls: ProfileMetrics = {
    wordSpacingMm: null,
    lineDriftMm: null,
    speedMmPerS: null,
    meanStrokeWidthMm: 0.5,
    sentencesUsed: 0,
    sentencesTotal: 0,
  };
  expect(ProfileMetrics.safeParse(nulls).success).toBe(true);
  expect(
    GlyphLibrary.safeParse({ ...base, metrics: { ...base.metrics, profile: { lineDriftMm: 1 } } })
      .success,
  ).toBe(false);
});
