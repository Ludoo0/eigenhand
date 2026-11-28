import { describe, expect, test } from "bun:test";
import { nearest, SNAP_TOLERANCE_MM, snapMove, snapPoint, snapTargets } from "./snap.ts";

const targets = snapTargets({
  lines: [{ y: 50, x1: 20, x2: 120 }],
  boxes: [{ x: 100, y: 80, w: 30, h: 10 }],
});

describe("Snap (2 mm)", () => {
  test("Kandidaten aus Linien und Kästchen", () => {
    expect(targets.ys).toEqual([50, 80, 90]);
    expect(targets.xs).toEqual([20, 100, 120, 130]);
    expect(snapTargets(undefined)).toEqual({ xs: [], ys: [] });
  });
  test("nearest respektiert die Toleranz", () => {
    expect(SNAP_TOLERANCE_MM).toBe(2);
    expect(nearest(51.9, [50])).toBe(50);
    expect(nearest(52.1, [50])).toBeNull();
    expect(nearest(10, [])).toBeNull();
  });
  test("Verschieben: Unterkante rastet auf Linie", () => {
    const r = snapMove({ x: 30, y: 40, w: 40, h: 8.5 }, targets, true);
    expect(r.y + r.h).toBeCloseTo(50, 6);
    expect(r.x).toBe(30);
  });
  test("Verschieben: nächste Kante gewinnt", () => {
    const r = snapMove({ x: 98.8, y: 0, w: 20.5, h: 5 }, targets, true);
    // rechte Kante (119,3 -> 120, Versatz 0,7) liegt näher als die linke (98,8 -> 100, 1,2)
    expect(r.x + r.w).toBeCloseTo(120, 6);
  });
  test("ausgeschaltet verändert nichts (Alt / zwei Finger)", () => {
    const r = { x: 30, y: 40, w: 40, h: 8.5 };
    expect(snapMove(r, targets, false)).toBe(r);
    const p = { x: 101, y: 51 };
    expect(snapPoint(p, targets, false)).toBe(p);
    expect(snapPoint(p, targets, true)).toEqual({ x: 100, y: 50 });
  });
  test("außerhalb der Toleranz unverändert", () => {
    expect(snapPoint({ x: 60, y: 65 }, targets, true)).toEqual({ x: 60, y: 65 });
  });
});
