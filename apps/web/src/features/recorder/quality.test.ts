import { expect, test } from "bun:test";
import type { Stroke } from "@gng/ink-core";
import { checkQuality, inkLengthMm } from "./quality.ts";

const field = { widthMm: 24, heightMm: 24 };
const line = (x0: number, x1: number, y = 10): Stroke => ({
  points: [
    { x: x0, y, t: 0 },
    { x: (x0 + x1) / 2, y, t: 5 },
    { x: x1, y, t: 10 },
  ],
});

test("ink length", () => {
  expect(inkLengthMm([line(0, 10)])).toBeCloseTo(10);
});

test("less than 3 mm is not captured", () => {
  expect(checkQuality([], field).captured).toBe(false);
  const q = checkQuality([line(5, 7)], field);
  expect(q.captured).toBe(false);
  expect(q.notes).toContain("too_little_ink");
  expect(checkQuality([line(5, 9)], field).captured).toBe(true);
});

test("more than 20 percent outside gives a hint but stays captured", () => {
  const q = checkQuality([line(10, 40)], field);
  expect(q.captured).toBe(true);
  expect(q.overflow).toBe(true);
  expect(checkQuality([line(2, 20)], field).overflow).toBe(false);
});
