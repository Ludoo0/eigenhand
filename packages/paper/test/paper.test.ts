import { describe, expect, test } from "bun:test";
import { PAGE_SIZES } from "@gng/ink-core";
import { paperGeometry, renderPaperPdf } from "../src/index.ts";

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

  test("pdf is A4", async () => {
    const pdf = await renderPaperPdf({ kind: "squared", cellMm: 5, marginMm: 0 }, PAGE_SIZES.A4);
    const text = new TextDecoder("latin1").decode(pdf);
    expect(text.startsWith("%PDF")).toBe(true);
    expect(text).toMatch(/MediaBox \[\s*0 0 595\.27\d* 841\.88\d*\s*\]/);
  });
});
