import { describe, expect, test } from "bun:test";
import {
  buildPageFormat,
  isLineaturSupported,
  normalizeHex,
  PEN_PRESETS,
  PEN_WIDTH_MM,
  paperOfKind,
} from "./options.ts";

describe("options", () => {
  test("A4/A5 Maße in mm, Quer vertauscht", () => {
    expect(buildPageFormat("A4", "portrait")).toMatchObject({ widthMm: 210, heightMm: 297 });
    expect(buildPageFormat("A5", "landscape")).toMatchObject({ widthMm: 210, heightMm: 148 });
  });
  test("Stiftbreiten", () => {
    expect(PEN_WIDTH_MM).toEqual({ fine: 0.35, medium: 0.5, bold: 0.8 });
    expect(PEN_PRESETS).toHaveLength(6);
  });
  test("Papierwechsel behält Lineatur", () => {
    const ruled = paperOfKind("ruled", { kind: "ruled", lineatur: "L4", marginMm: 0 });
    expect(ruled).toMatchObject({ lineatur: "L4" });
    expect(paperOfKind("ruled")).toMatchObject({ lineatur: "adult" });
    expect(paperOfKind("squared").kind).toBe("squared");
  });
  test("Lineatur-Unterstützung", () => {
    expect(isLineaturSupported("L1")).toBe(false);
    expect(isLineaturSupported("L4")).toBe(true);
  });
  test("Hex", () => {
    expect(normalizeHex("#aabbcc", "#000000")).toBe("#aabbcc");
    expect(normalizeHex("red", "#000000")).toBe("#000000");
  });
});
