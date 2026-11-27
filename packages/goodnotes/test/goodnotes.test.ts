import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PAGE_SIZES } from "@gng/ink-core";
import { renderPaperPdf } from "@gng/paper";
import {
  ballpointToPoints,
  decodeAppleLz4,
  decodeBallpoint,
  encodeAppleLz4,
  encodeBallpoint,
  nextId,
  pointsToBallpoint,
  readGoodnotes,
  validateGoodnotes,
  visibleStrokesMm,
  writeGoodnotes,
} from "../src/index.ts";

describe("lz4 (apple framing)", () => {
  const roundtrip = (data: Uint8Array) =>
    expect(decodeAppleLz4(encodeAppleLz4(data)).data).toEqual(data);

  test("empty, tiny, compressible, random", () => {
    roundtrip(new Uint8Array(0));
    roundtrip(Uint8Array.from([1, 2, 3]));
    roundtrip(new TextEncoder().encode("abcabcabcabcabcabcabcabcabcabcabcabcabcabc tpl tpl tpl"));
    const rnd = new Uint8Array(5000);
    for (let i = 0; i < rnd.length; i++) rnd[i] = (i * 2654435761) >>> 24;
    roundtrip(rnd);
  });

  test("multi-block > 32 KiB", () => {
    const big = new Uint8Array(100_000);
    for (let i = 0; i < big.length; i++) big[i] = i % 251;
    const enc = encodeAppleLz4(big);
    const { data, blocks } = decodeAppleLz4(enc);
    expect(data).toEqual(big);
    expect(blocks.length).toBe(4);
  });
});

describe("tpl ballpoint", () => {
  test("encode → decode", () => {
    const g = pointsToBallpoint(
      [
        { x: 10, y: 10 },
        { x: 20, y: 15 },
        { x: 30, y: 10 },
        { x: 40, y: 20 },
      ],
      1.04,
    );
    const back = decodeBallpoint(encodeBallpoint(g));
    expect(back.version).toBe(2);
    expect(back.commands).toEqual([0, 1, 1]);
    expect(back.width).toBeCloseTo(1.04, 5);
    expect(back.quads[1]?.p).toEqual({ x: 40, y: 20 });
  });

  test("single point becomes a tiny segment", () => {
    const g = pointsToBallpoint([{ x: 5, y: 5 }], 1);
    expect(g.quads.length).toBe(1);
    expect(ballpointToPoints(g).length).toBeGreaterThan(1);
  });
});

describe("ids", () => {
  test("notes id = page uuid + 1 with carry", () => {
    expect(nextId("5A4F2DBD-F05F-413F-9CEE-2F74F25F5882")).toBe(
      "5A4F2DBD-F05F-413F-9CEE-2F74F25F5883",
    );
    expect(nextId("DD8AC4CD-7E3A-41FD-A601-2AB07A5E1B5F")).toBe(
      "DD8AC4CD-7E3A-41FD-A601-2AB07A5E1B60",
    );
    expect(nextId("00000000-0000-0000-0000-0000FFFFFFFF")).toBe(
      "00000000-0000-0000-0000-000100000000",
    );
  });
});

describe("writer → reader", async () => {
  const pdf = await renderPaperPdf({ kind: "squared", cellMm: 5, marginMm: 10 }, PAGE_SIZES.A4);
  const circle = Array.from({ length: 200 }, (_, i) => ({
    x: 100 + Math.cos((i / 199) * 2 * Math.PI) * 20,
    y: 100 + Math.sin((i / 199) * 2 * Math.PI) * 20,
  }));
  const input = {
    title: "Test",
    backgrounds: { paper: { pdf, pageCount: 1 } },
    pages: [
      { ...PAGE_SIZES.A4, background: "paper", pdfPage: 1, strokes: [{ points: circle }] },
      { ...PAGE_SIZES.A4, background: "paper", pdfPage: 1, strokes: [] },
    ],
    pen: { color: "#1E3A8A", widthMm: 0.35 },
    seed: 42,
    now: Date.UTC(2026, 10, 27),
  };

  test("validates and keeps geometry within 0.3 mm", () => {
    const file = writeGoodnotes(input);
    const v = validateGoodnotes(file, { pages: 2, strokesPerPage: [1, 0] });
    expect(v.issues).toEqual([]);
    const doc = readGoodnotes(file);
    expect(doc.pages[0]?.layer?.width).toBeCloseTo(1091.35, 1);
    const [stroke] = visibleStrokesMm(doc.pages[0] as NonNullable<(typeof doc.pages)[0]>, 8);
    expect(stroke?.widthMm).toBeCloseTo(0.35, 4);
    for (const p of stroke?.points ?? []) {
      const r = Math.hypot(p.x - 100, p.y - 100);
      expect(Math.abs(r - 20)).toBeLessThan(0.3);
    }
  });

  test("deterministic for the same seed and time (REQ-EXP-072)", () => {
    expect(writeGoodnotes(input)).toEqual(writeGoodnotes(input));
  });
});

// Golden Files sind privat (ADR-0009) → nur lokal, wenn vorhanden
const goldenDir = process.env.GOLDEN_DIR ?? join(import.meta.dir, "../../../fixtures/private");
const goldens = existsSync(goldenDir)
  ? readdirSync(goldenDir).filter((f) => f.endsWith(".goodnotes"))
  : [];
describe.skipIf(goldens.length === 0)("golden files", () => {
  for (const name of goldens) {
    test(`reads ${name}`, async () => {
      const doc = readGoodnotes(
        new Uint8Array(await Bun.file(join(goldenDir, name)).arrayBuffer()),
      );
      expect(doc.schemaVersion).toBe(24);
      expect(doc.warnings).toEqual([]);
      expect(doc.pages.length).toBeGreaterThan(0);
      for (const p of doc.pages) expect(p.layer?.width).toBeGreaterThan(0);
    });
  }
});
