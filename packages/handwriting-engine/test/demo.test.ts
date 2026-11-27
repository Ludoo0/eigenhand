import { describe, expect, test } from "bun:test";
import { GlyphLibrary } from "@gng/ink-core";
import { createDemoLibrary } from "../src/demo.ts";
import { getTemplateSet } from "../src/templates.ts";

const find = (lib: GlyphLibrary, key: string) => lib.glyphs.find((g) => g.key === key);

describe("createDemoLibrary", () => {
  test("ist schema-gültig", () => {
    const res = GlyphLibrary.safeParse(createDemoLibrary(1));
    expect(res.success).toBe(true);
  });

  test("enthält alle Basis-Zeichen mit der geforderten Variantenzahl", () => {
    const lib = createDemoLibrary(2, { variants: 4 });
    for (const f of getTemplateSet("basis").fields) {
      const g = find(lib, f.text);
      expect(g?.kind).toBe("char");
      expect(g?.variants.length).toBe(4);
    }
  });

  test("Ligaturen enthalten en, er, ch, ei, sch und lassen sich abschalten", () => {
    const lib = createDemoLibrary(3);
    for (const k of ["en", "er", "ch", "ei", "sch"]) expect(find(lib, k)?.kind).toBe("ligature");
    expect(
      createDemoLibrary(3, { ligatures: false }).glyphs.some((g) => g.kind === "ligature"),
    ).toBe(false);
  });

  test("deterministisch pro Seed, anderer Seed ändert Punkte", () => {
    expect(createDemoLibrary(7)).toEqual(createDemoLibrary(7));
    const a = find(createDemoLibrary(7), "a")?.variants[0]?.strokes[0]?.points[3];
    const b = find(createDemoLibrary(8), "a")?.variants[0]?.strokes[0]?.points[3];
    expect(a).not.toEqual(b);
  });

  test("Punkte: t monoton, kein Druck; bbox links bei 0", () => {
    const lib = createDemoLibrary(5);
    for (const g of lib.glyphs)
      for (const v of g.variants) {
        expect(v.bbox.x).toBe(0);
        for (const s of v.strokes)
          s.points.forEach((p, i) => {
            expect(p.p).toBeUndefined();
            if (i > 0) expect(p.t).toBeGreaterThan(s.points[i - 1]?.t ?? 0);
          });
      }
  });

  test("x-Höhen-Buchstaben liegen zwischen y = -1 und 0", () => {
    const lib = createDemoLibrary(9);
    for (const c of "acemnorsuvwxz") {
      for (const v of find(lib, c)?.variants ?? []) {
        expect(Math.abs(v.bbox.y + 1)).toBeLessThanOrEqual(0.15);
        expect(Math.abs(v.bbox.y + v.bbox.h)).toBeLessThanOrEqual(0.15);
      }
    }
  });

  test("g reicht unter die Grundlinie", () => {
    for (const v of find(createDemoLibrary(9), "g")?.variants ?? [])
      expect(v.bbox.y + v.bbox.h).toBeGreaterThan(0.4);
  });

  test("läuft unter 50 ms", () => {
    createDemoLibrary(1);
    const t0 = performance.now();
    createDemoLibrary(2);
    expect(performance.now() - t0).toBeLessThan(50);
  });
});
