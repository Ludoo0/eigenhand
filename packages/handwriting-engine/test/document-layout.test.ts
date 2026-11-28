/**
 * Schrift & Layout pro Dokument (`resolveLayoutOptions` + `layout()`): Misch-Reihenfolge,
 * Regressions-Hash ohne Dokument-Layout, Wirkung jeder Option, Grenzwerte, Determinismus, Performance.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { type GlyphLibrary, hashString, type PageSize, type PaperSpec } from "@gng/ink-core";
import { parse } from "@gng/markup";
import { paperGeometry } from "@gng/paper/geometry";
import {
  createDemoLibrary,
  type DocumentLayoutInput,
  type EngineParams,
  LAYOUT_FIELD_PATHS,
  type LayoutResult,
  type LayoutTraceEvent,
  layout,
  layoutFieldApplies,
  loadMathSupport,
  MIN_TEXT_AREA_MM,
  type ProfileMetrics,
  type ProfileStyle,
  profileMetricsToParams,
  type ResolveLayoutInput,
  resolveLayoutOptions,
} from "../src/index.ts";

beforeAll(() => loadMathSupport());

// ---------------------------------------------------------------------------------------------
// Helfer
// ---------------------------------------------------------------------------------------------

const A4: PageSize = { widthMm: 210, heightMm: 297 };
const A5: PageSize = { widthMm: 148, heightMm: 210 };
const PEN = { color: "#1E3A8A", widthMm: 0.5 };
const SEED = 42;
const lib = createDemoLibrary(7);

const BLANK: PaperSpec = { kind: "blank" };
const SQUARED: PaperSpec = { kind: "squared", cellMm: 5, marginMm: 0 };
const L1: PaperSpec = { kind: "ruled", lineatur: "L1", marginMm: 0 };
const ADULT: PaperSpec = { kind: "ruled", lineatur: "adult", marginMm: 0 };
const DOTTED: PaperSpec = { kind: "dotted", pitchMm: 5 };
const PAPERS: [string, PaperSpec][] = [
  ["blank", BLANK],
  ["squared", SQUARED],
  ["ruled L1", L1],
  ["ruled adult", ADULT],
  ["dotted", DOTTED],
];

const EMPTY_LAYOUT: DocumentLayoutInput = { text: {}, spacing: {}, margins: {}, style: {} };
const STYLE: ProfileStyle = {
  neatness: 0.3,
  sizeScale: 1.1,
  slantDeg: 6,
  spacingScale: 1.2,
  fatigue: 0.2,
};
const METRICS: ProfileMetrics = {
  wordSpacingMm: { mean: 3.4, sigma: 0.5 },
  lineDriftMm: 0.6,
  speedMmPerS: 40,
  meanStrokeWidthMm: 0.42,
  sentencesUsed: 5,
  sentencesTotal: 6,
};

const libWith = (profile?: ProfileMetrics): GlyphLibrary => ({
  ...lib,
  metrics: { ...lib.metrics, ...(profile ? { profile } : {}) },
});

function resolve(
  paper: PaperSpec,
  documentLayout: DocumentLayoutInput | null | undefined,
  extra: Partial<ResolveLayoutInput> = {},
  size: PageSize = A4,
) {
  return resolveLayoutOptions({
    library: lib,
    paper,
    size,
    pen: PEN,
    ...(documentLayout !== undefined ? { documentLayout } : {}),
    ...extra,
  });
}

type Resolved = ReturnType<typeof resolve>;
type Run = LayoutResult & { events: LayoutTraceEvent[] };

function run(text: string, r: Resolved, library: GlyphLibrary = lib): Run {
  const events: LayoutTraceEvent[] = [];
  const res = layout(parse(text), r.target, library, r.params, SEED, {
    trace: (e) => events.push(e),
  });
  return { ...res, events };
}

const go = (
  text: string,
  paper: PaperSpec,
  doc: DocumentLayoutInput | null | undefined,
  extra: Partial<ResolveLayoutInput> = {},
  size: PageSize = A4,
): Run => run(text, resolve(paper, doc, extra, size));

const hashDoc = (r: LayoutResult): number => hashString(JSON.stringify(r.doc.pages));

/** Strichkoordinaten ohne Hash-Rauschen: alle Punkte aller Seiten. */
const strokesJson = (r: LayoutResult): string => JSON.stringify(r.doc.pages);

interface Line {
  page: number;
  y: number;
  minX: number;
  maxX: number;
  n: number;
}

