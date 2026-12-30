import { describe, expect, test } from "bun:test";
import {
  coverageForLang,
  coverageTiles,
  defaultPaperForGrade,
  GERMAN_ONLY_CHARS,
  isOptionalField,
  isSetOffered,
  percent,
  recordChars,
} from "./paper";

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

describe("Abdeckung auf Englisch (ADR-0027)", () => {
  const all = [...GERMAN_ONLY_CHARS].map((c) => `basis.${c}`);
  const total = 320;
  const cov = (over: object = {}) =>
    ({
      ratio: 0.5,
      usable: false,
      missing: all,
      sparse: [],
      bySet: {
        basis: { captured: total - all.length * 4, required: total, ratio: 0.9 },
        saetze: { captured: 0, required: 6, ratio: 0 },
        saetze_en: { captured: 6, required: 6, ratio: 1 },
      },
      ...over,
    }) as Parameters<typeof coverageForLang>[0];
  test("Umlaute und „ “ zählen nicht mit, englische Sätze ersetzen die deutschen", () => {
    const c = coverageForLang(cov(), "en");
    expect(c.ratio).toBe(1);
    expect(c.missing).toEqual([]);
    expect(c.bySet.basis?.ratio).toBe(1);
  });
  test("Deutsch bleibt unverändert", () => {
    const c = cov();
    expect(coverageForLang(c, "de")).toBe(c);
  });
  test("geschriebene Umlaute heben die Quote nicht über 100 %", () => {
    const c = coverageForLang(
      cov({ missing: [], bySet: { basis: { captured: total, required: total, ratio: 1 } } }),
      "en",
    );
    expect(c.ratio).toBe(1);
  });
  test("optionale Felder und angebotene Sätze", () => {
    expect(isOptionalField("basis.ä", "en")).toBe(true);
    expect(isOptionalField("basis.a", "en")).toBe(false);
    expect(isOptionalField("basis.ä", "de")).toBe(false);
    const bySet = cov().bySet;
    expect(isSetOffered("saetze", bySet, "en")).toBe(false);
    expect(isSetOffered("saetze_en", bySet, "de")).toBe(true); // dort ist schon etwas geschrieben
    expect(isSetOffered("saetze", bySet, "de")).toBe(true);
  });
});

describe("Feldschlüssel mit Set-Präfix", () => {
  test("Set und Zeichen werden getrennt, recordChars filtert nach Set", () => {
    const tiles = coverageTiles({
      missing: ["basis.ä", "mathe.√", "mathe.."],
      sparse: [{ key: "griechisch.π", variants: 1, wanted: 2 }],
    });
    expect(tiles.map((t) => [t.set, t.key])).toEqual([
      ["basis", "ä"],
      ["mathe", "√"],
      ["mathe", "."],
      ["griechisch", "π"],
    ]);
    expect(recordChars(tiles, "mathe")).toBe("√.");
    expect(recordChars(tiles, "basis")).toBe("ä");
  });
});
