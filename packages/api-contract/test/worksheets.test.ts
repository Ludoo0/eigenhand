import { describe, expect, test } from "bun:test";
import {
  AddPageBody,
  CreateDocumentBody,
  CreateFieldBody,
  DocumentSummary,
  ExportWarning,
  endpoints,
  FieldKind,
  FieldOptions,
  FieldOverflow,
  MIN_FIELD_X_HEIGHT_MM,
  PatchDocumentBody,
  ProblemCode,
  problemStatus,
  RectifyBody,
  UPLOAD_LIMITS,
  WORKSHEET_UPLOAD_MIME_TYPES,
  Worksheet,
} from "../src/index.ts";

const uuid = "0190a8f0-7b3c-7d2e-8a41-3c5d6e7f8091";
const uuid2 = "0190a8f0-7b3c-7d2e-8a41-3c5d6e7f8092";
const now = "2026-11-28T10:00:00.000Z";
const pt = { x: 0.1, y: 0.1 };

describe("Upload-Grenzen und Fehlercodes", () => {
  test("Werte nach REQ-API-041", () => {
    expect(UPLOAD_LIMITS.pdf.maxBytes).toBe(25 * 1024 * 1024);
    expect(UPLOAD_LIMITS.pdf.maxPages).toBe(20);
    expect(UPLOAD_LIMITS.image.maxBytes).toBe(15 * 1024 * 1024);
    expect(UPLOAD_LIMITS.image.maxPixels).toBe(40_000_000);
    expect(UPLOAD_LIMITS.maxImagesPerUpload).toBe(20);
    expect(WORKSHEET_UPLOAD_MIME_TYPES).toContain("application/pdf");
    expect(WORKSHEET_UPLOAD_MIME_TYPES).not.toContain("image/heic");
    expect(UPLOAD_LIMITS.image.heicBrands).toContain("heic");
    expect(problemStatus[ProblemCode.uploadHeicUnsupported]).toBe(415);
  });
  test("Codes und Status", () => {
    expect(ProblemCode.payloadTooLarge).toBe("upload.too_large");
    expect(problemStatus[ProblemCode.payloadTooLarge]).toBe(413);
    expect(problemStatus[ProblemCode.unsupportedMediaType]).toBe(415);
    expect(ProblemCode.uploadTooManyPages).toBe("upload.too_many_pages");
    expect(problemStatus[ProblemCode.uploadTooManyPages]).toBe(422);
    expect(problemStatus[ProblemCode.worksheetInUse]).toBe(409);
    expect(ProblemCode.worksheetBusy).toBe("worksheet.busy");
    expect(problemStatus[ProblemCode.worksheetBusy]).toBe(409);
  });
});

describe("Worksheet-Endpunkte", () => {
  test("Liste, Upload, Löschen vorhanden", () => {
    const keys = endpoints.map((e) => `${e.method} ${e.path}`);
    expect(keys).toContain("GET /api/v1/worksheets");
    expect(keys).toContain("POST /api/v1/worksheets");
    expect(keys).toContain("DELETE /api/v1/worksheets/:id");
    expect(keys).toContain("POST /api/v1/worksheets/:id/analyze");
    expect(
      DocumentSummary.parse({
        id: uuid,
        profileId: uuid,
        title: "t",
        pageCount: 1,
        revision: 1,
        worksheetId: uuid,
        createdAt: now,
        updatedAt: now,
      }).worksheetId,
    ).toBe(uuid);
  });
});

describe("Felder", () => {
  test("Feldarten = DB-Enum", () => {
    expect(FieldKind.options).toEqual(["line", "box", "gap", "grid_area", "free"]);
    expect(
      CreateFieldBody.safeParse({ pageIndex: 0, kind: "area", rect: { x: 0, y: 0, w: 1, h: 1 } })
        .success,
    ).toBe(false);
  });
  test("Worksheet mit snap pro Seite", () => {
    const w = Worksheet.parse({
      id: uuid,
      originalName: "a.pdf",
      mime: "application/pdf",
      sizeBytes: 10,
      pageCount: 1,
      pages: [
        {
          widthMm: 210,
          heightMm: 297,
          hasVectorLines: true,
          snap: { lines: [{ y: 50, x1: 10, x2: 200 }], boxes: [{ x: 10, y: 10, w: 5, h: 5 }] },
        },
      ],
      analysisStatus: "done",
      createdAt: now,
    });
    expect(w.usedByDocuments).toBe(0);
    expect(w.pages[0]?.snap?.lines).toHaveLength(1);
  });
});