/** Textzeilen nach (Seite, Zeilen-Grundlinie). */
function lines(r: Run, source: LayoutTraceEvent["source"] = "text"): Line[] {
  const map = new Map<string, Line>();
  for (const e of r.events) {
    if ((e.source ?? "text") !== source) continue;
    const key = `${e.page}|${e.rowBaselineY.toFixed(3)}`;
    const x1 = e.ink?.x1 ?? e.x;
    const l = map.get(key);
    if (l) {
      l.minX = Math.min(l.minX, e.x);
      l.maxX = Math.max(l.maxX, x1);
      l.n++;
    } else map.set(key, { page: e.page, y: e.rowBaselineY, minX: e.x, maxX: x1, n: 1 });
  }
  return [...map.values()].sort((a, b) => a.page - b.page || a.y - b.y);
}

const near = (a: number, b: number, tol = 0.01): boolean => Math.abs(a - b) <= tol;
const onGrid = (v: number, step: number, tol = 0.01): boolean => {
  const k = Math.round(v / step);
  return near(v, k * step, tol);
};
const pages = (r: Run): number => r.doc.pages.length;
const inkWidth = (r: Run): number => {
  const l = lines(r);
  return Math.max(...l.map((x) => x.maxX)) - Math.min(...l.map((x) => x.minX));
};
const meanInkHeight = (r: Run, key: string): number => {
  const hs = r.events
    .filter((e) => e.key === key && e.ink)
    .map((e) => (e.ink?.y1 ?? 0) - (e.ink?.y0 ?? 0));
  return hs.reduce((a, b) => a + b, 0) / hs.length;
};

const geoBaselines = (paper: PaperSpec): number[] => {
  const g = paperGeometry(paper, A4);
  if (g.kind !== "ruled") throw new Error("liniert erwartet");
  return g.baselines;
};
const geoPitch = (paper: PaperSpec): number => {
  const g = paperGeometry(paper, A4);
  if (g.kind !== "ruled") throw new Error("liniert erwartet");
  return g.pitchMm;
};

const lorem = (n: number): string => {
  const words =
    "Heute schreiben wir einen langen Text über Bäume, Flüsse und Berge im Sommer. Kinder lernen gern neue Wörter und üben fleißig".split(
      " ",
    );
  let s = "";
  for (let i = 0; s.length < n; i++) s += `${words[i % words.length]} `;
  return s.slice(0, n).trim();
};

const MIXED = [
  "# Überschrift",
  "",
  `Erster Absatz mit etwas Text. ${lorem(260)}`,
  "",
  "Zweiter Absatz, kurz.",
  "",
  "- eins",
  "- zwei",
  "",
  "a) Aufgabe mit Text",
  "",
  "```rechnen\n  345\n+ 678\n-----\n```",
  "",
  "Schluss.",
].join("\n");

const PARAS = "Erster Absatz.\n\nZweiter Absatz.\n\nDritter Absatz.";

