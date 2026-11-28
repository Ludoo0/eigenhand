import { describe, expect, test } from "bun:test";
import { iou, mergeSuggestions, orderFields } from "../src/merge.ts";
import type { FieldSuggestion } from "../src/types.ts";

function sug(
  x: number,
  y: number,
  w: number,
  h: number,
  source: "vector" | "raster",
  confidence = 0.8,
  pageIndex = 0,
): FieldSuggestion {
  return {
    pageIndex,
    kind: "line",
    rect: { x, y, w, h },
    linePitchMm: null,
    confidence,
    source,
  };
}

describe("iou", () => {
  test("identisch, disjunkt, halb überlappend", () => {
    const a = { x: 0, y: 0, w: 10, h: 10 };
    expect(iou(a, a)).toBeCloseTo(1);
    expect(iou(a, { x: 20, y: 0, w: 10, h: 10 })).toBe(0);
    expect(iou(a, { x: 5, y: 0, w: 10, h: 10 })).toBeCloseTo(50 / 150);
  });
  test("leere Rechtecke ergeben 0", () => {
    expect(iou({ x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0, w: 0, h: 0 })).toBe(0);
  });
});

describe("mergeSuggestions", () => {
  test("Duplikat: Vektor gewinnt, Konfidenz steigt leicht", () => {
    const v = sug(10, 10, 100, 9, "vector", 0.9);
    const r = sug(10.5, 10.2, 99, 9, "raster", 0.6);
    const out = mergeSuggestions([v], [r]);
    expect(out).toHaveLength(1);
    expect(out[0]?.source).toBe("vector");
    expect(out[0]?.confidence).toBeGreaterThan(0.9);
    expect(out[0]?.confidence).toBeLessThanOrEqual(1);
  });
  test("verschiedene Felder bleiben, andere Seite zählt nicht als Duplikat", () => {
    const out = mergeSuggestions(
      [sug(10, 10, 100, 9, "vector")],
      [sug(10, 40, 100, 9, "raster"), sug(10, 10, 100, 9, "raster", 0.7, 1)],
    );
    expect(out).toHaveLength(3);
  });
  test("Duplikate im selben Pfad: höhere Konfidenz gewinnt", () => {
    const out = mergeSuggestions(
      [],
      [sug(0, 0, 50, 9, "raster", 0.4), sug(0, 0, 50, 9, "raster", 0.7)],
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.confidence).toBe(0.7);
  });
  test("Eingaben werden nicht verändert", () => {
    const v = sug(0, 0, 50, 9, "vector", 0.9);
    mergeSuggestions([v], [sug(0, 0, 50, 9, "raster")]);
    expect(v.confidence).toBe(0.9);
  });
});

describe("orderFields", () => {
  const f = (x: number, y: number, pageIndex = 0) => ({
    pageIndex,
    rect: { x, y, w: 10, h: 5 },
    id: `${x},${y}`,
  });
  test("oben nach unten, links nach rechts, 3-mm-Toleranz bildet eine Zeile", () => {
    const out = orderFields([f(100, 10), f(10, 12.5), f(10, 30), f(50, 10)]);
    expect(out.map((o) => o.id)).toEqual(["10,12.5", "50,10", "100,10", "10,30"]);
  });
  test("außerhalb der Toleranz entscheidet y", () => {
    const out = orderFields([f(10, 14), f(100, 10)]);
    expect(out.map((o) => o.id)).toEqual(["100,10", "10,14"]);
  });
  test("Seiten getrennt und aufsteigend", () => {
    const out = orderFields([f(0, 0, 1), f(0, 50, 0), f(0, 0, 0)]);
    expect(out.map((o) => [o.pageIndex, o.rect.y])).toEqual([
      [0, 0],
      [0, 50],
      [1, 0],
    ]);
  });
  test("gibt eine Kopie zurück", () => {
    const input = [f(5, 5), f(0, 0)];
    const out = orderFields(input);
    expect(out).not.toBe(input);
    expect(input[0]?.id).toBe("5,5");
  });
});
