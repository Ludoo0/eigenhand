import { beforeAll, describe, expect, test } from "bun:test";
import { type GlyphLibrary, hashString, InkDocument, type PaperSpec } from "@gng/ink-core";
import { parse } from "@gng/markup";
import { paperGeometry } from "@gng/paper";
import {
  createDemoLibrary,
  type FieldBox,
  type LayoutTarget,
  type LayoutTraceEvent,
  layout,
  loadMathSupport,
} from "../src/index.ts";

// Mathe immer laden: Das Ergebnis darf nicht von der Reihenfolge der Testdateien abhängen.
beforeAll(() => loadMathSupport());

const A4 = { widthMm: 210, heightMm: 297 } as const;
const lib = createDemoLibrary(7);
/** Profil ohne Mathe-/Griechisch-Symbole (für „Ω fehlt“-Tests, Spec 03 Akzeptanzkriterium) */
const libNoMath = createDemoLibrary(7, { math: false });
const paperTarget = (paper: PaperSpec, size: { widthMm: number; heightMm: number } = A4) =>
  ({ kind: "paper", paper, size }) as const satisfies LayoutTarget;
const blank = paperTarget({ kind: "blank" });
const squared = paperTarget({ kind: "squared", cellMm: 5, marginMm: 0 });

const SAMPLE = [
  "# Überschrift",
  "",
  "Das ist ein __kleiner__ Test mit ~~Fehlern~~, Zahlen 12 und „Zitaten“.",
  "Zweite Zeile im selben Absatz – mit Strich.",
  "",
  "- eins",
  "- zwei",
  "",
  "1. erst",
  "2. dann",
  "",
  "a) Aufgabe mit Text",
  "",
  "---",
  "",
  "## Zweite Überschrift",
  "",
  "Mathe $x^2$ inline.",
].join("\n");

function traced(
  text: string,
  target: LayoutTarget,
  params: Parameters<typeof layout>[3] = {},
  seed = 42,
  library: GlyphLibrary = lib,
) {
  const events: LayoutTraceEvent[] = [];
  const res = layout(parse(text), target, library, params, seed, { trace: (e) => events.push(e) });
  return { ...res, events };
}

const lorem = (n: number): string => {
  const words =
    "Heute schreiben wir einen langen Text über Bäume, Flüsse und Berge im Sommer. Kinder lernen gern neue Wörter und üben fleißig".split(
      " ",
    );
  let s = "";
  for (let i = 0; s.length < n; i++) s += `${words[i % words.length]} `;
  return s.slice(0, n).trim();
};

describe("Schema und Determinismus", () => {
  test("gültiges InkDocument auf allen Papieren und Formaten", () => {
    const papers: PaperSpec[] = [
      { kind: "blank" },
      { kind: "squared", cellMm: 5, marginMm: 0 },
      { kind: "squared", cellMm: 5, marginMm: 20 },
      { kind: "ruled", lineatur: "L4", marginMm: 0 },
      { kind: "ruled", lineatur: "adult", marginMm: 25 },
      { kind: "dotted", pitchMm: 5 },
    ];
    for (const paper of papers)
      for (const size of [A4, { widthMm: 148, heightMm: 210 }, { widthMm: 297, heightMm: 210 }]) {
        const { doc } = layout(parse(SAMPLE), paperTarget(paper, size), lib, {}, 42);
        const v = InkDocument.safeParse(doc);
        if (!v.success) console.log(JSON.stringify(v.error.issues.slice(0, 3)));
        expect(v.success).toBe(true);
        expect(doc.pages[0]?.strokes.length).toBeGreaterThan(50);
        for (const s of doc.pages[0]?.strokes ?? []) {
          expect(s.color).toBe("#1E3A8A");
          expect(s.widthMm).toBe(0.5);
        }
      }
  });

  test("leerer Text ergibt eine leere Seite", () => {
    const { doc, warnings } = layout(parse(""), blank, lib, {}, 1);
    expect(doc.pages.length).toBe(1);
    expect(doc.pages[0]?.strokes.length).toBe(0);
    expect(warnings).toEqual([]);
    expect(InkDocument.safeParse(doc).success).toBe(true);
  });

  test("gleiche Eingabe → gleiches Ergebnis; anderer Seed → andere Striche", () => {
    const a = layout(parse(SAMPLE), squared, lib, {}, 42);
    const b = layout(parse(SAMPLE), squared, lib, {}, 42);
    const c = layout(parse(SAMPLE), squared, lib, {}, 43);
    expect(a).toEqual(b);
    expect(JSON.stringify(a.doc.pages[0]?.strokes)).not.toBe(
      JSON.stringify(c.doc.pages[0]?.strokes),
    );
    expect(a.doc.provenance.generatedAt).toBe("1970-01-01T00:00:00.000Z");
    expect(a.doc.provenance.seed).toBe(42);
  });

  test("Block-Lokalität: Änderung im letzten Absatz lässt vorherige Striche bitgleich", () => {
    const head = `Erster Absatz mit etwas Text.\n\n${lorem(300)}\n\n- Liste\n- mit Punkten`;
    for (const target of [blank, squared]) {
      const prefix = layout(parse(head), target, lib, {}, 42).doc.pages[0]?.strokes ?? [];
      const a = layout(parse(`${head}\n\nLetzter Absatz.`), target, lib, {}, 42);
      const b = layout(
        parse(`${head}\n\nLetzter Absatz, aber anders und länger!`),
        target,
        lib,
        {},
        42,
      );
      const sa = a.doc.pages[0]?.strokes ?? [];
      const sb = b.doc.pages[0]?.strokes ?? [];
      expect(prefix.length).toBeGreaterThan(100);
      expect(sa.slice(0, prefix.length)).toEqual(prefix);
      expect(sb.slice(0, prefix.length)).toEqual(prefix);
      expect(sa.length).not.toBe(sb.length);
    }
  });

  test("Parser-Warnungen werden nicht übernommen", () => {
    const ast = parse("Text");
    ast.warnings.push({ code: "unknown", message: "vom Parser" });
    const { warnings } = layout(ast, blank, lib, {}, 1);
    expect(warnings.some((w) => w.message === "vom Parser")).toBe(false);
  });
});

