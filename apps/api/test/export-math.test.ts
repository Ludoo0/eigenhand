import { describe, expect, test } from "bun:test";
import { DEFAULT_RENDER_PARAMS } from "@gng/api-contract";
import { createDemoLibrary, type ProfileMetrics } from "@gng/handwriting-engine";
import type { GlyphLibrary } from "@gng/ink-core";
import {
  buildEngineParams,
  type ExportInput,
  renderInk,
  toExportWarnings,
} from "../src/services/export-pipeline.ts";

const A4 = { widthMm: 210, heightMm: 297 };
const base = (source: string): ExportInput => ({
  title: "Mathe",
  source,
  seed: 5,
  pen: { color: "#1E3A8A", width: "medium" },
  renderParams: DEFAULT_RENDER_PARAMS,
  pages: [{ format: A4, background: { kind: "paper", paper: { kind: "blank" } } }],
  library: createDemoLibrary(7),
  requestedFormat: "pdf",
  goodnotesEnabled: true,
});

describe("Export: Mathe", () => {
  test("Bruch und rechnen-Block erzeugen Striche ohne Text-Fallback", async () => {
    const src = [
      String.raw`Es gilt $\frac{1}{2}$ gleich 0,5.`,
      "",
      "```rechnen",
      "  345",
      "+ 128",
      "```",
      "",
    ].join("\n");
    const r = await renderInk(base(src));
    expect(r.ink.pages[0]?.strokes.length).toBeGreaterThan(0);
    expect(toExportWarnings(r.warnings).filter((w) => w.code === "math_unsupported")).toEqual([]);
    expect(r.warnings.some((w) => w.code === "unsupported_tex")).toBe(false);
  });

  test("unsupported_tex wird auf math_unsupported abgebildet", () => {
    const out = toExportWarnings([{ code: "unsupported_tex", message: "x" }]);
    expect(out).toEqual([{ code: "math_unsupported", message: "x", pageIndex: null }]);
  });
});

describe("Export: Profil-Metriken", () => {
  const profile: ProfileMetrics = {
    wordSpacingMm: { mean: 4, sigma: 0.5 },
    lineDriftMm: 1,
    speedMmPerS: null,
    meanStrokeWidthMm: 0.42,
    sentencesUsed: 3,
    sentencesTotal: 3,
  };
  const withProfile = (): ExportInput => {
    const i = base("Hallo Welt");
    return {
      ...i,
      library: { ...i.library, metrics: { ...i.library.metrics, profile } } as GlyphLibrary,
    };
  };

  test("ohne profile bleibt alles beim Alten", () => {
    const p = buildEngineParams(base("x"));
    expect(p.wordSpacingMm).toBeUndefined();
    expect(p.lineDriftMm).toBeUndefined();
    expect(p.pen?.widthMm).toBe(0.5);
  });

  test("mit profile: Metriken wirken, Regler haben Vorrang", () => {
    const i = withProfile();
    const p = buildEngineParams(i);
    expect(p.wordSpacingMm?.mean).toBe(4);
    expect(p.lineDriftMm).toBe(1);
    expect(p.pen?.widthMm).toBe(0.42);
    const q = buildEngineParams({
      ...i,
      renderParams: { ...DEFAULT_RENDER_PARAMS, spacingScale: 1.5, neatness: 0.9 },
    });
    expect(q.wordSpacingMm?.mean).toBe(6);
    expect(q.neatness).toBe(0.9);
  });

  test("Wortabstand-Regler ändert das Ergebnis", async () => {
    const a = await renderInk(base("Das ist ein langer Satz mit vielen Wörtern."));
    const b = await renderInk({
      ...base("Das ist ein langer Satz mit vielen Wörtern."),
      renderParams: { ...DEFAULT_RENDER_PARAMS, spacingScale: 1.8 },
    });
    expect(JSON.stringify(a.ink.pages)).not.toBe(JSON.stringify(b.ink.pages));
  });
});
