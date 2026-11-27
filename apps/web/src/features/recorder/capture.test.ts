import { expect, test } from "bun:test";
import {
  DoubleTapDetector,
  pxToMm,
  type Sample,
  StrokeCapture,
  sampleFromPointer,
} from "./capture.ts";

const s = (x: number, ts: number, pressure = 0.5): Sample => ({
  x,
  y: 0,
  ts,
  pressure,
  tiltX: 0,
  tiltY: 0,
});

test("px to mm uses the calibration", () => {
  expect(pxToMm(100, 0.2)).toBe(20);
  const sm = sampleFromPointer(
    { clientX: 150, clientY: 60, timeStamp: 5, pressure: 0.5, tiltX: 0, tiltY: 0 },
    { left: 50, top: 10 },
    0.25,
  );
  expect(sm.x).toBe(25);
  expect(sm.y).toBe(12.5);
});

test("timestamps are relative and monotone, duplicates allowed", () => {
  const c = new StrokeCapture("pen", 1, s(0, 1000));
  c.addMoves([s(1, 1010), s(2, 1005), s(3, 1005), s(4, 1020)]);
  const t = c.toStroke().points.map((p) => p.t);
  expect(t).toEqual([0, 10, 10, 10, 20]);
});

test("pointerup before last point is discarded", () => {
  const c = new StrokeCapture("pen", 1, s(0, 1000));
  c.addMoves([s(1, 1030)]);
  expect(c.addUp(s(2, 1002))).toBe(false);
  expect(c.length).toBe(2);
  expect(c.addUp(s(2, 1030))).toBe(true);
  expect(c.length).toBe(3);
});

test("constant pressure strokes lose p", () => {
  const c = new StrokeCapture("pen", 1, s(0, 0));
  c.addMoves([s(1, 5), s(2, 10)]);
  c.addUp(s(2, 12, 0));
  expect(c.toStroke().points.some((p) => p.p !== undefined)).toBe(false);
});

test("double tap detection", () => {
  const d = new DoubleTapDetector();
  expect(d.tap(0, 10, 10)).toBe(false);
  expect(d.tap(200, 12, 11)).toBe(true);
  expect(d.tap(300, 10, 10)).toBe(false);
  expect(d.tap(900, 10, 10)).toBe(false);
});