/** Kopie der bisherigen App-Abbildung (`toEngineParams` / `buildEngineParams`). */
function oldParams(
  library: GlyphLibrary,
  style: ProfileStyle | null,
  metrics: ProfileMetrics | null,
  pen = PEN,
): Partial<EngineParams> {
  const measured = metrics ? profileMetricsToParams(metrics) : {};
  const penOut = {
    color: pen.color,
    widthMm: metrics && pen.widthMm === 0.5 ? metrics.meanStrokeWidthMm : pen.widthMm,
  };
  if (!style) return metrics ? { ...measured, pen: penOut } : { pen: penOut };
  const xHeightMm = library.metrics.xHeightMm * style.sizeScale;
  const out: Partial<EngineParams> = {
    ...measured,
    neatness: style.neatness,
    slantDeg: style.slantDeg,
    fatigue: style.fatigue,
    xHeightMm,
    pen: penOut,
  };
  if (style.spacingScale !== 1 || measured.wordSpacingMm) {
    const base = measured.wordSpacingMm ?? { mean: 1.1 * xHeightMm, sigma: 0.2 * xHeightMm };
    out.wordSpacingMm = {
      mean: base.mean * style.spacingScale,
      sigma: base.sigma * style.spacingScale,
    };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// 1) Misch-Reihenfolge und Äquivalenz zur alten Abbildung
// ---------------------------------------------------------------------------------------------

describe("Misch-Reihenfolge: Metriken < Profil-Stil < Dokument-Layout", () => {
  test("neatness: Dokument 0,9 schlägt Profil 0,3; ohne Dokument 0,3; ohne Stil undefined", () => {
    const style = { ...STYLE, neatness: 0.3 };
    expect(
      resolve(BLANK, { style: { neatness: 0.9 } }, { profileStyle: style }).params.neatness,
    ).toBe(0.9);
    expect(resolve(BLANK, null, { profileStyle: style }).params.neatness).toBe(0.3);
    expect(resolve(BLANK, undefined, { profileStyle: style }).params.neatness).toBe(0.3);
    expect(resolve(BLANK, EMPTY_LAYOUT).params.neatness).toBeUndefined();
    expect(resolve(BLANK, { style: { neatness: 0.9 } }).params.neatness).toBe(0.9);
  });

  test("Metriken: Wortabstand/Drift/Stift vorhanden, Profil-Stil überschreibt, Dokument zuletzt", () => {
    const m = resolve(BLANK, null, { profileMetrics: METRICS });
    expect(m.params.wordSpacingMm).toEqual({ mean: 3.4, sigma: 0.5 });
    expect(m.params.lineDriftMm).toBe(0.6);
    expect(m.params.pen?.widthMm).toBe(0.42);
    // Metriken aus der Bibliothek, wenn nicht explizit übergeben
    const fromLib = resolve(BLANK, null, { library: libWith(METRICS) });
    expect(fromLib.params).toEqual(m.params);
    // Stil spreizt den gemessenen Wortabstand
    const s = resolve(BLANK, null, { profileMetrics: METRICS, profileStyle: STYLE });
    expect(s.params.wordSpacingMm).toEqual({ mean: 3.4 * 1.2, sigma: 0.5 * 1.2 });
    expect(s.params.neatness).toBe(0.3);
    // Dokument-Stil gewinnt
    const d = resolve(
      BLANK,
      { style: { neatness: 0.9, slantDeg: -12 } },
      { profileMetrics: METRICS, profileStyle: STYLE },
    );
    expect(d.params.neatness).toBe(0.9);
    expect(d.params.slantDeg).toBe(-12);
    expect(d.params.lineDriftMm).toBe(0.6);
  });

  test("Stift: 0,5 mm = gemessene Breite, andere Breite bleibt", () => {
    expect(resolve(BLANK, null, { profileMetrics: METRICS }).params.pen?.widthMm).toBe(0.42);
    expect(
      resolve(BLANK, null, { profileMetrics: METRICS, pen: { color: "#000000", widthMm: 0.8 } })
        .params.pen,
    ).toEqual({ color: "#000000", widthMm: 0.8 });
  });

  const inputs: [string, ProfileStyle | null, ProfileMetrics | null, typeof PEN][] = [
    ["nichts", null, null, PEN],
    ["nur Stil", STYLE, null, PEN],
    ["nur Metriken", null, METRICS, PEN],
    ["Stil + Metriken", STYLE, METRICS, PEN],
    ["Stil, spacing 1", { ...STYLE, spacingScale: 1, slantDeg: -4 }, null, PEN],
    [
      "Stil + dicker Stift",
      { ...STYLE, sizeScale: 0.9 },
      METRICS,
      { color: "#111111", widthMm: 0.8 },
    ],
  ];
  for (const [name, style, metrics, pen] of inputs)
    for (const [dname, doc] of [
      ["leer", EMPTY_LAYOUT],
      ["null", null],
      ["fehlend", undefined],
    ] as const)
      test(`Äquivalenz zur alten Abbildung: ${name}, Dokument ${dname}`, () => {
        const r = resolve(BLANK, doc, {
          profileStyle: style,
          profileMetrics: metrics,
          pen,
          library: lib,
        });
        expect(r.params).toEqual(oldParams(lib, style, metrics, pen));
        expect(r.target).toEqual({ kind: "paper", paper: BLANK, size: A4 });
        expect(r.ignored).toEqual([]);
        expect(r.adjusted).toEqual([]);
      });

  test("slantDeg: im Profil auf ±10 geklemmt, im Dokument bis ±45", () => {
    expect(resolve(BLANK, null, { profileStyle: { ...STYLE, slantDeg: 30 } }).params.slantDeg).toBe(
      10,
    );
    expect(
      resolve(BLANK, null, { profileStyle: { ...STYLE, slantDeg: -30 } }).params.slantDeg,
    ).toBe(-10);
    expect(
      resolve(BLANK, { style: { slantDeg: 30 } }, { profileStyle: { ...STYLE, slantDeg: 3 } })
        .params.slantDeg,
    ).toBe(30);
    // Engine klemmt bei ±45
    const r = resolve(BLANK, { style: { slantDeg: 44 } });
    expect(r.params.slantDeg).toBe(44);
  });
});

// ---------------------------------------------------------------------------------------------
// 2) Regressions-Hash ohne Dokument-Layout
// ---------------------------------------------------------------------------------------------

describe("Regression: leeres Dokument-Layout = bisherige Ausgabe (Hash)", () => {
  const regPapers: [string, PaperSpec][] = [
    ["blank", BLANK],
    ["squared", SQUARED],
    ["ruled L1", L1],
    ["ruled adult", ADULT],
    ["dotted", DOTTED],
  ];
  const variants: [string, ProfileStyle | null, ProfileMetrics | null][] = [
    ["ohne Profil", null, null],
    ["Stil + Metriken", STYLE, METRICS],
  ];
  for (const [pname, paper] of regPapers)
    for (const [vname, style, metrics] of variants)
      test(`${pname}, ${vname}`, () => {
        const library = libWith(metrics ?? undefined);
        const direct = layout(
          parse(MIXED),
          { kind: "paper", paper, size: A4 },
          library,
          oldParams(library, style, metrics),
          SEED,
        );
        const h = hashDoc(direct);
        for (const doc of [EMPTY_LAYOUT, null, undefined]) {
          const r = resolve(paper, doc, {
            library,
            profileStyle: style,
            profileMetrics: metrics,
          });
          const via = layout(parse(MIXED), r.target, library, r.params, SEED);
          expect(hashDoc(via)).toBe(h);
        }
        expect(direct.doc.pages[0]?.strokes.length).toBeGreaterThan(100);
      });
});

// ---------------------------------------------------------------------------------------------
// 3) ignored je Papiertyp
// ---------------------------------------------------------------------------------------------

describe("ignored je Papiertyp", () => {
  const ALL: DocumentLayoutInput = {
    text: { xHeightMm: 4, lineSpacing: 1.3, karoCells: 2, lineStep: 2 },
    spacing: { wordScale: 1.2, letterMm: 0.3, paragraphMm: 5 },
    margins: { topMm: 25, bottomMm: 15, leftMm: 20, rightMm: 18, firstLineIndentMm: 6 },
    style: { neatness: 0.7, slantDeg: 5, connected: false },
  };
  const expected: Record<string, string[]> = {
    blank: ["text.karoCells", "text.lineStep"],
    dotted: ["text.karoCells", "text.lineStep"],
    squared: ["text.xHeightMm", "text.lineSpacing"],
    ruled: ["text.xHeightMm", "text.lineSpacing", "text.karoCells"],
  };
  for (const [name, paper] of PAPERS)
    test(`${name}: ignorierte Felder`, () => {
      expect(resolve(paper, ALL).ignored).toEqual(expected[paper.kind] as never);
      for (const f of LAYOUT_FIELD_PATHS)
        expect(layoutFieldApplies(paper.kind, f)).toBe(!(expected[paper.kind] ?? []).includes(f));
    });

  for (const [name, paper] of PAPERS)
    test(`${name}: ignorierte Felder ändern die Ausgabe nicht`, () => {
      const ign = resolve(paper, ALL).ignored;
      // ALL ohne ignorierte Felder
      const kept = structuredClone(ALL) as Record<string, Record<string, unknown>>;
      for (const f of ign) {
        const [g, k] = f.split(".") as [string, string];
        delete (kept[g] as Record<string, unknown>)[k];
      }
      const a = go(MIXED, paper, ALL);
      const b = go(MIXED, paper, kept as DocumentLayoutInput);
      expect(hashDoc(a)).toBe(hashDoc(b));
    });
});

// ---------------------------------------------------------------------------------------------
// 4) Jede Option wirkt messbar
// ---------------------------------------------------------------------------------------------

describe("Optionen wirken", () => {
  test("linker Rand verschiebt den Zeilenanfang; rechter Rand verkürzt Zeilen", () => {
    const text = lorem(400);
    const a = go(text, BLANK, null);
    const b = go(text, BLANK, { margins: { leftMm: 40 } });
    const l0 = lines(a)[0] as Line;
    const l1 = lines(b)[0] as Line;
    expect(l1.minX - l0.minX).toBeGreaterThan(20);
    expect(l1.minX - l0.minX).toBeLessThan(30);
    const c = go(text, BLANK, { margins: { rightMm: 80 } });
    expect(Math.max(...lines(c).map((l) => l.maxX))).toBeLessThanOrEqual(210 - 80 + 1);
    expect(lines(c).length).toBeGreaterThan(lines(a).length);
  });

  test("oberer Rand verschiebt die erste Grundlinie um genau die Differenz", () => {
    const a = go("Hallo Welt", BLANK, null);
    const b = go("Hallo Welt", BLANK, { margins: { topMm: 50 } });
    expect(near((lines(b)[0] as Line).y - (lines(a)[0] as Line).y, 30)).toBe(true);
  });

  test("unterer Rand: weniger Zeilen pro Seite", () => {
    const text = lorem(2500);
    const a = go(text, BLANK, null);
    const b = go(text, BLANK, { margins: { bottomMm: 80 } });
    const per = (r: Run) => lines(r).filter((l) => l.page === 0).length;
    expect(per(b)).toBeLessThan(per(a));
    for (const l of lines(b)) expect(l.y).toBeLessThanOrEqual(297 - 80 + 0.01);
  });

  test("firstLineIndentMm: nur erste Zeile eines Absatzes, nicht Listen/Überschriften/Aufgaben", () => {
    const text = `${lorem(300)}\n\n- Liste eins\n\n# Titel\n\na) Aufgabe\n\n${lorem(300)}`;
    const a = go(text, BLANK, null);
    const b = go(text, BLANK, { margins: { firstLineIndentMm: 12 } });
    const la = lines(a);
    const lb = lines(b);
    expect(lb.length).toBeGreaterThanOrEqual(la.length);
    // Absatz 1: erste Zeile eingerückt, zweite nicht
    expect(lb[0]?.minX).toBeGreaterThan((la[0]?.minX as number) + 8);
    expect(near(lb[1]?.minX as number, la[1]?.minX as number, 1.6)).toBe(true);
    // Beginn des Folgeabsatzes: gleiche Zeile am Ende eingerückt
    // Liste, Überschrift, Aufgabe: x der ersten Zeile unverändert (Zeilenanfang-Mittelwert)
    const skipped = (r: Run) =>
      r.events.filter((e) => e.key === "L" || e.key === "T" || e.key === "A");
    expect(skipped(b).length).toBeGreaterThan(0);
    const minAt = (r: Run, key: string) =>
      Math.min(
        ...skipped(r)
          .filter((e) => e.key === key)
          .map((e) => e.x),
      );
    for (const key of ["L", "T", "A"]) expect(near(minAt(b, key), minAt(a, key), 2)).toBe(true);
    // keine eingerückte Zeile ohne Absatzanfang: Anzahl deutlich eingerückter Zeilen = 2 Absätze
    const base = Math.min(...la.map((l) => l.minX));
    const indented = lb.filter((l) => l.minX > base + 8);
    expect(indented.length).toBe(2);
  });

  test("paragraphMm auf leerem Papier: Abstand wächst um genau den Wert", () => {
    const a = lines(go(PARAS, BLANK, null));
    const b = lines(go(PARAS, BLANK, { spacing: { paragraphMm: 7.3 } }));
    expect(a.length).toBe(3);
    expect(near((b[1]?.y as number) - (a[1]?.y as number), 7.3)).toBe(true);
    expect(near((b[2]?.y as number) - (a[2]?.y as number), 14.6)).toBe(true);
  });

  const snapCases: [string, PaperSpec, number][] = [
    ["liniert adult", ADULT, geoPitch(ADULT)],
    ["liniert L1", L1, geoPitch(L1)],
    ["kariert", SQUARED, 5],
    ["gepunktet", DOTTED, 5],
  ];
  for (const [name, paper, snap] of snapCases)
    test(`paragraphMm auf ${name}: ganze Raster-Einheiten, Grundlinien bleiben im Raster`, () => {
      const a = lines(go(PARAS, paper, null));
      const b = lines(go(PARAS, paper, { spacing: { paragraphMm: snap * 2.4 } }));
      expect(b.length).toBe(3);
      const d = (b[1]?.y as number) - (a[1]?.y as number);
      expect(d).toBeGreaterThan(0);
      expect(onGrid(d, snap, 0.02)).toBe(true);
      expect(near(Math.round(d / snap), 2)).toBe(true);
      if (paper.kind === "ruled") {
        const bl = geoBaselines(paper);
        for (const l of b) expect(bl.some((y) => near(y, l.y))).toBe(true);
      } else if (paper.kind === "squared") for (const l of b) expect(onGrid(l.y, 5)).toBe(true);
      else {
        const g = paperGeometry(paper, A4);
        if (g.kind !== "dotted") throw new Error("dotted");
        for (const l of b) expect(g.ys.some((y) => near(y, l.y))).toBe(true);
      }
    });

  test("letterMm: Wortbreite wächst", () => {
    const base = inkWidth(go("Schreibmaschine", BLANK, null));
    const wide = inkWidth(go("Schreibmaschine", BLANK, { spacing: { letterMm: 1 } }));
    const narrow = inkWidth(go("Schreibmaschine", BLANK, { spacing: { letterMm: -0.5 } }));
    expect(wide - base).toBeGreaterThan(8);
    expect(base - narrow).toBeGreaterThan(3);
  });

  test("wordScale: Wortabstände wachsen (mit und ohne Profil-Stil)", () => {
    const text = "a b c d e f g h i j";
    for (const extra of [{}, { profileStyle: STYLE }] as Partial<ResolveLayoutInput>[]) {
      const base = inkWidth(go(text, BLANK, null, extra));
      const wide = inkWidth(go(text, BLANK, { spacing: { wordScale: 2 } }, extra));
      const tight = inkWidth(go(text, BLANK, { spacing: { wordScale: 0.5 } }, extra));
      expect(wide).toBeGreaterThan(base + 10);
      expect(tight).toBeLessThan(base - 3);
    }
  });

  test("xHeightMm: Glyphen größer (blank/dotted); gepunktet Grundlinien auf Punktreihen", () => {
    for (const paper of [BLANK, DOTTED]) {
      const mk = (x: number) =>
        go("xxxxxxxxxxxx", paper, { text: { xHeightMm: x }, style: { neatness: 0 } });
      const small = mk(2.5);
      const big = mk(6);
      expect(meanInkHeight(big, "x")).toBeGreaterThan(meanInkHeight(small, "x") * 1.8);
      expect(meanInkHeight(big, "x")).toBeGreaterThan(5);
    }
    const g = paperGeometry(DOTTED, A4);
    if (g.kind !== "dotted") throw new Error("dotted");
    for (const x of [2.5, 4, 6, 8])
      for (const l of lines(go(lorem(300), DOTTED, { text: { xHeightMm: x } })))
        expect(g.ys.some((y) => near(y, l.y))).toBe(true);
  });

  test("lineSpacing: Zeilenabstand × Faktor auf blank; dotted auf Punkte gerundet", () => {
    const text = lorem(500);
    const pitch = (r: Run) => {
      const l = lines(r);
      return (l[1]?.y as number) - (l[0]?.y as number);
    };
    const base = pitch(go(text, BLANK, null));
    expect(near(pitch(go(text, BLANK, { text: { lineSpacing: 1.5 } })), base * 1.5)).toBe(true);
    expect(near(pitch(go(text, BLANK, { text: { lineSpacing: 0.8 } })), base * 0.8)).toBe(true);
    const dBase = pitch(go(text, DOTTED, null));
    const d2 = pitch(go(text, DOTTED, { text: { lineSpacing: 2 } }));
    expect(d2).toBeGreaterThan(dBase);
    expect(onGrid(d2, 5, 0.02)).toBe(true);
  });

  test("neatness / slantDeg / connected ändern die Ausgabe", () => {
    const base = strokesJson(go(MIXED, BLANK, null));
    for (const doc of [
      { style: { neatness: 1 } },
      { style: { neatness: 0 } },
      { style: { slantDeg: 20 } },
      { style: { slantDeg: -20 } },
      { style: { connected: true } },
    ] as DocumentLayoutInput[])
      expect(strokesJson(go(MIXED, BLANK, doc))).not.toBe(base);
    const strokeCount = (r: Run) => r.doc.pages.reduce((n, p) => n + p.strokes.length, 0);
    const conn = go(lorem(400), BLANK, { style: { connected: true } });
    const plain = go(lorem(400), BLANK, { style: { connected: false } });
    expect(strokeCount(conn)).toBeLessThanOrEqual(strokeCount(plain));
    expect(strokesJson(conn)).not.toBe(strokesJson(plain));
  });

  test("slantDeg 30 verschiebt die Oberkante eines Buchstabens nach rechts", () => {
    const a = go("llllllll", BLANK, { style: { slantDeg: 0, neatness: 0 } });
    const b = go("llllllll", BLANK, { style: { slantDeg: 30, neatness: 0 } });
    const cx = (r: Run) => {
      const e = r.events.filter((x) => x.ink);
      return e.reduce((s, x) => s + ((x.ink?.x1 ?? 0) - x.x), 0) / e.length;
    };
    expect(cx(b)).toBeGreaterThan(cx(a));
  });
});

// ---------------------------------------------------------------------------------------------
// 5) Karo
// ---------------------------------------------------------------------------------------------

describe("Karo: karoCells und lineStep", () => {
  const text = lorem(700);
  const baselines = (doc: DocumentLayoutInput) =>
    lines(go(text, SQUARED, doc)).filter((l) => l.page === 0);

  test("karoCells 2: x-Höhe = Kästchen, Grundlinien auf Kästchenlinien, Abstand 4 Kästchen", () => {
    const r = go("xxxxxxxxxx", SQUARED, { text: { karoCells: 2 }, style: { neatness: 0 } });
    const h = meanInkHeight(r, "x");
    expect(h).toBeGreaterThan(4);
    expect(h).toBeLessThan(5.6);
    const l = baselines({ text: { karoCells: 2 } });
    for (const x of l) expect(onGrid(x.y, 5)).toBe(true);
    for (let i = 1; i < l.length; i++)
      expect(near((l[i]?.y as number) - (l[i - 1]?.y as number), 20)).toBe(true);
  });

  test("karoCells 1 (Standard): Abstand 3 Kästchen; lineStep 2: 6 bzw. 8 Kästchen", () => {
    const cases: [DocumentLayoutInput, number][] = [
      [{}, 15],
      [{ text: { karoCells: 1 } }, 15],
      [{ text: { karoCells: 1, lineStep: 2 } }, 30],
      [{ text: { karoCells: 2 } }, 20],
      [{ text: { karoCells: 2, lineStep: 2 } }, 40],
    ];
    for (const [doc, pitch] of cases) {
      const l = baselines(doc);
      expect(l.length).toBeGreaterThan(3);
      for (const x of l) expect(onGrid(x.y, 5)).toBe(true);
      for (let i = 1; i < l.length; i++)
        expect(near((l[i]?.y as number) - (l[i - 1]?.y as number), pitch)).toBe(true);
    }
  });

  test("Rechnen mit karoCells 2 + lineStep 2: jede Ziffer im Kästchen", () => {
    const r = go("```rechnen\n  345\n+ 678\n-----\n```", SQUARED, {
      text: { karoCells: 2, lineStep: 2 },
    });
    const ev = r.events.filter((e) => e.source === "arithmetic" && e.cell && e.ink);
    expect(ev.length).toBeGreaterThan(6);
    for (const e of ev) {
      const c = e.cell as NonNullable<typeof e.cell>;
      const ink = e.ink as NonNullable<typeof e.ink>;
      expect(onGrid(c.x, 5, 1e-3)).toBe(true);
      expect(onGrid(c.y, 5, 1e-3)).toBe(true);
      expect(near(c.w, 5, 1e-3) && near(c.h, 5, 1e-3)).toBe(true);
      expect(ink.x0).toBeGreaterThanOrEqual(c.x - 1e-6);
      expect(ink.x1).toBeLessThanOrEqual(c.x + c.w + 1e-6);
      expect(ink.y0).toBeGreaterThanOrEqual(c.y - 1e-6);
      expect(ink.y1).toBeLessThanOrEqual(c.y + c.h + 1e-6);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// 6) Liniert lineStep 2
// ---------------------------------------------------------------------------------------------

describe("Liniert: lineStep 2", () => {
  for (const [name, paper] of [
    ["L1", L1],
    ["adult", ADULT],
  ] as const)
    test(`${name}: jede zweite Papierlinie`, () => {
      const l = lines(go(lorem(3000), paper, { text: { lineStep: 2 } })).filter(
        (x) => x.page === 0,
      );
      const bl = geoBaselines(paper);
      const pitch = geoPitch(paper);
      expect(l.length).toBeGreaterThan(3);
      for (const x of l) expect(bl.some((y) => near(y, x.y))).toBe(true);
      for (let i = 1; i < l.length; i++)
        expect(near((l[i]?.y as number) - (l[i - 1]?.y as number), 2 * pitch, 0.02)).toBe(true);
      const one = lines(go(lorem(3000), paper, null)).filter((x) => x.page === 0);
      expect(one.length).toBeGreaterThanOrEqual(l.length);
      expect(pages(go(lorem(3000), paper, { text: { lineStep: 2 } }))).toBeGreaterThan(
        pages(go(lorem(3000), paper, null)),
      );
    });
});

// ---------------------------------------------------------------------------------------------
// 7) Grenzwerte
// ---------------------------------------------------------------------------------------------

describe("Grenzwerte", () => {
  const nothingBelow = (r: Run, size: PageSize, bottom: number) => {
    for (const l of lines(r)) expect(l.y).toBeLessThanOrEqual(size.heightMm - bottom + 0.01);
  };

  test("xHeightMm 8 + alle Ränder 0", () => {
    const doc: DocumentLayoutInput = {
      text: { xHeightMm: 8 },
      margins: { topMm: 0, bottomMm: 0, leftMm: 0, rightMm: 0 },
    };
    for (const paper of [BLANK, DOTTED]) {
      const r = go(lorem(1200), paper, doc);
      expect(r.doc.pages.length).toBeGreaterThan(1);
      nothingBelow(r, A4, 0);
      for (const l of lines(r)) expect(l.minX).toBeGreaterThanOrEqual(-1);
    }
  });

  test("alle Ränder 80 auf A5: adjusted, Satzbreite ≥ Minimum", () => {
    const r = resolve(
      BLANK,
      { margins: { topMm: 100, bottomMm: 100, leftMm: 80, rightMm: 80 } },
      {},
      A5,
    );
    expect(r.adjusted).toEqual([
      "margins.topMm",
      "margins.bottomMm",
      "margins.leftMm",
      "margins.rightMm",
    ]);
    const m = r.target.marginsMm as NonNullable<typeof r.target.marginsMm>;
    expect(A5.widthMm - m.left - m.right).toBeGreaterThanOrEqual(MIN_TEXT_AREA_MM.width - 1e-6);
    expect(A5.heightMm - m.top - m.bottom).toBeGreaterThanOrEqual(MIN_TEXT_AREA_MM.height - 1e-6);
    const run1 = run(lorem(1500), r);
    expect(pages(run1)).toBeGreaterThan(1);
    nothingBelow(run1, A5, m.bottom);
    // Ränder im Rahmen: nichts adjusted
    expect(resolve(BLANK, { margins: { leftMm: 10 } }, {}, A5).adjusted).toEqual([]);
  });

  test("lineStep 2 auf L1 mit langem Text: mehrere Seiten", () => {
    const r = go(lorem(3000), L1, { text: { lineStep: 2 } });
    expect(pages(r)).toBeGreaterThan(1);
    expect(pages(r)).toBeLessThan(15);
  });

  test("firstLineIndentMm 50 bei schmaler Satzbreite", () => {
    const doc: DocumentLayoutInput = {
      margins: { leftMm: 80, rightMm: 80, firstLineIndentMm: 50 },
    };
    const r = go(lorem(600), BLANK, doc);
    expect(pages(r)).toBeGreaterThan(0);
    expect(r.events.length).toBeGreaterThan(50);
    const r2 = go(lorem(600), BLANK, { margins: { firstLineIndentMm: 50 } });
    expect(lines(r2).length).toBeGreaterThan(3);
  });

  for (const ls of [0.7, 3])
    test(`lineSpacing ${ls}`, () => {
      for (const paper of [BLANK, DOTTED]) {
        const r = go(lorem(1500), paper, { text: { lineSpacing: ls } });
        expect(r.events.length).toBeGreaterThan(100);
        nothingBelow(r, A4, 10);
      }
    });

  for (const lm of [-1, 3])
    test(`letterMm ${lm}`, () => {
      const r = go(lorem(800), BLANK, { spacing: { letterMm: lm } });
      expect(r.events.length).toBeGreaterThan(100);
      expect(InkOk(r)).toBe(true);
    });

  test("paragraphMm 30 mit vielen kurzen Absätzen: Seitenumbruch, nichts unter dem Rand", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Absatz ${i + 1}.`).join("\n\n");
    for (const [, paper] of PAPERS) {
      const r = go(text, paper, { spacing: { paragraphMm: 30 } });
      expect(pages(r)).toBeGreaterThan(1);
      nothingBelow(r, A4, 10);
      expect(new Set(r.events.map((e) => e.key)).size).toBeGreaterThan(3);
    }
  });
});

function InkOk(r: Run): boolean {
  return r.doc.pages.every((p) =>
    p.strokes.every((s) => s.points.every((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y))),
  );
}

// ---------------------------------------------------------------------------------------------
// 8) Determinismus, 9) Performance
// ---------------------------------------------------------------------------------------------

const FULL: DocumentLayoutInput = {
  text: { xHeightMm: 4, lineSpacing: 1.2, karoCells: 2, lineStep: 1 },
  spacing: { wordScale: 1.3, letterMm: 0.2, paragraphMm: 6 },
  margins: { topMm: 22, bottomMm: 12, leftMm: 18, rightMm: 16, firstLineIndentMm: 8 },
  style: { neatness: 0.8, slantDeg: 7, connected: true },
};

test("Determinismus: gleiche Eingabe mit vollem Layout → identisches JSON", () => {
  for (const [, paper] of PAPERS) {
    const a = go(MIXED, paper, FULL, { profileStyle: STYLE, profileMetrics: METRICS });
    const b = go(MIXED, paper, FULL, { profileStyle: STYLE, profileMetrics: METRICS });
    expect(JSON.stringify(a.doc)).toBe(JSON.stringify(b.doc));
    expect(JSON.stringify(a.warnings)).toBe(JSON.stringify(b.warnings));
  }
});

test("Performance: 1 Seite (~1.500 Zeichen) mit vollem Layout auf adult < 40 ms (Median)", () => {
  const text = lorem(1500).replace(/\. /g, ".\n\n");
  const ast = parse(text);
  const r = resolve(ADULT, { ...FULL, text: { lineSpacing: 1, lineStep: 1 } });
  const once = () => layout(ast, r.target, lib, r.params, SEED);
  for (let i = 0; i < 3; i++) once();
  const times: number[] = [];
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now();
    once();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[5] as number;
  console.log(
    `layout 1.500 Zeichen, volles Layout, adult (${once().doc.pages.length} S.): Median ${median.toFixed(1)} ms`,
  );
  expect(median).toBeLessThan(40);
});
