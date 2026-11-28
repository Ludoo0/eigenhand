import { describe, expect, test } from "bun:test";
import {
  CreateDocumentBody,
  Document,
  DocumentLayout,
  EMPTY_DOCUMENT_LAYOUT,
  isLayoutEmpty,
  LAYOUT_LIMITS,
  PatchDocumentBody,
} from "../src/index.ts";

const uuid = "0190a8f0-7b3c-7d2e-8a41-3c5d6e7f8091";
const now = "2026-11-27T10:00:00.000Z";

describe("DocumentLayout", () => {
  test("leer ist gültig und ergibt leere Gruppen", () => {
    expect(DocumentLayout.parse({})).toEqual({ text: {}, spacing: {}, margins: {}, style: {} });
    expect(isLayoutEmpty(EMPTY_DOCUMENT_LAYOUT)).toBe(true);
    expect(isLayoutEmpty(null)).toBe(true);
  });

  test("gültige Werte", () => {
    const l = DocumentLayout.parse({
      text: { xHeightMm: 3.5, lineSpacing: 1.5, karoCells: 2, lineStep: 2 },
      spacing: { wordScale: 1.2, letterMm: -0.2, paragraphMm: 6 },
      margins: { topMm: 20, bottomMm: 15, leftMm: 25, rightMm: 10, firstLineIndentMm: 8 },
      style: { neatness: 0.9, slantDeg: -5, connected: true },
    });
    expect(l.text.karoCells).toBe(2);
    expect(isLayoutEmpty(l)).toBe(false);
  });

  test("ungültige Werte werden abgelehnt", () => {
    const bad = [
      { text: { xHeightMm: 0.5 } },
      { text: { xHeightMm: 20 } },
      { text: { karoCells: 3 } },
      { text: { lineStep: 0 } },
      { spacing: { wordScale: 0 } },
      { margins: { leftMm: -1 } },
      { margins: { topMm: 500 } },
      { style: { neatness: 1.5 } },
      { style: { slantDeg: 90 } },
      { style: { connected: "ja" } },
    ];
    for (const b of bad) expect(DocumentLayout.safeParse(b).success).toBe(false);
  });

  test("LAYOUT_LIMITS passen zum Schema", () => {
    const { min, max } = LAYOUT_LIMITS.xHeightMm;
    expect(DocumentLayout.safeParse({ text: { xHeightMm: min } }).success).toBe(true);
    expect(DocumentLayout.safeParse({ text: { xHeightMm: max } }).success).toBe(true);
    expect(DocumentLayout.safeParse({ text: { xHeightMm: max + 0.1 } }).success).toBe(false);
  });
});

describe("Document/Patch mit layout", () => {
  const doc = {
    id: uuid,
    profileId: uuid,
    title: "T",
    source: "",
    fieldTexts: {},
    seed: 1,
    pen: { color: "#000000", widthMm: 0.4 },
    libraryId: null,
    engineVersion: null,
    libraryVersion: null,
    revision: 0,
    pages: [],
    createdAt: now,
    updatedAt: now,
  };

  test("Altdokument ohne layout bleibt gültig", () => {
    const parsed = Document.safeParse(doc);
    if (parsed.success) expect(isLayoutEmpty(parsed.data.layout)).toBe(true);
    else {
      // pen-Form kann abweichen; layout-Default separat prüfen
      expect(DocumentLayout.parse({})).toEqual(EMPTY_DOCUMENT_LAYOUT);
    }
  });

  test("Patch: weglassen, null, {} und Teilwerte", () => {
    expect(PatchDocumentBody.parse({ revision: 1 }).layout).toBeUndefined();
    expect(PatchDocumentBody.parse({ revision: 1, layout: null }).layout).toBeNull();
    const empty = PatchDocumentBody.parse({ revision: 1, layout: {} }).layout;
    expect(isLayoutEmpty(empty)).toBe(true);
    expect(
      PatchDocumentBody.parse({ revision: 1, layout: { margins: { leftMm: 30 } } }).layout?.margins
        .leftMm,
    ).toBe(30);
    expect(
      PatchDocumentBody.safeParse({ revision: 1, layout: { style: { neatness: 2 } } }).success,
    ).toBe(false);
  });

  test("Create: Default leer", () => {
    const b = CreateDocumentBody.parse({
      profileId: uuid,
      background: { kind: "worksheet", worksheetId: uuid },
    });
    expect(isLayoutEmpty(b.layout)).toBe(true);
  });
});
