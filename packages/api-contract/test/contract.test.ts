import { describe, expect, test } from "bun:test";
import {
  CellKey,
  CellStrokesBody,
  CreateDocumentBody,
  endpoints,
  PageQuery,
  PatchDocumentBody,
  ProblemCode,
  ProblemDetails,
  PublicConfig,
  parseCellKey,
  paths,
  problemType,
} from "../src/index.ts";

const uuid = "0190a8f0-7b3c-7d2e-8a41-3c5d6e7f8091";

describe("CreateDocumentBody", () => {
  test("gültig mit Defaults", () => {
    const r = CreateDocumentBody.parse({
      profileId: uuid,
      background: { kind: "paper", paper: { kind: "blank" } },
    });
    expect(r.title).toBe("");
    expect(r.pen).toEqual({ color: "#1f2a44", width: "medium" });
  });
  test("Arbeitsblatt-Hintergrund", () => {
    expect(
      CreateDocumentBody.safeParse({
        profileId: uuid,
        title: "  Mathe  ",
        background: { kind: "worksheet", worksheetId: uuid },
      }).success,
    ).toBe(true);
  });
  test("ungültig: kein UUID, zu langer Titel, falsche Stiftbreite", () => {
    const bg = { kind: "paper", paper: { kind: "blank" } };
    expect(CreateDocumentBody.safeParse({ profileId: "x", background: bg }).success).toBe(false);
    expect(
      CreateDocumentBody.safeParse({ profileId: uuid, title: "a".repeat(121), background: bg })
        .success,
    ).toBe(false);
    expect(
      CreateDocumentBody.safeParse({
        profileId: uuid,
        background: bg,
        pen: { color: "#000000", width: "huge" },
      }).success,
    ).toBe(false);
  });
});

describe("PatchDocumentBody", () => {
  test("revision ist Pflicht", () => {
    expect(PatchDocumentBody.safeParse({ title: "x" }).success).toBe(false);
    expect(PatchDocumentBody.safeParse({ revision: 0, title: "x", seed: 5 }).success).toBe(true);
  });
  test("ungültig: negative Revision, Seed zu groß, fieldTexts-Key kein UUID", () => {
    expect(PatchDocumentBody.safeParse({ revision: -1 }).success).toBe(false);
    expect(PatchDocumentBody.safeParse({ revision: 1, seed: 2 ** 31 }).success).toBe(false);
    expect(PatchDocumentBody.safeParse({ revision: 1, fieldTexts: { nope: "a" } }).success).toBe(
      false,
    );
    expect(PatchDocumentBody.safeParse({ revision: 1, fieldTexts: { [uuid]: "a" } }).success).toBe(
      true,
    );
  });
});

describe("ProblemDetails", () => {
  test("gültig (Beispiel aus Spec 07)", () => {
    const r = ProblemDetails.safeParse({
      type: problemType(ProblemCode.documentRevisionConflict),
      title: "Das Dokument wurde inzwischen geändert.",
      status: 409,
      code: "document.revision_conflict",
      detail: "Erwartete Revision 12, aktuell 13.",
      instance: "req_01JF",
      errors: [{ path: "revision", message: "veraltet" }],
    });
    expect(r.success).toBe(true);
  });
  test("ungültig: fremder type, Status 200, code fehlt", () => {
    expect(
      ProblemDetails.safeParse({ type: "https://x.test/a", title: "t", status: 400, code: "c" })
        .success,
    ).toBe(false);
    expect(
      ProblemDetails.safeParse({ type: problemType("a"), title: "t", status: 200, code: "a" })
        .success,
    ).toBe(false);
    expect(
      ProblemDetails.safeParse({ type: problemType("a"), title: "t", status: 400 }).success,
    ).toBe(false);
  });
});

describe("PageQuery", () => {
  test("Default limit 25, Strings werden gewandelt", () => {
    expect(PageQuery.parse({}).limit).toBe(25);
    expect(PageQuery.parse({ limit: "50", cursor: "abc" })).toEqual({ limit: 50, cursor: "abc" });
  });
  test("ungültig: 0 und 101", () => {
    expect(PageQuery.safeParse({ limit: 0 }).success).toBe(false);
    expect(PageQuery.safeParse({ limit: 101 }).success).toBe(false);
  });
});

describe("CellStrokesBody", () => {
  const stroke = { points: [{ x: 1, y: 2, t: 0 }] };
  const device = { pointerType: "pen", userAgent: "Safari" };
  test("gültig", () => {
    expect(CellStrokesBody.safeParse({ strokes: [stroke], device }).success).toBe(true);
    expect(CellStrokesBody.safeParse({ strokes: [], device }).success).toBe(true);
  });
  test("ungültig: unbekannter Zeigertyp, zu viele Striche, leerer Strich", () => {
    expect(
      CellStrokesBody.safeParse({ strokes: [stroke], device: { ...device, pointerType: "stylus" } })
        .success,
    ).toBe(false);
    expect(CellStrokesBody.safeParse({ strokes: Array(201).fill(stroke), device }).success).toBe(
      false,
    );
    expect(CellStrokesBody.safeParse({ strokes: [{ points: [] }], device }).success).toBe(false);
  });
});

describe("endpoints", () => {
  test("keine doppelten method+path", () => {
    const keys = endpoints.map((e) => `${e.method} ${e.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
  test("v1-Pfade beginnen mit Präfix, Phase 1 hat Schemas", () => {
    expect(endpoints.length).toBeGreaterThan(50);
    expect(paths.documents.byId("x")).toBe("/api/v1/documents/x");
  });
});

describe("CellKey", () => {
  test("gültig", () => {
    expect(CellKey.safeParse("basis.a:0").success).toBe(true);
    expect(CellKey.safeParse("char.s:12").success).toBe(true);
    expect(CellKey.safeParse("basis.::0").success).toBe(true);
  });
  test("ungültig", () => {
    expect(CellKey.safeParse("basis.a").success).toBe(false);
    expect(CellKey.safeParse("a b:1").success).toBe(false);
    expect(CellKey.safeParse(`${"x".repeat(64)}:1`).success).toBe(false);
  });
});

describe("parseCellKey", () => {
  test("teilt am letzten Doppelpunkt", () => {
    expect(parseCellKey("basis.::0")).toEqual({ fieldKey: "basis.:", variant: 0 });
    expect(parseCellKey("char.s:12")).toEqual({ fieldKey: "char.s", variant: 12 });
    expect(parseCellKey("basis.a")).toBeNull();
    expect(parseCellKey("a b:1")).toBeNull();
  });
});

describe("PublicConfig", () => {
  test("Pfad, Endpunkt und Schema", () => {
    expect(paths.publicConfig).toBe("/api/v1/public/config");
    const ep = endpoints.find((e) => e.path === "/api/v1/public/config");
    expect(ep?.method).toBe("GET");
    expect(ep?.auth).toBe("none");
    const ok = {
      demoMode: "off" as const,
      imprintUrl: null,
      contactUrl: null,
      contactLabel: "Zugang anfragen",
    };
    expect(PublicConfig.parse(ok)).toEqual(ok);
    expect(PublicConfig.safeParse({ ...ok, demoMode: "x" }).success).toBe(false);
    expect(PublicConfig.safeParse({ ...ok, imprintUrl: undefined }).success).toBe(false);
  });
});
