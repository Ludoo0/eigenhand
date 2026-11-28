import { describe, expect, test } from "bun:test";
import { DocumentLayout, emptyDocumentLayout, PatchDocumentBody } from "@gng/api-contract";
import {
  clampNumber,
  FIELDS,
  fieldId,
  fieldsFor,
  formatNumber,
  inheritedValue,
  layoutPatch,
  parseNumberInput,
  resetAll,
  setField,
  textHint,
} from "./layout-fields.ts";

const keys = (paper: Parameters<typeof fieldsFor>[1]) =>
  fieldsFor("text", paper).map((f) => f.def.key);

describe("Feldsichtbarkeit je Papiertyp", () => {
  test("leer und gepunktet: x-Höhe + Zeilenabstand", () => {
    expect(keys({ kind: "blank" })).toEqual(["xHeightMm", "lineSpacing"]);
    expect(keys({ kind: "dotted", pitchMm: 5 })).toEqual(["xHeightMm", "lineSpacing"]);
  });
  test("kariert: Kästchen + Zeilenschritt", () => {
    expect(keys({ kind: "squared", cellMm: 5, marginMm: 0 })).toEqual(["karoCells", "lineStep"]);
  });
  test("Lineatur: nur Zeilenschritt, mit Hinweis", () => {
    const p = { kind: "ruled", lineatur: "adult", marginMm: 0 } as const;
    expect(keys(p)).toEqual(["lineStep"]);
    expect(textHint(p)).toContain("Lineatur");
    expect(textHint({ kind: "blank" })).toBeNull();
  });
  test("andere Gruppen sind papierunabhängig vollständig", () => {
    expect(fieldsFor("margins", { kind: "blank" })).toHaveLength(5);
    expect(fieldsFor("spacing", { kind: "blank" })).toHaveLength(3);
    expect(fieldsFor("style", { kind: "blank" })).toHaveLength(3);
  });
  test("Engine-Liste nicht anwendbarer Felder macht Felder inaktiv", () => {
    const f = fieldsFor("margins", { kind: "blank" }, new Set(["margins.topMm"]));
    expect(f.find((x) => x.def.key === "topMm")?.disabled).toBe(true);
    expect(f.find((x) => x.def.key === "leftMm")?.disabled).toBe(false);
  });
  test("jedes Feld passt zum Vertragsschema", () => {
    for (const f of FIELDS) {
      const l = setField(
        emptyDocumentLayout(),
        f.group,
        f.key,
        f.kind === "bool" ? true : f.kind === "choice" ? 2 : f.min,
      );
      expect(DocumentLayout.safeParse(l).success).toBe(true);
    }
  });
});

describe("Reset-Semantik und Patch-Body", () => {
  test("setField setzt und entfernt ohne das Original zu ändern", () => {
    const a = emptyDocumentLayout();
    const b = setField(a, "text", "xHeightMm", 4);
    expect(a.text.xHeightMm).toBeUndefined();
    expect(b.text.xHeightMm).toBe(4);
    const c = setField(b, "text", "xHeightMm", undefined);
    expect("xHeightMm" in c.text).toBe(false);
  });
  test("leeres Layout wird als null gepatcht, sonst ganz", () => {
    expect(layoutPatch(emptyDocumentLayout())).toBeNull();
    const l = setField(emptyDocumentLayout(), "style", "connected", false);
    expect(layoutPatch(l)).toEqual(l);
    expect(layoutPatch(setField(l, "style", "connected", undefined))).toBeNull();
    expect(layoutPatch(resetAll())).toBeNull();
  });
  test("Patch-Body ist gültig (Layout und null)", () => {
    const l = setField(emptyDocumentLayout(), "margins", "leftMm", 20);
    expect(PatchDocumentBody.safeParse({ revision: 1, layout: layoutPatch(l) }).success).toBe(true);
    expect(
      PatchDocumentBody.safeParse({ revision: 1, layout: layoutPatch(resetAll()) }).success,
    ).toBe(true);
  });
});

describe("Eingabe", () => {
  const def = FIELDS.find((f) => fieldId(f) === "text.xHeightMm");
  if (def?.kind !== "number") throw new Error("Testsetup");
  test("klemmen und runden", () => {
    expect(clampNumber(def, 99)).toBe(8);
    expect(clampNumber(def, 0)).toBe(1.5);
    expect(clampNumber(def, 3.14159)).toBe(3.1);
  });
  test("parse: Komma, leer, Müll", () => {
    expect(parseNumberInput("4,5")).toBe(4.5);
    expect(parseNumberInput(" ")).toBeUndefined();
    expect(parseNumberInput("abc")).toBeUndefined();
  });
  test("Format mit Komma", () => {
    expect(formatNumber(def, 4)).toBe("4,0");
  });
  test("geerbte Werte: Profil vor Standard", () => {
    const r = inheritedValue(def, {
      xHeightMm: 4,
      renderParams: { neatness: 0.6, slantDeg: 2, sizeScale: 1.1, spacingScale: 1 },
    });
    expect(r.value).toBeCloseTo(4.4);
    expect(r.source).toBe("Profil");
    expect(inheritedValue(def, {}).source).toBe("Standard");
  });
});