describe("Papier-Raster", () => {
  test("kariert: Grundlinien auf Kästchenlinien (±0,3 mm ohne Jitter, ±0,6 mm Default)", () => {
    const text = `${lorem(800)}\n\n${lorem(300)}`;
    const onGrid = (y: number) => Math.abs(y - Math.round(y / 5) * 5);
    const exact = traced(text, squared, { neatness: 1 });
    expect(exact.events.length).toBeGreaterThan(500);
    for (const e of exact.events) {
      expect(onGrid(e.baselineY)).toBeLessThanOrEqual(0.3);
      expect(onGrid(e.rowBaselineY)).toBeLessThan(1e-9);
    }
    const def = traced(text, squared);
    for (const e of def.events) expect(onGrid(e.baselineY)).toBeLessThanOrEqual(0.6);
    // linker Textbeginn auf einer Kästchenlinie ≥ Rand + 1 Kästchen (ohne Jitter)
    const minX = Math.min(...exact.events.map((e) => e.x));
    expect(minX).toBe(20);
    // Zeilenabstand = (2 + 1) Kästchen
    const rows = [...new Set(exact.events.map((e) => e.rowBaselineY))].sort((a, b) => a - b);
    expect(rows[1]! - rows[0]!).toBeCloseTo(15, 6);
    const gap0 = [
      ...new Set(traced(text, squared, { squaredGapCells: 0 }).events.map((e) => e.rowBaselineY)),
    ].sort((a, b) => a - b);
    expect(gap0[1]! - gap0[0]!).toBeCloseTo(10, 6);
  });

  test("liniert L4/adult: Grundlinien = Papierlinien", () => {
    for (const lineatur of ["L4", "adult"] as const) {
      const paper = { kind: "ruled", lineatur, marginMm: 0 } as const;
      const geo = paperGeometry(paper, A4);
      if (geo.kind !== "ruled") throw new Error("ruled erwartet");
      const { events } = traced(lorem(1200), paperTarget(paper));
      for (const e of events) {
        expect(geo.baselines).toContain(e.rowBaselineY);
        expect(Math.abs(e.baselineY - e.rowBaselineY)).toBeLessThanOrEqual(0.6);
      }
      expect(new Set(events.map((e) => e.rowBaselineY)).size).toBeGreaterThan(5);
    }
  });

  test("Heftrand: Text beginnt mindestens 2 mm rechts der Randlinie", () => {
    const { events } = traced(
      lorem(400),
      paperTarget({ kind: "ruled", lineatur: "L4", marginMm: 30 }),
      {
        neatness: 1,
      },
    );
    expect(Math.min(...events.map((e) => e.x))).toBeGreaterThanOrEqual(32);
  });

  test("params.xHeightMm überschreibt die Papier-x-Höhe", () => {
    const small = layout(parse("Hallo"), squared, lib, { neatness: 1 }, 1).doc;
    const big = layout(parse("Hallo"), squared, lib, { neatness: 1, xHeightMm: 6 }, 1).doc;
    const width = (d: InkDocument) => {
      const xs = (d.pages[0]?.strokes ?? []).flatMap((s) => s.points.map((p) => p.x));
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(width(big) / width(small)).toBeGreaterThan(1.8);
  });
});

describe("Glyphen", () => {
  test("Variantenrotation: in 200 Zeichen nie direkt dieselbe Variante desselben Buchstabens", () => {
    const { events } = traced(lorem(200), blank);
    const last = new Map<string, string>();
    let checked = 0;
    for (const e of events) {
      const prev = last.get(e.key);
      if (prev !== undefined) {
        expect(e.variantId).not.toBe(prev);
        checked++;
      }
      last.set(e.key, e.variantId);
    }
    expect(checked).toBeGreaterThan(100);
  });

  test("fehlende Glyphen (Emoji, Ω) → missing_glyph mit richtigem Span", () => {
    const text = "Ein Ω und 😀 hier, nochmal Ω.";
    const ast = parse(text);
    const { warnings } = layout(ast, blank, libNoMath, {}, 1);
    const missing = warnings.filter((w) => w.code === "missing_glyph");
    expect(missing.map((w) => ast.source.slice(w.span!.start, w.span!.end))).toEqual([
      "Ω",
      "😀",
      "Ω",
    ]);
  });

  test("höchstens 50 Warnungen pro Zeichen; Leerzeichen sind nie fehlend", () => {
    const { warnings } = layout(parse("Ω ".repeat(80)), blank, libNoMath, {}, 1);
    expect(warnings.filter((w) => w.code === "missing_glyph").length).toBe(50);
  });

  test("ẞ → SS, … → ..., — → –, ohne Warnung", () => {
    const { events, warnings } = traced("GROẞ…—", blank);
    expect(warnings).toEqual([]);
    expect(events.map((e) => e.key)).toEqual(["G", "R", "O", "S", "S", ".", ".", ".", "–"]);
  });

  test("Ä ohne eigene Glyphe: A + Trema aus ä; Groß/Klein-Ersatz mit Warnung", () => {
    const reduced: GlyphLibrary = {
      ...lib,
      glyphs: lib.glyphs.filter((g) => !["Ä", "ü", "Q"].includes(g.key)),
    };
    const strokes = (text: string, l: GlyphLibrary) =>
      layout(parse(text), blank, l, { neatness: 1 }, 1).doc.pages[0]?.strokes.length ?? 0;
    const aStrokes = strokes("A", reduced);
    expect(strokes("Ä", reduced)).toBe(aStrokes + 2);
    expect(strokes("ü", reduced)).toBe(strokes("u", reduced) + 2);
    const r = traced("Qa", blank, {}, 1, reduced);
    expect(r.events[0]?.key).toBe("q");
    expect(r.warnings.map((w) => w.code)).toEqual(["missing_glyph"]);
    expect(r.warnings[0]?.span).toEqual({ start: 0, end: 1 });
  });

  test("Ligaturen und Verbindungen nur mit connections", () => {
    const off = traced("schreiben", blank);
    expect(off.events.map((e) => e.key)).toEqual(Array.from("schreiben"));
    const on = traced("schreiben", blank, { connections: true });
    expect(on.events.map((e) => e.key)).toContain("sch");
    expect(on.events.length).toBeLessThan(9);
    expect(InkDocument.safeParse(on.doc).success).toBe(true);
    // Verbindungsstriche (Demo: Abstand meist > 3 mm → eigener Strich)
    const noLig = createDemoLibrary(7, { ligatures: false });
    const pts = (d: InkDocument) =>
      (d.pages[0]?.strokes ?? []).reduce((n, s) => n + s.points.length, 0);
    const dOff = layout(parse("mini"), blank, noLig, {}, 1).doc;
    const dOn = layout(parse("mini"), blank, noLig, { connections: true }, 1).doc;
    expect(pts(dOn)).toBeGreaterThan(pts(dOff));
    expect(dOn.pages[0]?.strokes.length).toBeGreaterThan(dOff.pages[0]?.strokes.length ?? 0);
  });

  test("Verbindung < 3 mm wird mit dem Hauptstrich verschmolzen (t fortlaufend)", () => {
    // Fixture: Bogen von (0,0) nach (1,0), entry = Anfang, exit = Ende, advance 1
    const v = (id: string) => ({
      id,
      strokes: [
        {
          points: [
            { x: 0, y: 0, t: 0, p: 0.5 },
            { x: 0.5, y: -1, t: 8, p: 0.6 },
            { x: 1, y: 0, t: 16, p: 0.5 },
          ],
        },
      ],
      advance: 1,
      entry: { x: 0, y: 0 },
      exit: { x: 1, y: 0 },
      bbox: { x: 0, y: -1, w: 1, h: 1 },
    });
    const fixture: GlyphLibrary = {
      ...lib,
      glyphs: [
        {
          key: "n",
          kind: "char",
          variants: [
            v("aaaaaaaa-0000-4000-8000-000000000001"),
            v("aaaaaaaa-0000-4000-8000-000000000002"),
          ],
        },
      ],
    };
    const off = layout(parse("nnnn"), blank, fixture, { neatness: 1 }, 1).doc;
    const on = layout(parse("nnnn"), blank, fixture, { neatness: 1, connections: true }, 1).doc;
    expect(off.pages[0]?.strokes.length).toBe(4);
    expect(on.pages[0]?.strokes.length).toBe(1);
    const s = on.pages[0]?.strokes[0];
    expect(s?.points.length).toBeGreaterThan(12);
    const ts = s?.points.map((p) => p.t) ?? [];
    for (let i = 1; i < ts.length; i++) expect(ts[i]!).toBeGreaterThan(ts[i - 1]!);
    expect(s?.points.every((p) => p.p !== undefined)).toBe(true);
    expect(InkDocument.safeParse(on).success).toBe(true);
  });
});

describe("Umbruch und Blöcke", () => {
  test("langer Text wird mehrseitig, newpage erzwingt neue Seite", () => {
    const { doc, events } = traced(lorem(6000), squared);
    expect(doc.pages.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...events.map((e) => e.page))).toBe(doc.pages.length - 1);
    for (const p of doc.pages)
      expect(p.background).toEqual({ kind: "paper", paper: squared.paper });
    const np = traced("Vorher\n\n>>\n\nNachher", blank);
    expect(np.doc.pages.length).toBe(2);
    const pages = np.events.map((e) => e.page);
    expect(pages.slice(0, 6).every((p) => p === 0)).toBe(true);
    expect(pages.slice(6).every((p) => p === 1)).toBe(true);
  });

  test("Zeilen liegen innerhalb der Satzbreite", () => {
    const { doc } = layout(parse(lorem(1500)), squared, lib, {}, 3);
    for (const s of doc.pages[0]?.strokes ?? [])
      for (const p of s.points) {
        expect(p.x).toBeGreaterThan(15);
        expect(p.x).toBeLessThan(210 - 15 + 2);
      }
  });

  test("Wort länger als die Zeile → hart umbrochen + word_too_long", () => {
    const word = "Donaudampfschifffahrtsgesellschaftskapitänsmütze".repeat(3);
    const ast = parse(`Kurz ${word} Ende`);
    const { warnings, events } = traced(`Kurz ${word} Ende`, blank);
    const w = warnings.find((x) => x.code === "word_too_long");
    expect(w).toBeDefined();
    expect(ast.source.slice(w!.span!.start, w!.span!.end)).toBe(word);
    expect(events.length).toBe(4 + word.length + 4);
    expect(new Set(events.map((e) => e.rowBaselineY)).size).toBeGreaterThanOrEqual(3);
  });

  test("harter Zeilenumbruch und Leerzeile zwischen Blöcken", () => {
    const rowsOf = (t: string) =>
      [...new Set(traced(t, squared, { neatness: 1 }).events.map((e) => e.rowBaselineY))].sort(
        (a, b) => a - b,
      );
    expect(rowsOf("eins\nzwei")).toEqual([30, 45]);
    expect(rowsOf("eins\n\nzwei")).toEqual([30, 60]);
  });

  test("Liste, Aufgabe, Regel, Überschriften und Mathe-Platzhalter", () => {
    const { warnings, events, doc } = traced(SAMPLE, blank, { neatness: 1 });
    // Phase 2: `$x^2$` wird als Formel gesetzt, keine Warnung mehr
    expect(warnings.map((w) => w.code)).toEqual([]);
    expect(InkDocument.safeParse(doc).success).toBe(true);
    // Listen-Einzug 5 mm (Bullet) bzw. ≥ 7 mm (nummeriert), Label „a)“ am Rand
    expect(events.length).toBeGreaterThan(100);
    const lst = traced("- eins\n- zwei\n\n1. erst\n\nb) Text", blank, { neatness: 1 }).events;
    const keys = lst.map((e) => e.key).join("");
    expect(keys).toBe("einszwei1.erstb)Text");
    const at = (i: number) => lst[i]?.x ?? Number.NaN;
    expect(at(0)).toBeCloseTo(20, 6); // Bullet-Einzug 5 mm
    expect(at(4)).toBeCloseTo(20, 6);
    expect(at(8)).toBeCloseTo(15, 6); // Nummer am Rand
    expect(at(10)).toBeCloseTo(22, 6); // nummeriert: 7 mm
    expect(at(14)).toBeCloseTo(15, 6); // Aufgabenlabel am Rand
    expect(at(16)).toBeGreaterThan(at(15) + 2); // Inhalt ≥ Labelbreite + 2 mm
    // Phase 2: ein arithmetic-Block wird im (virtuellen) 5-mm-Raster gesetzt
    const arith = layout(
      {
        blocks: [
          {
            type: "arithmetic",
            rows: [{ kind: "digits", cells: ["1", "2"] }],
            span: { start: 0, end: 5 },
          },
        ],
        warnings: [],
        source: "12345",
      },
      blank,
      lib,
      {},
      1,
    );
    expect(arith.warnings).toEqual([]);
    expect(arith.doc.pages[0]?.strokes.length).toBeGreaterThan(0);
  });
});