describe("Foto-Metadaten", () => {
  test("isPhoto, suggestedCorners, analysisError optional", () => {
    const c = { x: 0.1, y: 0.1 };
    const w = Worksheet.parse({
      id: uuid,
      originalName: "f.jpg",
      mime: "image/jpeg",
      sizeBytes: 1,
      pageCount: 1,
      pages: [
        {
          widthMm: 210,
          heightMm: 297,
          hasVectorLines: false,
          isPhoto: true,
          suggestedCorners: { corners: [c, c, c, c], confidence: 0.8 },
        },
      ],
      analysisStatus: "failed",
      analysisError: "Analyse fehlgeschlagen.",
      createdAt: now,
    });
    expect(w.pages[0]?.suggestedCorners?.confidence).toBe(0.8);
    expect(w.analysisError).toBeDefined();
  });
});

describe("Rectify", () => {
  const four = [pt, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }];
  test("normierte Ecken, Defaults", () => {
    const b = RectifyBody.parse({ corners: four });
    expect(b).toMatchObject({ pageIndex: 0, target: "a4", scanLook: false });
  });
  test("Pixelwerte und falsche Anzahl werden abgelehnt", () => {
    expect(RectifyBody.safeParse({ corners: [{ x: 1200, y: 10 }, pt, pt, pt] }).success).toBe(
      false,
    );
    expect(RectifyBody.safeParse({ corners: [pt, pt, pt] }).success).toBe(false);
  });
});

describe("Dokument mit Arbeitsblatt", () => {
  const base = { profileId: uuid, background: { kind: "worksheet", worksheetId: uuid2 } };
  test("Zusatzseiten nur mit Arbeitsblatt", () => {
    const extra = { count: 2, paper: { kind: "ruled", lineatur: "L3" } };
    expect(CreateDocumentBody.safeParse({ ...base, extraPages: extra }).success).toBe(true);
    expect(
      CreateDocumentBody.safeParse({ ...base, extraPages: { ...extra, count: 0 } }).success,
    ).toBe(false);
    expect(
      CreateDocumentBody.safeParse({
        profileId: uuid,
        background: { kind: "paper", paper: { kind: "blank" } },
        extraPages: extra,
      }).success,
    ).toBe(false);
  });
  test("Seite hinzufügen verlangt pageIndex bei Arbeitsblatt", () => {
    expect(
      AddPageBody.safeParse({ background: { kind: "worksheet", worksheetId: uuid } }).success,
    ).toBe(false);
    expect(
      AddPageBody.safeParse({ background: { kind: "worksheet", worksheetId: uuid, pageIndex: 1 } })
        .success,
    ).toBe(true);
  });
  test("fieldTexts und fieldOptions im Patch", () => {
    const p = PatchDocumentBody.parse({
      revision: 1,
      fieldTexts: { [uuid]: "Hallo" },
      fieldOptions: { [uuid]: { xHeightMm: 3 } },
    });
    expect(p.fieldOptions?.[uuid]?.xHeightMm).toBe(3);
    expect(FieldOptions.safeParse({ xHeightMm: MIN_FIELD_X_HEIGHT_MM - 0.1 }).success).toBe(false);
    expect(
      PatchDocumentBody.safeParse({ revision: 1, fieldTexts: { nicht_uuid: "x" } }).success,
    ).toBe(false);
  });
});

describe("Warnungen je Feld", () => {
  test("fieldId optional, Altform bleibt gültig", () => {
    expect(ExportWarning.parse({ code: "overflow", message: "x" }).pageIndex).toBeNull();
    const w = ExportWarning.parse({
      code: "field_overflow",
      message: "x",
      pageIndex: 0,
      fieldId: uuid,
    });
    expect(w.fieldId).toBe(uuid);
    expect(
      ExportWarning.safeParse({ code: "unknown_field", message: "x", fieldId: uuid }).success,
    ).toBe(true);
  });
  test("FieldOverflow", () => {
    expect(
      FieldOverflow.safeParse({ fieldId: uuid, pageIndex: 0, overflowChars: 12, canShrink: true })
        .success,
    ).toBe(true);
    expect(
      FieldOverflow.safeParse({ fieldId: uuid, pageIndex: 0, overflowChars: 0, canShrink: true })
        .success,
    ).toBe(false);
  });
});
