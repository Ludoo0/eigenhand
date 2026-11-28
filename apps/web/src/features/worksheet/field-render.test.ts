import { describe, expect, test } from "bun:test";
import { type Field, MIN_FIELD_X_HEIGHT_MM } from "@gng/api-contract";
import { createLocalDemoLibrary } from "../editor/engine.ts";
import { guessKind } from "./field-kind.ts";
import {
  type FieldRenderInput,
  overflowMap,
  renderFields,
  suggestEnlarged,
  suggestShrink,
} from "./field-render.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const field = (n: number, over: Partial<Field> = {}): Field => ({
  id: id(n),
  worksheetId: id(99),
  pageIndex: 0,
  kind: "line",
  rect: { x: 20, y: 20 + n * 20, w: 60, h: 10 },
  linePitchMm: null,
  source: "manual",
  status: "confirmed",
  confidence: null,
  orderIndex: n,
  ...over,
});
const lib = createLocalDemoLibrary(1);
const input = (
  fields: Field[],
  texts: Record<string, string>,
  options: FieldRenderInput["options"] = {},
): FieldRenderInput => ({
  fields,
  texts,
  options,
  library: lib,
  pageSize: { widthMm: 210, heightMm: 297 },
  seed: 7,
  pen: { color: "#1E3A8A", widthMm: 0.5 },
});

const LONG = "Dies ist ein sehr langer Text, der niemals in diese kleine Zeile passt. ".repeat(3);

describe("renderFields (Engine 0.3.0)", () => {
  test("Text im Feld ergibt Striche, kein Überlauf", () => {
    const out = renderFields(input([field(0)], { [id(0)]: "Paris" }));
    expect(out.ink.pages[0]?.strokes.length).toBeGreaterThan(0);
    expect(out.overflows).toEqual({});
  });

  test("zu langer Text meldet Überlauf je Feld-ID", () => {
    const out = renderFields(input([field(0), field(1)], { [id(0)]: "kurz", [id(1)]: LONG }));
    expect(Object.keys(out.overflows)).toEqual([id(1)]);
    expect(out.overflows[id(1)]?.overflowChars).toBeGreaterThan(0);
  });

  test("deterministisch bei gleichem Seed", () => {
    const f = [field(0)];
    const a = renderFields(input(f, { [id(0)]: "Hallo Welt" }));
    const b = renderFields(input(f, { [id(0)]: "Hallo Welt" }));
    expect(JSON.stringify(a.ink.pages)).toBe(JSON.stringify(b.ink.pages));
  });

  test("fieldOptions.xHeightMm ändert nur dieses Feld", () => {
    const f = [field(0), field(1)];
    const texts = { [id(0)]: "Hallo", [id(1)]: "Welt" };
    const base = renderFields(input(f, texts));
    const small = renderFields(input(f, texts, { [id(1)]: { xHeightMm: 2.4 } }));
    expect(JSON.stringify(small.ink.pages[0]?.strokes)).not.toBe(
      JSON.stringify(base.ink.pages[0]?.strokes),
    );
  });

  test("suggestShrink: passende x-Höhe oder null", () => {
    const f = field(0, { rect: { x: 20, y: 20, w: 40, h: 10 } });
    const inp = input([f], { [f.id]: "Dies ist ein recht langer Satz" });
    const s = suggestShrink(inp, f);
    if (s !== null) {
      expect(s).toBeGreaterThanOrEqual(MIN_FIELD_X_HEIGHT_MM);
      const again = renderFields(input([f], inp.texts, { [f.id]: { xHeightMm: s } }));
      expect(again.overflows[f.id]).toBeUndefined();
    }
    expect(suggestShrink(input([f], { [f.id]: "x".repeat(600) }), f)).toBeNull();
    expect(suggestShrink(input([f], {}), f)).toBeNull();
  });

  test("suggestEnlarged bleibt auf der Seite und wächst", () => {
    const f = field(0, { rect: { x: 20, y: 20, w: 40, h: 10 } });
    const est = suggestEnlarged(input([f], { [f.id]: LONG }), f, 210, 297);
    expect(est).not.toBeNull();
    expect((est?.rect.x ?? 0) + (est?.rect.w ?? 0)).toBeLessThanOrEqual(210);
    expect(est?.rect.w).toBeGreaterThanOrEqual(40);
    expect(suggestEnlarged(input([f], {}), f, 210, 297)).toBeNull();
  });
});

describe("Hilfsfunktionen", () => {
  test("overflowMap", () => {
    expect(overflowMap([{ fieldId: id(1), overflowChars: 5, canShrink: true }])).toEqual({
      [id(1)]: { overflowChars: 5, canShrink: true, spans: [] },
    });
  });
  test("guessKind", () => {
    expect(guessKind({ w: 80, h: 8 })).toBe("line");
    expect(guessKind({ w: 10, h: 10 })).toBe("box");
    expect(guessKind({ w: 100, h: 50 })).toBe("free");
  });
});
