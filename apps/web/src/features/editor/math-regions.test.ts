import { describe, expect, test } from "bun:test";
import { findMathRegions, highlightSegments } from "./math-regions.ts";

const texts = (src: string) => findMathRegions(src).map((r) => src.slice(r.start, r.end));

describe("findMathRegions", () => {
  test("Alltagsnotation wird erkannt, Fließtext nicht", () => {
    expect(texts("Rechne 3/4 + 2^3 aus")).toEqual(["3/4 + 2^3"]);
    expect(texts("Das ist und/oder gemeint")).toEqual([]);
    expect(texts("Nur ein Satz ohne Zahlen.")).toEqual([]);
  });

  test("$…$, $$…$$ und rechnen-Blöcke", () => {
    const src = "Text $\\frac{1}{2}$ und\n$$x^2$$\n```rechnen\n  1\n+ 2\n---\n  3\n```\nEnde";
    const r = findMathRegions(src);
    expect(r.map((x) => x.kind)).toEqual(["latex", "display", "rechnen"]);
    expect(src.slice(r[2]!.start, r[2]!.end).startsWith("```rechnen")).toBe(true);
  });

  test("escaped Dollar ist kein Mathe", () => {
    expect(texts("Das kostet \\$5 und \\$6")).toEqual([]);
  });

  test("Doppelpunkt: zwischen Ziffern geteilt, sonst Text", () => {
    const src = "Aufgabe: 12 : 4 = 3";
    const r = findMathRegions(src);
    expect(r).toHaveLength(1);
    expect(r[0]!.colons.map((i) => src[i])).toEqual([":"]);
    expect(texts("Merke: Zeit")).toEqual([]);
  });

  test("highlightSegments deckt den Text vollständig ab", () => {
    const src = "a 12 : 4 b $x$ c";
    const seg = highlightSegments(src, findMathRegions(src));
    expect(seg.map((s) => s.text).join("")).toBe(src);
    expect(seg.some((s) => s.kind === "colon")).toBe(true);
    expect(seg.some((s) => s.kind === "latex")).toBe(true);
  });
});
