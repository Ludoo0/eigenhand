import { describe, expect, test } from "bun:test";
import {
  findTemplateField,
  getTemplateSet,
  TEMPLATE_SETS,
  templateFieldsForPhase,
  toSampleGuide,
} from "../src/templates.ts";

describe("Vorlagen-Sets (Spec 02 §2)", () => {
  test("Schlüssel sind eindeutig und Glyph-Keys passen ins Schema (≤ 8 Zeichen)", () => {
    const keys = TEMPLATE_SETS.flatMap((s) => s.fields.map((f) => f.key));
    expect(new Set(keys).size).toBe(keys.length);
    for (const s of TEMPLATE_SETS)
      for (const f of s.fields)
        if (f.glyphKind !== null) expect([...f.text].length).toBeLessThanOrEqual(8);
  });

  test("Basis-Set: Buchstaben, Umlaute, Ziffern (5 Varianten), Satzzeichen", () => {
    const basis = getTemplateSet("basis");
    const texts = basis.fields.map((f) => f.text);
    for (const c of [..."azAZäöüßÄÖÜ09.,;:!?-–()\"„“'/"]) expect(texts).toContain(c);
    expect(basis.fields).toHaveLength(26 * 2 + 7 + 10 + 15);
    expect(findTemplateField("basis.a")?.variants).toBe(4);
    expect(findTemplateField("basis.7")?.variants).toBe(5);
    expect(findTemplateField("basis.7")?.minVariants).toBe(3);
  });

  test("Verbindungen, Sätze und Mathe", () => {
    expect(getTemplateSet("verbindungen").fields.length).toBeGreaterThanOrEqual(40);
    expect(findTemplateField("verbindungen.sch")?.glyphKind).toBe("ligature");
    const saetze = getTemplateSet("saetze").fields;
    expect(saetze).toHaveLength(8);
    expect(saetze[0]?.key).toBe("saetze.01");
    expect(saetze.every((f) => f.glyphKind === null && f.variants === 1)).toBe(true);
    expect(getTemplateSet("mathe").phase).toBe(2);
    expect(templateFieldsForPhase(1).some((f) => f.set === "mathe")).toBe(false);
    expect(templateFieldsForPhase(2).some((f) => f.text === "≤")).toBe(true);
  });

  test("Englische Sätze und weitere Zeichen sind optional (ADR-0027)", () => {
    const en = getTemplateSet("saetze_en");
    expect(en.required).toBe(false);
    expect(en.fields).toHaveLength(8);
    expect(en.fields.every((f) => f.glyphKind === null && /^[\x20-\x7e]+$/.test(f.text))).toBe(
      true,
    );
    const extra = getTemplateSet("zeichen");
    expect(extra.required).toBe(false);
    expect(extra.fields.map((f) => f.text)).toEqual(["$", "£", "&", "@", "#"]);
    // Jedes Zeichen gehört zu genau einem Set mit `char`-Glyphen (Ziffern stehen bewusst doppelt in Mathe).
    const basis = new Set(getTemplateSet("basis").fields.map((f) => f.text));
    expect(extra.fields.some((f) => basis.has(f.text))).toBe(false);
  });

  test("Hilfslinien liegen im Feld und sind geordnet; Basis-Feld 24 × 24 mm, x-Höhe 4 mm", () => {
    for (const s of TEMPLATE_SETS)
      for (const f of s.fields) {
        const g = f.guides;
        expect(0 < g.ascenderY && g.ascenderY < g.xHeightY).toBe(true);
        expect(g.xHeightY < g.baselineY && g.baselineY < g.descenderY).toBe(true);
        expect(g.descenderY).toBeLessThan(f.heightMm);
      }
    const a = findTemplateField("basis.a");
    if (!a) throw new Error("basis.a fehlt");
    expect(toSampleGuide(a)).toEqual({ widthMm: 24, heightMm: 24, baselineMm: 16, xHeightMm: 4 });
  });
});
