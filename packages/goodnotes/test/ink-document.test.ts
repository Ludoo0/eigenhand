import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type InkDocument, PAGE_SIZES } from "@gng/ink-core";
import { renderPaperPdf } from "@gng/paper";
import { unzipSync } from "fflate";
import {
  backgroundKey,
  blankThumbnail,
  exportFilename,
  GoodnotesExportError,
  inkDocumentToGoodnotes,
  isGoodnotesExportEnabled,
  pageBackgrounds,
  readGoodnotes,
  resolveBackgrounds,
  validateGoodnotes,
  visibleStrokesMm,
  writeGoodnotes,
} from "../src/index.ts";
import { decodeFields, type RawField, splitRecords } from "../src/protobuf.ts";

const A4 = PAGE_SIZES.A4;
const WS_ID = "7d6f0c43-3f0b-4b7e-9d0e-0a6c2b9f1e11";

const line = (x0: number, y0: number, x1: number, y1: number, n = 40) =>
  Array.from({ length: n }, (_, i) => ({
    x: x0 + ((x1 - x0) * i) / (n - 1),
    y: y0 + ((y1 - y0) * i) / (n - 1),
    t: i * 4,
  }));
const circle = (cx: number, cy: number, r: number, n = 120) =>
  Array.from({ length: n }, (_, i) => ({
    x: cx + Math.cos((i / (n - 1)) * 2 * Math.PI) * r,
    y: cy + Math.sin((i / (n - 1)) * 2 * Math.PI) * r,
    t: i * 4,
  }));

function makeDoc(): InkDocument {
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return {
    formatVersion: 1,
    id: uuid(1),
    title: "Mathe: Übung 3/4",
    pen: { color: "#1E3A8A", widthMm: 0.35 },
    provenance: {
      engineVersion: "test",
      libraryId: uuid(2),
      seed: 1234,
      generatedAt: "2026-11-27T10:00:00.000Z",
    },
    pages: [
      {
        id: uuid(10),
        ...A4,
        background: { kind: "paper", paper: { kind: "squared", cellMm: 5, marginMm: 0 } },
        strokes: [
          { points: circle(60, 60, 15) },
          { points: line(20, 100, 120, 100), color: "#DC2626", widthMm: 0.6 },
          { points: [{ x: 105, y: 150, t: 0 }] },
        ],
      },
      {
        id: uuid(11),
        ...A4,
        background: { kind: "paper", paper: { kind: "squared", marginMm: 0, cellMm: 5 } },
        strokes: [{ points: line(30, 30, 30, 200), color: "#16A34Aff" }],
      },
      {
        id: uuid(12),
        ...A4,
        background: { kind: "worksheet", worksheetId: WS_ID, pageIndex: 1 },
        strokes: [],
      },
      {
        id: uuid(13),
        ...A4,
        background: { kind: "worksheet", worksheetId: WS_ID, pageIndex: 2 },
        strokes: [{ points: circle(100, 100, 30) }],
      },
      {
        id: uuid(14),
        ...A4,
        background: { kind: "paper", paper: { kind: "ruled", lineatur: "adult", marginMm: 0 } },
        strokes: [{ points: line(20, 44, 180, 44) }],
      },
    ],
  };
}

/**
 * Platzhalter-Arbeitsblatt: pdf-lib ist in diesem Paket nicht direkt installiert, und der Reader
 * parst das PDF nicht. Die Seitenzahl kommt nur aus `pageCount` (Event 6).
 */
async function worksheetPdf(_pages: number): Promise<Uint8Array> {
  return renderPaperPdf({ kind: "dotted", pitchMm: 5 }, A4);
}

