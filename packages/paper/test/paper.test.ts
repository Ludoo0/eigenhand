import { describe, expect, setSystemTime, test } from "bun:test";
import { type Lineatur, landscape, PAGE_SIZES, type PageSize } from "@gng/ink-core";
import * as geometry from "@gng/paper/geometry";
import {
  defaultMarginsMm,
  LINEATUREN,
  PAPER_COLORS_PHASE0,
  PAPER_COLORS_SPEC,
  paperGeometry,
  type RuledLine,
  renderPaperPdf,
} from "../src/index.ts";

const sha256 = (b: Uint8Array): string => new Bun.CryptoHasher("sha256").update(b).digest("hex");

/** pdf-lib schreibt Erstellungsdatum und Ähnliches; die Uhr wird für den Hash eingefroren. */
const withFrozenClock = async <T>(fn: () => Promise<T>): Promise<T> => {
  setSystemTime(new Date("2026-01-01T00:00:00Z"));
  try {
    return await fn();
  } finally {
    setSystemTime();
  }
};

describe("paper geometry", () => {
  test("squared is edge-to-edge on multiples of the cell size", () => {
    const g = paperGeometry({ kind: "squared", cellMm: 5, marginMm: 0 }, PAGE_SIZES.A4);
    if (g.kind !== "squared") throw new Error("kind");
    expect(g.xs[0]).toBe(0);
    expect(g.xs.at(-1)).toBe(210);
    expect(g.ys[0]).toBe(0);
    expect(g.ys.at(-1)).toBe(295);
    expect(g.ys).toContain(170);
    expect(g.marginX).toBeNull();
  });

  test("ruled starts below the header and keeps the pitch", () => {
    const g = paperGeometry({ kind: "ruled", lineatur: "adult", marginMm: 0 }, PAGE_SIZES.A4);
    if (g.kind !== "ruled") throw new Error("kind");
    expect(g.baselines[0]).toBe(24);
    expect((g.baselines[1] as number) - (g.baselines[0] as number)).toBe(8);
    expect(g.baselines.at(-1)).toBeLessThanOrEqual(297 - 4);
  });

  const ruled = (lineatur: Lineatur, size: PageSize = PAGE_SIZES.A4) => {
    const g = paperGeometry({ kind: "ruled", lineatur, marginMm: 0 }, size);
    if (g.kind !== "ruled") throw new Error("kind");
    return g;
  };

  test.each(["L1", "L2"] as const)("%s has four lines per row in order", (lin) => {
    const g = ruled(lin);
    const s = LINEATUREN[lin];
    const band = s.xBandMm as number;
    expect(g.lines.length).toBeGreaterThan(5);
    for (const l of g.lines) {
      expect(l.ascenderY).toBeCloseTo(l.baselineY - 2 * band, 6);
      expect(l.xHeightY).toBeCloseTo(l.baselineY - band, 6);
      expect(l.descenderY).toBeCloseTo(l.baselineY + band, 6);
      expect(l.ascenderY as number).toBeGreaterThanOrEqual(20);
      expect(l.descenderY as number).toBeLessThanOrEqual(297);
    }
    const [a, b] = g.lines as [RuledLine, RuledLine];
    expect(b.baselineY - a.baselineY).toBe(s.pitchMm);
    // Zwischenraum zwischen Unterlinie und nächster Oberlinie = 4 mm
    expect((b.ascenderY as number) - (a.descenderY as number)).toBeCloseTo(4, 6);
    expect(g.xHeightMm).toBe(s.engineXHeightMm);
    expect(g.lineatur).toBe(lin);
  });

  test("L3 has a helper line 3.5 mm above the baseline", () => {
    const g = ruled("L3");
    for (const l of g.lines) {
      expect(l.xHeightY).toBeCloseTo(l.baselineY - 3.5, 6);
      expect(l.ascenderY).toBeUndefined();
      expect(l.descenderY).toBeUndefined();
    }
    expect(g.baselines).toEqual(g.lines.map((l) => l.baselineY));
  });

  test("L4 has a 9 mm pitch without helper lines", () => {
    const g = ruled("L4");
    expect(g.pitchMm).toBe(9);
    expect(g.lines[0]?.xHeightY).toBeUndefined();
    expect(g.xHeightMm).toBe(3.2);
  });

  test("karo5 line index 10 is at y = 50", () => {
    const g = paperGeometry({ kind: "squared", cellMm: 5, marginMm: 0 }, PAGE_SIZES.A4);
    if (g.kind !== "squared") throw new Error("kind");
    expect(g.ys[10]).toBe(50);
  });

  const sizes = [
    ["A5 portrait", PAGE_SIZES.A5],
    ["A5 landscape", landscape(PAGE_SIZES.A5)],
  ] as const;
  for (const [name, size] of sizes)
    for (const lin of ["L1", "L2", "L3", "L4", "adult"] as const)
      test(`${lin} fits ${name}`, () => {
        const g = ruled(lin, size);
        expect(g.lines.length).toBeGreaterThan(0);
        for (const l of g.lines)
          for (const y of [l.baselineY, l.xHeightY, l.ascenderY, l.descenderY])
            if (y !== undefined) {
              expect(y).toBeGreaterThanOrEqual(0);
              expect(y).toBeLessThanOrEqual(size.heightMm);
            }
      });

  test("A5 pdf has A5 media box", async () => {
    const pdf = await renderPaperPdf(
      { kind: "ruled", lineatur: "L1", marginMm: 15 },
      PAGE_SIZES.A5,
    );
    const text = new TextDecoder("latin1").decode(pdf);
    expect(text).toMatch(/MediaBox \[\s*0 0 419\.52\d* 595\.27\d*\s*\]/);
  });

  test("default margins for A4 and A5", () => {
    expect(defaultMarginsMm(PAGE_SIZES.A4)).toEqual({ top: 20, right: 15, bottom: 10, left: 15 });
    expect(defaultMarginsMm(PAGE_SIZES.A5)).toEqual({ top: 20, right: 12, bottom: 10, left: 12 });
    expect(defaultMarginsMm(landscape(PAGE_SIZES.A5)).left).toBe(12);
  });

  test("pdf is A4", async () => {
    const pdf = await renderPaperPdf({ kind: "squared", cellMm: 5, marginMm: 0 }, PAGE_SIZES.A4);
    const text = new TextDecoder("latin1").decode(pdf);
    expect(text.startsWith("%PDF")).toBe(true);
    expect(text).toMatch(/MediaBox \[\s*0 0 595\.27\d* 841\.88\d*\s*\]/);
  });

  // Hashes mit dem Code VOR der Aufteilung berechnet (Phase-0-Standard, eingefrorene Uhr). Neu berechnet nach der
  // Umbenennung des Producers in `eigenhand` (je 80 Byte kürzer: Producer + Creator als UTF-16-Hex), Inhalt unverändert.
  test("default PDF bytes are unchanged (hash of the pre-split output)", async () => {
    const a5 = await withFrozenClock(() =>
      renderPaperPdf({ kind: "ruled", lineatur: "L1", marginMm: 15 }, PAGE_SIZES.A5),
    );
    expect(a5.length).toBe(1577);
    expect(sha256(a5)).toBe("ba0290c1b2bf5da44b068d9bf7a02f332b0c72c93c3e2df86fc77ba35380d213");
    const a4 = await withFrozenClock(() =>
      renderPaperPdf({ kind: "squared", cellMm: 5, marginMm: 0 }, PAGE_SIZES.A4),
    );
    expect(a4.length).toBe(2146);
    expect(sha256(a4)).toBe("af445f5dc40c5a4afcd6f31966e06455732abd0263f1394d39b7a7ea0fe8c491");
  });

  test("explicit PAPER_COLORS_PHASE0 equals the default output", async () => {
    const def = await withFrozenClock(() =>
      renderPaperPdf({ kind: "ruled", lineatur: "L1", marginMm: 15 }, PAGE_SIZES.A5),
    );
    const explicit = await withFrozenClock(() =>
      renderPaperPdf({ kind: "ruled", lineatur: "L1", marginMm: 15 }, PAGE_SIZES.A5, {
        colors: PAPER_COLORS_PHASE0,
      }),
    );
    expect(sha256(explicit)).toBe(sha256(def));
  });

  test("colors: PAPER_COLORS_SPEC produces a different PDF", async () => {
    const def = await withFrozenClock(() =>
      renderPaperPdf({ kind: "ruled", lineatur: "L1", marginMm: 15 }, PAGE_SIZES.A5),
    );
    const spec = await withFrozenClock(() =>
      renderPaperPdf({ kind: "ruled", lineatur: "L1", marginMm: 15 }, PAGE_SIZES.A5, {
        colors: PAPER_COLORS_SPEC,
      }),
    );
    expect(sha256(spec)).not.toBe(sha256(def));
    const text = new TextDecoder("latin1").decode(spec);
    expect(text.startsWith("%PDF")).toBe(true);
  });

  test("@gng/paper/geometry resolves and matches the index exports", () => {
    expect(geometry.paperGeometry).toBe(paperGeometry);
    expect(geometry.defaultMarginsMm).toBe(defaultMarginsMm);
    expect(geometry.LINEATUREN).toBe(LINEATUREN);
    expect(geometry.SPEC_LINE_COLOR).toBe("#9BB5E0");
    expect(geometry.DEFAULT_PAPER_COLORS).toBe(geometry.PAPER_COLORS_PHASE0);
  });

  test("geometry.ts does not reference pdf-lib (direkt oder indirekt)", async () => {
    const src = await Bun.file(new URL("../src/geometry.ts", import.meta.url)).text();
    expect(src).not.toContain("pdf-lib");
    expect(src).not.toContain("./pdf.ts");
  });
});
