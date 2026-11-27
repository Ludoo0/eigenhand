import { describe, expect, test } from "bun:test";
import { findMathRegions, type Inline, parse } from "../src/index.ts";

/** Inlines des ersten Absatzes als kompakte Zeichenkette: Mathe als [M:tex]. */
function render(text: string): string {
  const b = parse(text).blocks[0];
  const inl: Inline[] = b && "inlines" in b ? b.inlines : [];
  return inl
    .map((i) => (i.type === "math" ? `[M:${i.tex}]` : i.type === "text" ? i.text : "|"))
    .join("");
}

describe("Kontextregeln Alltagsnotation (Folgeauftrag Phase 2)", () => {
  test("Klammer direkt nach Ziffer bleibt ein Mathe-Cluster", () => {
    expect(render("Löse: 3(x - 2) = 2x + 5")).toBe("Löse: [M:3(x - 2) = 2x + 5]");
    expect(render("Es gilt (a+b)(a-b) = a^2 - b^2.")).toBe(
      "Es gilt [M:(a+b)(a-b) = a^{2} - b^{2}].",
    );
    expect(render("2x + 3 = 11")).toBe("[M:2x + 3 = 11]");
  });

  test("Einheiten bleiben Text", () => {
    expect(render("Er fährt 50 km/h und 12 m/s.")).toBe("Er fährt 50 km/h und 12 m/s.");
    expect(render("a/b ohne Zahl")).toBe("a/b ohne Zahl");
  });

  test("Telefonnummern, Bereiche und Vorwahlen bleiben Text", () => {
    expect(render("Ruf an: 0171-123456 oder 0171/123456.")).toBe(
      "Ruf an: 0171-123456 oder 0171/123456.",
    );
    expect(render("Seiten 3-4 und 2019-2020.")).toBe("Seiten 3-4 und 2019-2020.");
    // mit Leerzeichen oder Gleichheitszeichen ist es eine Rechnung
    expect(render("5 - 3 und 5-3=2")).toBe("[M:5 - 3] und [M:5-3=2]");
  });

  test("\\: nimmt den Doppelpunkt aus der Division aus (Escape, Spec 03 §3)", () => {
    expect(render("12 \\: 3 bleibt Text, 12 : 3 = 4 nicht.")).toBe(
      "12 : 3 bleibt Text, [M:12 : 3 = 4] nicht.",
    );
    const regions = findMathRegions("12 \\: 3 und 12 : 3 = 4");
    expect(regions).toHaveLength(1);
    expect(regions[0]?.colons).toEqual([15]);
  });

  test("andere maskierte Rechenzeichen bleiben wörtlich", () => {
    expect(render("3 \\/ 4 und 2 \\^ 3")).toBe("3 / 4 und 2 ^ 3");
  });
});