describe("inkDocumentToGoodnotes", async () => {
  const doc = makeDoc();
  const wsPdf = await worksheetPdf(3);
  let loads = 0;
  const backgrounds = await resolveBackgrounds(doc, {
    loadWorksheet: async (id) => {
      loads++;
      expect(id).toBe(WS_ID);
      return { pdf: wsPdf, pageCount: 3 };
    },
  });

  test("dedupliziert Hintergründe (REQ-EXP-033) und lädt Arbeitsblatt einmal", () => {
    expect(Object.keys(backgrounds).length).toBe(3);
    expect(loads).toBe(1);
    expect(backgroundKey(doc.pages[0] as InkDocument["pages"][0])).toBe(
      backgroundKey(doc.pages[1] as InkDocument["pages"][0]),
    );
  });

  test("mehrseitig: Writer → Reader → Validator", () => {
    const r = inkDocumentToGoodnotes(doc, backgrounds);
    if (!r.ok) throw new Error(r.issues.join("; "));
    expect(r.filename).toBe("Mathe Übung 34_2026-11-27.goodnotes");
    expect(r.validation.issues).toEqual([]);
    const gn = readGoodnotes(r.bytes);
    expect(gn.pages.length).toBe(5);
    expect(gn.pages.map((p) => p.strokes.length)).toEqual([3, 1, 0, 1, 1]);
    // Arbeitsblatt nur einmal im Archiv, Seiten zeigen auf PDF-Seite 2 bzw. 3 (AK-EXP-7)
    expect(gn.attachments.size).toBe(3);
    const ws = gn.pages[2]?.layer;
    expect(ws?.attachmentId).toBe(gn.pages[3]?.layer?.attachmentId as string);
    expect([gn.pages[2]?.layer?.pdfPage, gn.pages[3]?.layer?.pdfPage]).toEqual([2, 3]);
    expect(gn.pages[0]?.layer?.attachmentId).toBe(gn.pages[1]?.layer?.attachmentId as string);
    // Farbe und Breite pro Strich
    const red = gn.pages[0]?.strokes[1];
    expect(red?.color.r).toBeCloseTo(0xdc / 255, 5);
    const [s0, s1] = visibleStrokesMm(gn.pages[0] as NonNullable<(typeof gn.pages)[0]>, 8);
    expect(s0?.widthMm).toBeCloseTo(0.35, 4);
    expect(s1?.widthMm).toBeCloseTo(0.6, 4);
    for (const p of s0?.points ?? [])
      expect(Math.abs(Math.hypot(p.x - 60, p.y - 60) - 15)).toBeLessThan(0.3);
  });

  test("deterministisch (REQ-EXP-072, AK-EXP-5)", () => {
    const a = inkDocumentToGoodnotes(doc, backgrounds);
    const b = inkDocumentToGoodnotes(doc, backgrounds);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(a.bytes).toEqual(b.bytes);
    const c = inkDocumentToGoodnotes(doc, backgrounds, { exportId: "e1" });
    const d = inkDocumentToGoodnotes(doc, backgrounds, { exportId: "e2" });
    if (c.ok && d.ok) {
      expect(readGoodnotes(c.bytes).documentId).not.toBe(readGoodnotes(d.bytes).documentId);
      expect(c.bytes).toEqual(
        (inkDocumentToGoodnotes(doc, backgrounds, { exportId: "e1" }) as { bytes: Uint8Array })
          .bytes,
      );
    } else throw new Error("export failed");
  });

  test("Kill-Switch (REQ-EXP-051) → export_disabled", () => {
    const r = inkDocumentToGoodnotes(doc, backgrounds, { enabled: false });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.fallbackReason).toBe("export_disabled");
      expect(r.filename).toBe("Mathe Übung 34_2026-11-27.pdf");
    }
    expect(isGoodnotesExportEnabled(undefined)).toBe(true);
    expect(isGoodnotesExportEnabled("true")).toBe(true);
    expect(isGoodnotesExportEnabled(" FALSE ")).toBe(false);
    expect(isGoodnotesExportEnabled("0")).toBe(false);
  });

  test("Ablehnung: fehlender Hintergrund, zu viele Striche, falsche Version", () => {
    expect(() => inkDocumentToGoodnotes(doc, {})).toThrow(GoodnotesExportError);
    expect(() => inkDocumentToGoodnotes(doc, backgrounds, { maxStrokesPerPage: 2 })).toThrow(
      /too_many_strokes/,
    );
    const bad = { ...doc, formatVersion: 2 } as unknown as InkDocument;
    expect(() => inkDocumentToGoodnotes(bad, backgrounds)).toThrow(/unsupported_format_version/);
  });

  test("pageBackgrounds für pdf-export", () => {
    const pb = pageBackgrounds(doc, backgrounds);
    expect(pb.map((p) => p.pdfPage)).toEqual([1, 1, 2, 3, 1]);
    expect(pb[2]?.pdf).toBe(wsPdf);
    expect(pb[0]?.pdf).toBe(pb[1]?.pdf as Uint8Array);
  });
});

