import { describe, expect, test } from "bun:test";
import { coverageTiles, defaultPaperForGrade, percent, recordChars } from "./paper";

describe("defaultPaperForGrade", () => {
  test("ohne Klasse leer, Grundschule L4, sonst Erwachsene", () => {
    expect(defaultPaperForGrade(null)).toEqual({ kind: "blank" });
    expect(defaultPaperForGrade(2)).toMatchObject({ kind: "ruled", lineatur: "L4" });
    expect(defaultPaperForGrade(8)).toMatchObject({ kind: "ruled", lineatur: "adult" });
  });
});

describe("coverage", () => {
  const tiles = coverageTiles({
    missing: ["ä", "sch"],
    sparse: [{ key: "b", variants: 2, wanted: 4 }],
  });
  test("Kacheln mit Status", () => {
    expect(tiles.map((t) => t.status)).toEqual(["missing", "missing", "partial"]);
  });
  test("recordChars nimmt nur einzelne Zeichen", () => {
    expect(recordChars(tiles)).toBe("äb");
  });
  test("percent begrenzt", () => {
    expect(percent(0.456)).toBe(46);
    expect(percent(2)).toBe(100);
    expect(percent(-1)).toBe(0);
  });
});
