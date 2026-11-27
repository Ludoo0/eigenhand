import { expect, test } from "bun:test";
import { finalizePressure, hasNoPressure } from "./pressure.ts";

const pt = (p: number, i = 0) => ({ x: i, y: 0, t: i, p });

test("constant pressure except final 0 means no pressure", () => {
  expect(hasNoPressure([0.5, 0.5, 0.5, 0])).toBe(true);
  expect(hasNoPressure([0.5, 0.5, 0.5])).toBe(true);
  expect(hasNoPressure([0.2, 0.5, 0.7, 0])).toBe(false);
});

test("finalizePressure omits p for pressureless strokes", () => {
  const out = finalizePressure([pt(0.5), pt(0.5, 1), pt(0, 2)]);
  expect(out.every((p) => !("p" in p))).toBe(true);
});

test("finalizePressure keeps and clamps real pressure", () => {
  const out = finalizePressure([pt(0.2), pt(0.9, 1), pt(1.4, 2)]);
  expect(out.map((p) => p.p)).toEqual([0.2, 0.9, 1]);
});