describe("Validator-Negativtests (AK-EXP-3)", async () => {
  const doc = makeDoc();
  doc.pages = doc.pages.slice(0, 2);
  const r = inkDocumentToGoodnotes(doc, await resolveBackgrounds(doc));
  if (!r.ok) throw new Error(r.issues.join("; "));
  test("falsche Strichanzahl", () => {
    expect(validateGoodnotes(r.bytes, { strokesPerPage: [3, 2] }).ok).toBe(false);
  });
  test("kaputtes Archiv", () => {
    expect(validateGoodnotes(r.bytes.slice(0, 200)).ok).toBe(false);
  });
});

describe("exportFilename (REQ-EXP-080)", () => {
  const d = new Date("2026-11-27T23:30:00Z"); // in Berlin schon der 28.
  test("bereinigt und datiert", () => {
    expect(exportFilename('a/b\\c:d*e?f"g<h>i|j', d, "pdf")).toBe("abcdefghij_2026-11-28.pdf");
    expect(exportFilename("   ", d, "goodnotes")).toBe("Notiz_2026-11-28.goodnotes");
    expect(exportFilename("Größe", d, "pdf", "UTC")).toBe("Größe_2026-11-27.pdf");
    expect(exportFilename("x".repeat(100), d, "pdf").length).toBe(80 + "_2026-11-28.pdf".length);
  });
});

describe("Writer isomorph", () => {
  test("eingebettetes Thumbnail ist bytegleich mit dem Asset", async () => {
    const asset = new Uint8Array(
      await Bun.file(new URL("../assets/thumbnail-blank.jpg", import.meta.url)).arrayBuffer(),
    );
    expect(blankThumbnail()).toEqual(asset);
  });
  test("src nutzt keine Bun-/Node-APIs", async () => {
    const dir = join(import.meta.dir, "../src");
    for (const f of readdirSync(dir)) {
      const text = await Bun.file(join(dir, f)).text();
      expect({ f, bun: /\bBun\./.test(text), node: /from "node:/.test(text) }).toEqual({
        f,
        bun: false,
        node: false,
      });
    }
  });
});

// ---------------------------------------------------------------------------
// Golden-Strukturvergleich (REQ-EXP-071): Feldsignaturen der Events und Datensätze
// Golden Files sind privat (ADR-0009) → nur lokal, wenn vorhanden.

const sig = (fields: RawField[]) =>
  [...new Set(fields.map((f) => `${f.field}:${f.wire}`))]
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10) || a.localeCompare(b))
    .join(",");

/** Signaturen je Eventtyp bzw. Datensatzart einer Datei. */
function signatures(file: Uint8Array): Map<string, Set<string>> {
  const zip = unzipSync(file);
  const out = new Map<string, Set<string>>();
  const add = (k: string, s: string) => {
    let set = out.get(k);
    if (!set) out.set(k, (set = new Set()));
    set.add(s);
  };
  for (const rec of splitRecords(zip["index.events.pb"] as Uint8Array)) {
    const fields = decodeFields(rec);
    const body = fields.find((f) => f.field !== 1 && f.wire === 2);
    if (!body) continue;
    add(`event ${body.field}`, sig(decodeFields(body.value as Uint8Array)));
  }
  for (const [name, data] of Object.entries(zip)) {
    if (!name.startsWith("notes/") || data.length === 0) continue;
    for (const rec of splitRecords(data)) {
      const fields = decodeFields(rec);
      const el = fields.find((f) => f.field === 7 && f.wire === 2);
      if (el) add("element 7", sig(decodeFields(el.value as Uint8Array)));
      else add("meta", sig(fields));
    }
  }
  return out;
}

