import { describe, expect, test } from "bun:test";
import {
  createRng,
  deriveSeed,
  goodnotesToMm,
  InkDocument,
  mmToGoodnotes,
  mmToPt,
  PAGE_SIZES,
  roundMm,
} from "../src/index.ts";

describe("units", () => {
  test("A4 in PDF points", () => {
    expect(mmToPt(PAGE_SIZES.A4.widthMm)).toBeCloseTo(595.28, 2);
    expect(mmToPt(PAGE_SIZES.A4.heightMm)).toBeCloseTo(841.89, 2);
  });

  test("goodnotes round trip", () => {
    expect(goodnotesToMm(mmToGoodnotes(123.45))).toBeCloseTo(123.45, 9);
  });

  test("roundMm", () => {
    expect(roundMm(1.23456)).toBe(1.23);
  });
});

describe("rng", () => {
  test("same seed → same sequence", () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 100 }, () => a.next());
    const seqB = Array.from({ length: 100 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  test("different seeds differ", () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });

  test("values in [0,1) and roughly uniform", () => {
    const r = createRng(7);
    let sum = 0;
    for (let i = 0; i < 10_000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 10_000).toBeCloseTo(0.5, 1);
  });

  test("fork is independent of parent consumption", () => {
    const p1 = createRng(9);
    const p2 = createRng(9);
    p2.next();
    p2.next();
    expect(p1.fork("block-3").next()).toBe(p2.fork("block-3").next());
  });

  test("deriveSeed is stable", () => {
    expect(deriveSeed(42, "block-1")).toBe(deriveSeed(42, "block-1"));
    expect(deriveSeed(42, "block-1")).not.toBe(deriveSeed(42, "block-2"));
  });
});

describe("schema", () => {
  test("parses a minimal InkDocument", () => {
    const doc = InkDocument.parse({
      formatVersion: 1,
      id: "6f1c1b5e-1d1a-4c1e-9a3b-2f6b9d0c1a11",
      title: "Test",
      pen: { color: "#1E3A8A", widthMm: 0.5 },
      provenance: {
        engineVersion: "0.0.0",
        libraryId: "0b0e5d7c-3a52-4b1f-8f1e-5e7f0f6d2c22",
        seed: 1,
        generatedAt: "2026-11-27T10:00:00Z",
      },
      pages: [
        {
          id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c33",
          widthMm: 210,
          heightMm: 297,
          background: { kind: "paper", paper: { kind: "squared" } },
          strokes: [{ points: [{ x: 10, y: 10, t: 0, p: 0.5 }] }],
        },
      ],
    });
    const bg = doc.pages[0]?.background;
    expect(bg?.kind === "paper" && bg.paper.kind === "squared" && bg.paper.cellMm).toBe(5);
  });
});
