import { describe, expect, test } from "bun:test";
import { isSingleLineKind, KIND_LABEL } from "./field-kind.ts";
import {
  dismissFillHint,
  filledCount,
  isFillHintDismissed,
  neighborId,
  progressLabel,
} from "./fill-nav.ts";

const ordered = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("filledCount", () => {
  test("zählt nur nicht leere Texte vorhandener Felder", () => {
    expect(filledCount(ordered, { a: "x", b: "  ", z: "weg" })).toBe(1);
    expect(filledCount(ordered, {})).toBe(0);
    expect(filledCount(ordered, { a: "1", b: "2", c: "3" })).toBe(3);
  });
});

describe("neighborId", () => {
  test("liefert Vorheriges und Nächstes, an den Enden null", () => {
    expect(neighborId(ordered, "b", 1)).toBe("c");
    expect(neighborId(ordered, "b", -1)).toBe("a");
    expect(neighborId(ordered, "a", -1)).toBeNull();
    expect(neighborId(ordered, "c", 1)).toBeNull();
    expect(neighborId(ordered, "x", 1)).toBeNull();
  });
});

describe("progressLabel", () => {
  test("Singular und Plural", () => {
    expect(progressLabel(3, 12)).toBe("3 von 12 Feldern ausgefüllt");
    expect(progressLabel(0, 1)).toBe("0 von 1 Feld ausgefüllt");
  });
});

describe("Feldarten", () => {
  test("nur Zeile und Lücke sind einzeilig", () => {
    expect(isSingleLineKind("line")).toBe(true);
    expect(isSingleLineKind("gap")).toBe(true);
    expect(isSingleLineKind("box")).toBe(false);
    expect(isSingleLineKind("free")).toBe(false);
    expect(isSingleLineKind("grid_area")).toBe(false);
  });
  test("Namen ohne Fachwort", () => {
    for (const label of Object.values(KIND_LABEL)) expect(label).not.toMatch(/Raster-Bereich/);
  });
});

describe("Hinweis merken", () => {
  test("speichert und liest, übersteht gesperrten Speicher", () => {
    const mem = new Map<string, string>();
    const store = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    expect(isFillHintDismissed(store)).toBe(false);
    dismissFillHint(store);
    expect(isFillHintDismissed(store)).toBe(true);
    const broken = {
      getItem: () => {
        throw new Error("gesperrt");
      },
      setItem: () => {
        throw new Error("gesperrt");
      },
    };
    expect(isFillHintDismissed(broken)).toBe(false);
    expect(() => dismissFillHint(broken)).not.toThrow();
  });
});
