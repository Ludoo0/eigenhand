import { describe, expect, test } from "bun:test";
import {
  type Corners,
  clampRect,
  defaultCorners,
  fromNormalized,
  isValidQuad,
  loupePlacement,
  loupeSourceRect,
  mmToPx,
  pxPerMm,
  pxToMm,
  rectFromPoints,
  rectMmToPx,
  resizeRect,
  toNormalized,
} from "./geometry.ts";

describe("mm <-> px", () => {
  test("Skalierung und Rückrechnung", () => {
    const s = pxPerMm(630, 210);
    expect(s).toBe(3);
    expect(mmToPx(10, s)).toBe(30);
    expect(pxToMm(mmToPx(12.5, s), s)).toBeCloseTo(12.5, 9);
    expect(rectMmToPx({ x: 1, y: 2, w: 3, h: 4 }, 2)).toEqual({ x: 2, y: 4, w: 6, h: 8 });
  });
  test("normierte Koordinaten sind von der Anzeigebreite unabhängig", () => {
    const a = toNormalized({ x: 150, y: 200 }, { width: 300, height: 400 });
    const b = toNormalized({ x: 300, y: 400 }, { width: 600, height: 800 });
    expect(a).toEqual({ x: 0.5, y: 0.5 });
    expect(b).toEqual(a);
    expect(fromNormalized(a, { width: 600, height: 800 })).toEqual({ x: 300, y: 400 });
    expect(toNormalized({ x: -5, y: 999 }, { width: 100, height: 100 })).toEqual({ x: 0, y: 1 });
  });
});

describe("Rechtecke", () => {
  test("rectFromPoints in beide Richtungen", () => {
    expect(rectFromPoints({ x: 10, y: 20 }, { x: 4, y: 30 })).toEqual({ x: 4, y: 20, w: 6, h: 10 });
  });
  test("resizeRect hält die gegenüberliegende Ecke und die Mindestgröße", () => {
    const r = { x: 10, y: 10, w: 20, h: 10 };
    expect(resizeRect(r, "se", { x: 50, y: 40 })).toEqual({ x: 10, y: 10, w: 40, h: 30 });
    expect(resizeRect(r, "nw", { x: 0, y: 0 })).toEqual({ x: 0, y: 0, w: 30, h: 20 });
    const tiny = resizeRect(r, "nw", { x: 29, y: 19 });
    expect(tiny.w).toBe(3);
    expect(tiny.x + tiny.w).toBe(30);
    expect(tiny.y + tiny.h).toBe(20);
  });
  test("clampRect hält das Feld auf der Seite", () => {
    expect(clampRect({ x: -5, y: 290, w: 20, h: 20 }, 210, 297)).toEqual({
      x: 0,
      y: 277,
      w: 20,
      h: 20,
    });
  });
});

describe("Entzerr-Ecken", () => {
  test("Standardecken sind ein gültiges Viereck", () => {
    expect(isValidQuad(defaultCorners())).toBe(true);
  });
  test("Gekreuzt oder zu klein ist ungültig", () => {
    const [a, b, c, d] = defaultCorners();
    expect(isValidQuad([a, c, b, d] as Corners)).toBe(false);
    expect(isValidQuad(defaultCorners(0.45))).toBe(false);
  });
  test("Lupe: Quellquadrat bleibt im Bild, Platzierung weicht Rändern aus", () => {
    const r = loupeSourceRect({ x: 0, y: 0 }, { width: 2000, height: 3000 }, 120, 3);
    expect(r).toEqual({ sx: 0, sy: 0, sw: 40, sh: 40 });
    const m = loupeSourceRect({ x: 1, y: 1 }, { width: 2000, height: 3000 }, 120, 3);
    expect(m.sx + m.sw).toBe(2000);
    expect(m.sy + m.sh).toBe(3000);
    expect(loupePlacement({ x: 200, y: 200 }, { width: 400, height: 500 }, 120)).toEqual({
      x: 52,
      y: 52,
    });
    const edge = loupePlacement({ x: 10, y: 10 }, { width: 400, height: 500 }, 120);
    expect(edge.x).toBeGreaterThan(10);
    expect(edge.y).toBeGreaterThan(10);
  });
});
