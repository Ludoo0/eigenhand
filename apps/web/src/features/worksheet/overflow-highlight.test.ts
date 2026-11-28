import { describe, expect, test } from "bun:test";
import type { Field } from "@gng/api-contract";
import { problemMessage } from "@/lib/problem-messages";
import { createLocalDemoLibrary } from "../editor/engine.ts";
import {
  type HighlightRegion,
  highlightSegments,
  withMarkdownRegions,
  withOverflowRegions,
} from "../editor/math-regions.ts";
import { imageWidthFor } from "./api.ts";
import { renderFields } from "./field-render.ts";

describe("Überlauf-Markierung im Text", () => {
  test("Segmente: Überlauf rot, überlappende Markdown-/Mathe-Bereiche entfallen", () => {
    const text = "abcdefghij";
    const base: HighlightRegion[] = withMarkdownRegions([], [{ start: 6, end: 9 }]);
    const regions = withOverflowRegions(base, [{ start: 5, end: 10 }]);
    const segs = highlightSegments(text, regions);
    expect(segs).toEqual([
      { text: "abcde", kind: null },
      { text: "fghij", kind: "overflow" },
    ]);
  });
  test("Spans werden zusammengefasst, ohne Spans bleibt alles", () => {
    const regions = withOverflowRegions(
      [],
      [
        { start: 2, end: 4 },
        { start: 3, end: 6 },
        { start: 8, end: 8 },
      ],
    );
    expect(regions.map((r) => [r.start, r.end])).toEqual([[2, 6]]);
    expect(
      withOverflowRegions([{ start: 0, end: 1, kind: "markdown", colons: [] }], []),
    ).toHaveLength(1);
  });
  test("Engine liefert Spans für ein überlaufendes Feld", () => {
    const f: Field = {
      id: "00000000-0000-4000-8000-000000000001",
      worksheetId: "00000000-0000-4000-8000-000000000099",
      pageIndex: 0,
      kind: "line",
      rect: { x: 20, y: 20, w: 40, h: 10 },
      linePitchMm: null,
      source: "manual",
      status: "confirmed",
      confidence: null,
      orderIndex: 0,
    };
    const text = "Dies ist ein sehr langer Text der nicht in die Zeile passt".repeat(2);
    const out = renderFields({
      fields: [f],
      texts: { [f.id]: text },
      options: {},
      library: createLocalDemoLibrary(1),
      pageSize: { widthMm: 210, heightMm: 297 },
      seed: 1,
      pen: { color: "#000", widthMm: 0.5 },
    });
    const o = out.overflows[f.id];
    expect(o).toBeDefined();
    expect(o?.spans.length).toBeGreaterThan(0);
    expect(o?.spans.every((s) => s.start >= 0 && s.end <= text.length)).toBe(true);
  });
});

describe("Sonstiges", () => {
  test("Bildbreiten passen zu den Server-Stufen 512/1024/2048", () => {
    expect([100, 600, 900, 1500].map((w) => imageWidthFor(w, 1))).toEqual([512, 1024, 1024, 2048]);
    expect(imageWidthFor(900, 2)).toBe(2048);
  });
  test("worksheet.busy hat eine deutsche Meldung", () => {
    const msg = problemMessage({ status: 409, code: "worksheet.busy", title: "x" } as never);
    expect(msg).toContain("wird gerade analysiert");
  });
});