describe("Feld-Targets", () => {
  test("Text in Feldern, Überlauf ohne Zusatzseiten", () => {
    const fields: FieldBox[] = [
      {
        id: "f1",
        pageIndex: 0,
        kind: "line",
        rect: { x: 20, y: 40, w: 120, h: 8 },
        order: 0,
        text: "Antwort eins",
      },
      {
        id: "f2",
        pageIndex: 1,
        kind: "box",
        rect: { x: 20, y: 60, w: 60, h: 20 },
        order: 1,
        text: lorem(400),
      },
      {
        id: "f3",
        pageIndex: 0,
        kind: "line",
        rect: { x: 20, y: 80, w: 50, h: 3 },
        order: 2,
        text: "zu klein",
      },
    ];
    const target: LayoutTarget = { kind: "fields", fields, pageSize: A4 };
    const { doc, overflow, warnings, events } = traced("", target);
    expect(InkDocument.safeParse(doc).success).toBe(true);
    expect(doc.pages.length).toBe(2);
    const p0 = doc.pages[0]?.strokes.flatMap((s) => s.points) ?? [];
    expect(p0.length).toBeGreaterThan(0);
    for (const p of p0) {
      expect(p.x).toBeGreaterThan(19);
      expect(p.x).toBeLessThan(141);
    }
    expect(
      // Grundlinie = Unterkante (48) − halbe Stiftbreite (0,25), Spec 04 §7.1
      events.filter((e) => e.page === 0).every((e) => Math.abs(e.rowBaselineY - 47.75) < 1e-9),
    ).toBe(true);
    expect(overflow.length).toBe(2);
    expect(warnings.filter((w) => w.code === "overflow").length).toBe(2);
    expect(overflow[1]).toEqual({ start: 0, end: "zu klein".length });
  });
});

test("200-Seiten-Grenze: Rest als overflow", () => {
  const text = ">>\n\nx\n\n".repeat(205);
  const { doc, overflow, warnings } = layout(parse(text), blank, lib, {}, 1);
  expect(doc.pages.length).toBe(200);
  expect(overflow.length).toBe(1);
  expect(warnings.filter((w) => w.code === "overflow").length).toBe(1);
  expect(InkDocument.safeParse(doc).success).toBe(true);
});

test("Snapshot: Hash für festen Text, Seed 42, Demo-Bibliothek", () => {
  const { doc } = layout(parse(SAMPLE), squared, createDemoLibrary(1), {}, 42);
  const hash = hashString(JSON.stringify(doc)).toString(16).padStart(8, "0");
  // ENGINE_VERSION 0.3.0: nur provenance.engineVersion geändert (Striche identisch, vorher 50faf0ed)
  expect(hash).toMatchInlineSnapshot(`"1284b37c"`);
});
