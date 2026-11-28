import { describe, expect, test } from "bun:test";
import { distributeFieldTexts } from "../src/index.ts";

const ids = ["a", "b", "c"];

describe("distributeFieldTexts (REQ-PAP-032)", () => {
  test("`1:`, `2)` gemischt, Folgezeilen, Präfix", () => {
    const r = distributeFieldTexts("Antworten:\n1: Berlin\n2) Paris\nund Lyon\n\n3:", ids);
    expect(r.texts).toEqual({ a: "Berlin", b: "Paris\nund Lyon", c: "" });
    expect(r.ignoredPrefix).toBe("Antworten:");
    expect(r.style).toBe("colon");
    expect(r.unassignedFieldIds).toEqual([]);
  });

  test("`3. Text`-Schreibweise, Liste in einer Antwort bleibt Inhalt", () => {
    const r = distributeFieldTexts("1. eins\n2. zwei\n1. Punkt\n2. Punkt\n3. drei", ids);
    expect(r.style).toBe("dot");
    expect(r.texts).toEqual({ a: "eins", b: "zwei\n1. Punkt\n2. Punkt", c: "drei" });
  });

  test("Bei `1:` sind `1.`-Zeilen Inhalt (Listen in Antworten)", () => {
    const r = distributeFieldTexts("1: Liste\n1. x\n2. y\n2: fertig", ids);
    expect(r.texts).toEqual({ a: "Liste\n1. x\n2. y", b: "fertig" });
    expect(r.unassignedFieldIds).toEqual(["c"]);
  });

  test("Uhrzeiten, Verhältnisse und Dezimalzahlen sind keine Nummern", () => {
    const r = distributeFieldTexts("1: Abfahrt\n12:30 Uhr\n1:2 gekürzt\n1.5 kg\n2: 2 Äpfel", ids);
    expect(r.texts).toEqual({ a: "Abfahrt\n12:30 Uhr\n1:2 gekürzt\n1.5 kg", b: "2 Äpfel" });
  });

  test("Nummern ohne Feld, 0, Doppelte, CRLF, beliebige Reihenfolge", () => {
    const r = distributeFieldTexts("3: c\r\n1: a\r\n7: weg\r\n0: null\r\n1: a2\r\n7: weg2", ids);
    expect(r.texts).toEqual({ c: "c", a: "a\na2" });
    expect(r.unmatchedNumbers).toEqual([0, 7]);
    expect(r.duplicateNumbers).toEqual([1, 7]);
    expect(r.unassignedFieldIds).toEqual(["b"]);
  });

  test("Kein nummerierter Text: alles Präfix; leere Eingabe", () => {
    expect(distributeFieldTexts("nur Text\nohne Nummern", ids)).toEqual({
      texts: {},
      unmatchedNumbers: [],
      ignoredPrefix: "nur Text\nohne Nummern",
      duplicateNumbers: [],
      unassignedFieldIds: ids,
      style: null,
    });
    expect(distributeFieldTexts("", []).texts).toEqual({});
  });

  test("Absätze und Markup in einer Antwort bleiben erhalten", () => {
    const r = distributeFieldTexts("1: **fett**\n\nzweiter Absatz $x^2$\n\n\n2: b", ids);
    expect(r.texts.a).toBe("**fett**\n\nzweiter Absatz $x^2$");
    expect(r.texts.b).toBe("b");
  });

  test("Feld-IDs wie Objekt-Schlüssel des Prototyps", () => {
    const r = distributeFieldTexts("2: x", ["constructor", "toString"]);
    expect(r.texts).toEqual({ toString: "x" });
    expect(r.unassignedFieldIds).toEqual(["constructor"]);
  });
});
