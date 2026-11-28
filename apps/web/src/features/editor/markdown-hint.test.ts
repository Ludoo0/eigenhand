import { describe, expect, test } from "bun:test";
import { conversionSummary, extractConversions } from "./markdown-hint.ts";
import { highlightSegments, withMarkdownRegions } from "./math-regions.ts";

describe("markdown-hint", () => {
  test("Zusammenfassung mit Anzahl und eindeutigen Arten", () => {
    expect(conversionSummary([])).toBeNull();
    expect(conversionSummary([{ kind: "bold", start: 0, end: 4 }])).toBe(
      "1 Markdown-Formatierung wurde umgewandelt: fett",
    );
    expect(
      conversionSummary([
        { kind: "bold", start: 0, end: 4 },
        { kind: "bold", start: 5, end: 9 },
        { kind: "link", start: 10, end: 20 },
        { kind: "table", start: 21, end: 40 },
      ]),
    ).toBe("4 Markdown-Formatierungen wurden umgewandelt: fett, Link, Tabelle");
  });

  test("extractConversions liest Liste oder markdown_-Warnungen, sonst leer", () => {
    expect(extractConversions({ warnings: [] })).toEqual([]);
    expect(
      extractConversions({ markdownConversions: [{ kind: "link", span: { start: 3, end: 9 } }] }),
    ).toEqual([{ kind: "link", start: 3, end: 9 }]);
    expect(
      extractConversions({ warnings: [{ code: "markdown_bold", span: { start: 1, end: 5 } }] }),
    ).toEqual([{ kind: "bold", start: 1, end: 5 }]);
  });

  test("Markdown-Stellen werden hervorgehoben, Mathe-Überlappung entfällt", () => {
    const text = "a **b** c 1/2";
    const regions = withMarkdownRegions(
      [{ start: 10, end: 13, kind: "auto", colons: [] }],
      [
        { start: 2, end: 7 },
        { start: 11, end: 12 },
      ],
    );
    expect(regions.map((r) => r.kind)).toEqual(["markdown", "auto"]);
    const seg = highlightSegments(text, regions);
    expect(seg.find((s) => s.kind === "markdown")?.text).toBe("**b**");
  });
});