const goldenDir = process.env.GOLDEN_DIR ?? join(import.meta.dir, "../../../fixtures/private");
const goldenFiles = existsSync(goldenDir)
  ? readdirSync(goldenDir).filter((f) => f.endsWith(".goodnotes"))
  : [];
describe.skipIf(goldenFiles.length === 0)("golden structure (REQ-EXP-071)", async () => {
  const golden = new Map<string, Set<string>>();
  for (const name of goldenFiles) {
    const bytes = new Uint8Array(await Bun.file(join(goldenDir, name)).arrayBuffer());
    for (const [k, set] of signatures(bytes)) {
      const g = golden.get(k) ?? new Set<string>();
      for (const s of set) g.add(s);
      golden.set(k, g);
    }
  }
  const doc = makeDoc();
  const wsPdf = await worksheetPdf(3);
  const bg = await resolveBackgrounds(doc, {
    loadWorksheet: async () => ({ pdf: wsPdf, pageCount: 3 }),
  });
  const r = inkDocumentToGoodnotes(doc, bg);
  const ours = r.ok ? signatures(r.bytes) : new Map<string, Set<string>>();

  test("Adapter-Ausgabe: jede Signatur kommt in den Golden Files vor", () => {
    expect(r.ok).toBe(true);
    for (const [k, set] of ours) {
      for (const s of set)
        expect({ k, s, known: golden.get(k)?.has(s) ?? false }).toEqual({ k, s, known: true });
    }
    expect([...ours.keys()].sort()).toEqual(
      [
        "element 7",
        "event 10",
        "event 102",
        "event 104",
        "event 105",
        "event 2",
        "event 30",
        "event 54",
        "event 6",
        "meta",
      ].sort(),
    );
  });

  test("Phase-0-Writer und Adapter erzeugen dieselben Signaturen", () => {
    const pdf = bg[backgroundKey(doc.pages[0] as InkDocument["pages"][0])]?.pdf as Uint8Array;
    const phase0 = writeGoodnotes({
      title: "x",
      backgrounds: { paper: { pdf, pageCount: 1 } },
      pages: [
        { ...A4, background: "paper", pdfPage: 1, strokes: [{ points: line(0, 0, 10, 10) }] },
      ],
      pen: { color: "#000000", widthMm: 0.35 },
      seed: 1,
      now: Date.UTC(2026, 10, 27),
    });
    const p0 = signatures(phase0);
    for (const [k, set] of ours)
      expect([k, [...set].sort()]).toEqual([k, [...(p0.get(k) ?? [])].sort()]);
  });
});

describe("Zeitstempel außerhalb des ZIP-Bereichs", async () => {
  const doc = makeDoc();
  doc.pages = doc.pages.slice(0, 2);
  doc.provenance.generatedAt = "1970-01-01T00:00:00.000Z";
  const bg = await resolveBackgrounds(doc);
  test("generatedAt = 1970 ergibt trotzdem eine gültige, deterministische Datei", () => {
    const a = inkDocumentToGoodnotes(doc, bg);
    const b = inkDocumentToGoodnotes(doc, bg);
    if (!a.ok) throw new Error(`${a.fallbackReason}: ${a.issues.join("; ")}`);
    expect(a.validation.issues).toEqual([]);
    expect(a.filename).toBe("Mathe Übung 34_1970-01-01.goodnotes");
    expect(b.ok && b.bytes).toEqual(a.bytes);
  });
  test("Jahr 2200 wird ebenfalls geklemmt", () => {
    expect(inkDocumentToGoodnotes(doc, bg, { now: Date.UTC(2200, 0, 1) }).ok).toBe(true);
  });
});
