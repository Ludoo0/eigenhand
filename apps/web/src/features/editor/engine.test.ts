import { describe, expect, test } from "bun:test";
import { GlyphLibrary } from "@gng/ink-core";
import { parse } from "@gng/markup";
import {
  createLocalDemoLibrary,
  detectOverflow,
  findMissingChars,
  getDemoLibrary,
  renderPreview,
} from "./engine.ts";

const lib = createLocalDemoLibrary(1);

describe("Demo-Bibliothek", () => {
  test("deterministisch und schemagültig", () => {
    expect(JSON.stringify(createLocalDemoLibrary(1))).toBe(
      JSON.stringify(createLocalDemoLibrary(1)),
    );
    expect(JSON.stringify(createLocalDemoLibrary(2))).not.toBe(JSON.stringify(lib));
    expect(() => GlyphLibrary.parse(lib)).not.toThrow();
    const keys = new Set(lib.glyphs.map((g) => g.key));
    for (const c of "az09.,äÖß") expect(keys.has(c)).toBe(true);
  });
  test("getDemoLibrary liefert Glyphen", () => {
    expect(getDemoLibrary(1).glyphs.length).toBeGreaterThan(20);
  });
});

describe("fehlende Glyphen", () => {
  test("Zeichen ohne Glyphe, ohne Leerzeichen, einmalig", () => {
    const ast = parse("Hallo Ω Welt Ω ∑\n\n$$x^2$$");
    expect(findMissingChars(ast, lib)).toEqual(["Ω", "∑"]);
  });
  test("Markup-Zeichen zählen nicht", () => {
    const ast = parse("# Titel\n\n- Punkt\n\na) Aufgabe");
    expect(findMissingChars(ast, lib)).toEqual([]);
  });
  test("Bibliothek ohne ä meldet ä", () => {
    const small = { ...lib, glyphs: lib.glyphs.filter((g) => g.key !== "ä") };
    expect(findMissingChars(parse("Bär ä"), small)).toEqual(["ä"]);
  });
});

describe("Überlauf", () => {
  test("Warnung des Parsers", () => {
    const ink = renderPreview({
      source: "x",
      library: lib,
      paper: { kind: "blank" },
      size: { widthMm: 210, heightMm: 297 },
      seed: 1,
      pen: { color: "#1E3A8A", widthMm: 0.5 },
    }).ink;
    expect(detectOverflow({ warnings: [{ code: "overflow", message: "" }] }, ink)).toBe(true);
    expect(detectOverflow({ warnings: [] }, ink)).toBe(false);
  });
});

describe("Renderzeit", () => {
  test("misst parse + layout (nur Stub, solange die Engine leere Seiten liefert)", () => {
    const source = Array.from(
      { length: 40 },
      (_, i) => `Zeile ${i} mit etwas Text zum Messen.`,
    ).join("\n");
    const run = () =>
      renderPreview({
        source,
        library: lib,
        paper: { kind: "ruled", lineatur: "adult", marginMm: 0 },
        size: { widthMm: 210, heightMm: 297 },
        seed: 42,
        pen: { color: "#1E3A8A", widthMm: 0.5 },
      });
    run();
    const times = Array.from({ length: 5 }, () => run().renderMs).sort((a, b) => a - b);
    const out = run();
    const strokes = out.ink.pages.reduce((n, p) => n + p.strokes.length, 0);
    console.log(
      `[bench] median ${times[2]?.toFixed(2)} ms, ${out.ink.pages.length} Seite(n), ${strokes} Striche`,
    );
    expect(out.ink.pages.length).toBeGreaterThan(0);
  });
});
