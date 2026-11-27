import { describe, expect, test } from "bun:test";
import {
  canShareFile,
  exportProblemMessage,
  exportSteps,
  fallbackInfo,
  sanitizeFilename,
  suggestFilename,
  withExtension,
} from "./logic.ts";

describe("Dateiname", () => {
  test("sanitize entfernt verbotene Zeichen", () => {
    expect(sanitizeFilename('a/b\\c:d*e?f"g<h>i|j')).toBe("a b c d e f g h i j");
    expect(sanitizeFilename("  ..versteckt.  ")).toBe("versteckt");
    expect(sanitizeFilename("///")).toBe("Handschrift");
    expect(sanitizeFilename("x".repeat(200)).length).toBe(80);
  });
  test("Vorschlag Titel – Datum", () => {
    expect(suggestFilename("Mathe", new Date(2026, 10, 5))).toBe("Mathe – 05.11.2026");
    expect(suggestFilename("  ", new Date(2026, 0, 1))).toBe("Handschrift – 01.01.2026");
  });
  test("Endung", () => {
    expect(withExtension("Mathe", "goodnotes")).toBe("Mathe.goodnotes");
    expect(withExtension("Mathe.pdf", "pdf")).toBe("Mathe.pdf");
  });
});

describe("Fallback", () => {
  test("goodnotes angefragt, pdf erzeugt", () => {
    expect(
      fallbackInfo({
        requestedFormat: "goodnotes",
        format: "pdf",
        fallbackReason: "export_disabled",
      }),
    ).toEqual({ isFallback: true, reason: "export_disabled" });
    expect(
      fallbackInfo({ requestedFormat: "pdf", format: "pdf", fallbackReason: null }).isFallback,
    ).toBe(false);
    expect(
      fallbackInfo({ requestedFormat: "goodnotes", format: "goodnotes", fallbackReason: null })
        .isFallback,
    ).toBe(false);
  });
});

describe("Teilen", () => {
  const file = new File(["x"], "a.goodnotes");
  test("nur mit share + canShare", () => {
    expect(canShareFile(undefined, file)).toBe(false);
    expect(canShareFile({ share: () => {} }, file)).toBe(false);
    expect(canShareFile({ share: () => {}, canShare: () => true }, file)).toBe(true);
    expect(canShareFile({ share: () => {}, canShare: () => false }, file)).toBe(false);
    expect(
      canShareFile(
        {
          share: () => {},
          canShare: () => {
            throw new Error("x");
          },
        },
        file,
      ),
    ).toBe(false);
  });
});

describe("Fehler und Schritte", () => {
  test("Klartexte", () => {
    expect(exportProblemMessage("export.no_glyphs")).toContain("Schreibe zuerst Proben");
    expect(exportProblemMessage("export.disabled")).toBeTruthy();
    expect(exportProblemMessage("internal")).toBeNull();
  });
  test("Schritte", () => {
    expect(exportSteps(0.1, false).map((s) => s.state)).toEqual(["active", "todo", "todo"]);
    expect(exportSteps(0.7, false).map((s) => s.state)).toEqual(["done", "active", "todo"]);
    expect(exportSteps(null, true).map((s) => s.state)).toEqual(["done", "done", "done"]);
  });
});
