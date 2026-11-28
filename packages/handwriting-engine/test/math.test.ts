/**
 * Mathe-Korpus (Spec 04 §6, Akzeptanzkriterien; Spec 03 §4): Warnungen, Überlappungen,
 * Bruchstrich-Geometrie, Determinismus und Cache-Unabhängigkeit.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { hashString } from "@gng/ink-core";
import { parse } from "@gng/markup";
import { loadMathSupport } from "../src/index.ts";
import { MATH_CORPUS } from "./math-corpus.ts";
import {
  type Box,
  overlapFraction,
  PAPERS,
  paperTarget,
  run,
  SQUARED,
  strokeBox,
} from "./math-helpers.ts";

beforeAll(async () => {
  await loadMathSupport();
});

/** Aufgaben, die bewusst Zeichen ohne Demo-Glyphe nutzen: id → erwartete fehlende Zeichen. */
const EXPECTED_MISSING: Record<string, string[]> = {
  // ± gibt es im Demo-Profil nicht; die Engine konstruiert es (Spec 04 §6)
  "display-pq": ["±"],
};

describe("Korpus: Größe und Zusammensetzung", () => {
  test("30 Aufgaben, eindeutige IDs, Klassen 3-10, >= 6 rechnen-Blöcke", () => {
    expect(MATH_CORPUS).toHaveLength(30);
    expect(new Set(MATH_CORPUS.map((t) => t.id)).size).toBe(30);
    for (const t of MATH_CORPUS) {
      expect(t.grade).toBeGreaterThanOrEqual(3);
      expect(t.grade).toBeLessThanOrEqual(10);
    }
    expect(MATH_CORPUS.filter((t) => t.text.includes("```rechnen")).length).toBeGreaterThanOrEqual(
      6,
    );
    expect(MATH_CORPUS.filter((t) => t.text.includes("$$")).length).toBeGreaterThanOrEqual(2);
  });
});

for (const paper of PAPERS) {
  describe(`Korpus auf ${paper.name}`, () => {
    for (const task of MATH_CORPUS) {
      test(`${task.id}: keine Warnungen, alles auf der Seite`, () => {
        const { doc, warnings } = run(task.text, paper.target, 42);
        const bad = warnings.filter((w) =>
          ["unsupported_tex", "overflow", "word_too_long"].includes(w.code),
        );
        expect(bad).toEqual([]);
        // missing_glyph nur für bewusst genutzte Zeichen ohne Demo-Glyphe
        const expected = EXPECTED_MISSING[task.id] ?? [];
        const missing = warnings.filter((w) => w.code === "missing_glyph");
        for (const w of missing)
          expect(expected.some((ch) => w.message.includes(`„${ch}“`))).toBe(true);
        for (const ch of expected)
          expect(missing.some((w) => w.message.includes(`„${ch}“`))).toBe(true);
        // sonst keine weiteren Warnungen
        expect(warnings.filter((w) => !["missing_glyph"].includes(w.code))).toEqual([]);
        // alle Punkte auf der Seite, endlich
        let strokes = 0;
        for (const page of doc.pages)
          for (const s of page.strokes) {
            strokes++;
            for (const p of s.points) {
              expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
              expect(p.x).toBeGreaterThanOrEqual(0);
              expect(p.x).toBeLessThanOrEqual(page.widthMm);
              expect(p.y).toBeGreaterThanOrEqual(0);
              expect(p.y).toBeLessThanOrEqual(page.heightMm);
            }
          }
        expect(strokes).toBeGreaterThan(5);
      });
    }
  });
}

/**
 * Toleranz (a): Schnittfläche zweier Glyph-Tintenboxen einer Formel <= 10 % der kleineren Box.
 * Gemessen über den ganzen Korpus (3 Papiere, Seed 42): 0 % (kein einziges Paar schneidet sich);
 * 10 % lässt Platz für Jitter/Seeds, echte Kollisionen (Zähler im Strich, Hochzahl in der
 * Basis, Zähler über Nenner) liegen bei > 30 %. Ausnahme: Wurzelzeichen. Die Box des
 * Wurzelhakens umschließt per Konstruktion den Wurzelexponenten (liegt aber in der Lücke
 * über dem Haken); Paare mit "√" werden daher nicht über Boxen geprüft.
 */
const OVERLAP_MAX = 0.1;

function mathOverlaps(events: ReturnType<typeof run>["events"]) {
  const m = events.filter((e) => e.source === "math" && e.ink);
  const out: { a: string; b: string; frac: number }[] = [];
  for (let i = 0; i < m.length; i++)
    for (let j = i + 1; j < m.length; j++) {
      const a = m[i];
      const b = m[j];
      if (!a || !b || a.page !== b.page || a.key === "√" || b.key === "√") continue;
      const frac = overlapFraction(a.ink as Box, b.ink as Box);
      if (frac > 0) out.push({ a: a.key, b: b.key, frac });
    }
  return out;
}

describe("(a) keine Überlappung innerhalb einer Formel", () => {
  let worst = 0;
  for (const paper of PAPERS)
    for (const task of MATH_CORPUS)
      test(`${paper.name}: ${task.id}`, () => {
        const { events } = run(task.text, paper.target, 42);
        const ov = mathOverlaps(events);
        for (const o of ov) worst = Math.max(worst, o.frac);
        expect(ov.filter((o) => o.frac > OVERLAP_MAX)).toEqual([]);
      });
  test("Messwert (Info)", () => {
    console.log(`math: größte Tinten-Überlappung im Korpus = ${(worst * 100).toFixed(1)} %`);
  });

  test("Sensitivität: eine echte Kollision würde auffallen", () => {
    const a: Box = { x0: 0, y0: 0, x1: 2, y1: 3 };
    const b: Box = { x0: 0.2, y0: 1, x1: 2.2, y1: 4 }; // Zähler halb im Nenner
    expect(overlapFraction(a, b)).toBeGreaterThan(OVERLAP_MAX);
  });
});

/**
 * Toleranz (b): Tinte aufeinanderfolgender Schreibzeilen überschneidet sich vertikal um höchstens
 * 0,2 mm (elastische Verzerrung <= 0,12 mm bei Neatness 0,5). Gemessen: Abstand >= 3,3 mm
 * (Überlappung negativ), die Engine reserviert Zeilen für hohe Formeln (makeRoom).
 */
const ROW_OVERLAP_MAX_MM = 0.2;

describe("(b) Schreibzeilen überschneiden sich nicht", () => {
  for (const paper of PAPERS)
    for (const task of MATH_CORPUS) {
      if (task.id.startsWith("rechnen-")) continue; // Kästchen-Rechnung: eigener Test (arithmetic.test.ts)
      test(`${paper.name}: ${task.id}`, () => {
        const { events } = run(task.text, paper.target, 42);
        const rows = new Map<string, { page: number; row: number; y0: number; y1: number }>();
        for (const e of events) {
          if (!e.ink || e.source === "arithmetic") continue;
          const k = `${e.page}|${e.rowBaselineY}`;
          const r = rows.get(k);
          if (!r) rows.set(k, { page: e.page, row: e.rowBaselineY, y0: e.ink.y0, y1: e.ink.y1 });
          else {
            r.y0 = Math.min(r.y0, e.ink.y0);
            r.y1 = Math.max(r.y1, e.ink.y1);
          }
        }
        const list = [...rows.values()].sort((a, b) => a.page - b.page || a.row - b.row);
        for (let i = 1; i < list.length; i++) {
          const a = list[i - 1];
          const b = list[i];
          if (!a || !b || a.page !== b.page) continue;
          expect(a.y1 - b.y0).toBeLessThanOrEqual(ROW_OVERLAP_MAX_MM);
        }
      });
    }
});

/** Horizontaler Strich zwischen Zähler und Nenner (Bruchstrich) im Dokument suchen. */
function findBar(
  res: ReturnType<typeof run>,
  num: Box,
  den: Box,
): { box: Box; slope: number } | null {
  const page = res.doc.pages[0];
  if (!page) return null;
  for (const s of page.strokes) {
    const b = strokeBox(s.points);
    const w = b.x1 - b.x0;
    // nahezu horizontal, breit, vertikal zwischen Zähler-Unterkante und Nenner-Oberkante
    if (w > 2 && b.y1 - b.y0 < 0.8 && b.y0 >= num.y1 - 0.5 && b.y1 <= den.y0 + 0.5) {
      const p0 = s.points[0];
      const p1 = s.points[s.points.length - 1];
      return { box: b, slope: p0 && p1 ? (p1.y - p0.y) / (p1.x - p0.x) : 0 };
    }
  }
  return null;
}

/** Zähler- und Nenner-Tinte: alle Mathe-Glyphen oberhalb bzw. unterhalb der Mitte der Formel. */
function numDen(res: ReturnType<typeof run>): { num: Box; den: Box } {
  const m = res.events.filter((e) => e.source === "math" && e.ink);
  const mid = (e: (typeof m)[number]) => ((e.ink as Box).y0 + (e.ink as Box).y1) / 2;
  const ys = m.map(mid).sort((a, b) => a - b);
  const cut = ((ys[0] as number) + (ys[ys.length - 1] as number)) / 2;
  const union = (list: typeof m): Box => {
    const b: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const e of list) {
      const k = e.ink as Box;
      b.x0 = Math.min(b.x0, k.x0);
      b.y0 = Math.min(b.y0, k.y0);
      b.x1 = Math.max(b.x1, k.x1);
      b.y1 = Math.max(b.y1, k.y1);
    }
    return b;
  };
  return { num: union(m.filter((e) => mid(e) < cut)), den: union(m.filter((e) => mid(e) >= cut)) };
}

describe("(c) Bruchstrich (Spec 04, Akzeptanzkriterium: 3/4)", () => {
  const FRACTIONS = [
    "3/4",
    String.raw`$\frac{3}{4}$`,
    String.raw`$\frac{12}{5}$`,
    String.raw`$\frac{1}{8}$`,
    String.raw`$\frac{a+b}{2}$`,
  ];
  const SEEDS = [1, 2, 3, 42, 99];

  for (const paper of PAPERS)
    for (const text of FRACTIONS)
      test(`${paper.name}: ${text} - Zähler oben, Nenner unten, Strich überragt`, () => {
        for (const seed of SEEDS) {
          for (const neatness of [1, 0.5]) {
            const res = run(text, paper.target, seed, { neatness });
            const { num, den } = numDen(res);
            const bar = findBar(res, num, den);
            expect(bar).not.toBeNull();
            if (!bar) return;
            // Zähler komplett über, Nenner komplett unter dem Strich
            expect(num.y1).toBeLessThan(bar.box.y0);
            expect(den.y0).toBeGreaterThan(bar.box.y1);
            // nahezu horizontal (< 3 Grad)
            expect(Math.abs(bar.slope)).toBeLessThan(Math.tan((3 * Math.PI) / 180));
            // Überstand über die breitere Tinte je Seite: 0,5-1 mm. Ohne Jitter (neatness 1)
            // exakt nach Spec (+0,05 mm Rundung/Stiftbogen); mit Standard-Jitter ±0,25 mm.
            const wx0 = Math.min(num.x0, den.x0);
            const wx1 = Math.max(num.x1, den.x1);
            const left = wx0 - bar.box.x0;
            const right = bar.box.x1 - wx1;
            const tol = neatness === 1 ? 0.05 : 0.25;
            for (const side of [left, right]) {
              expect(side).toBeGreaterThanOrEqual(0.5 - tol);
              expect(side).toBeLessThanOrEqual(1 + tol);
            }
          }
        }
      });
});

describe("Determinismus und Regression", () => {
  const joined = MATH_CORPUS.map((t) => t.text).join("\n\n");
  const stats = (doc: ReturnType<typeof run>["doc"]) =>
    doc.pages.map((p) => ({
      strokes: p.strokes.length,
      points: p.strokes.reduce((n, s) => n + s.points.length, 0),
    }));
  const corpusHash = (target = SQUARED): string => {
    let all = "";
    for (const t of MATH_CORPUS) all += hashString(JSON.stringify(run(t.text, target, 42).doc));
    return hashString(all).toString(16);
  };

  test("zweimal rendern ergibt identische Ausgabe", () => {
    for (const t of MATH_CORPUS)
      for (const paper of PAPERS) {
        const a = JSON.stringify(run(t.text, paper.target, 42).doc);
        const b = JSON.stringify(run(t.text, paper.target, 42).doc);
        expect(a).toBe(b);
      }
  });

  test("anderer Seed ergibt andere Striche", () => {
    const a = JSON.stringify(run(MATH_CORPUS[0]?.text ?? "", SQUARED, 42).doc);
    const b = JSON.stringify(run(MATH_CORPUS[0]?.text ?? "", SQUARED, 43).doc);
    expect(a).not.toBe(b);
  });

  test("Regression: Hash über den ganzen Korpus (Karo, Seed 42, je Aufgabe einzeln)", () => {
    // Bei bewusster Engine-Änderung (ENGINE_VERSION erhöhen) neu festlegen.
    expect(corpusHash()).toBe(EXPECTED_CORPUS_HASH);
  });

  test("Regression: Kennzahlen des zusammengefassten Korpus (Karo, Seed 42)", () => {
    const res = run(joined, SQUARED, 42);
    expect(res.warnings.filter((w) => w.code !== "missing_glyph")).toEqual([]);
    expect(stats(res.doc)).toEqual(EXPECTED_JOINED_STATS);
    expect(hashString(JSON.stringify(res.doc)).toString(16)).toBe(EXPECTED_JOINED_HASH);
  });

  test("Cache-Unabhängigkeit: Reihenfolge und Vorrendern anderer Formeln ändern nichts", () => {
    const solo = MATH_CORPUS.map((t) => JSON.stringify(run(t.text, SQUARED, 42).doc));
    // andere Formeln zuerst, umgekehrte Reihenfolge, anderer Seed dazwischen
    run(joined, SQUARED, 7);
    const reversed = [...MATH_CORPUS]
      .reverse()
      .map((t) => {
        run(t.text, SQUARED, 5);
        return [t.id, JSON.stringify(run(t.text, SQUARED, 42).doc)] as const;
      })
      .reverse()
      .map(([, d]) => d);
    expect(reversed).toEqual(solo);
  });

  test("Cache-Unabhängigkeit: nach Überlauf des TeX-Caches (> 2000 Formeln) bitgleich", () => {
    const sample = MATH_CORPUS.filter((t) => !t.text.includes("rechnen"));
    const before = sample.map((t) => JSON.stringify(run(t.text, SQUARED, 42).doc));
    // 2100 verschiedene Formeln erzwingen das Leeren des Caches (CACHE_MAX = 2000)
    let flood = "";
    for (let i = 0; i < 2100; i++) flood += `$a_{${i}}$ `;
    run(flood, paperTarget({ kind: "blank" }), 1);
    const after = sample.map((t) => JSON.stringify(run(t.text, SQUARED, 42).doc));
    expect(after).toEqual(before);
  }, 60_000);

  test("Block-Lokalität mit Mathe: Änderung im letzten Absatz lässt frühere Striche bitgleich", () => {
    const head = [
      "Aufgabe 1: 3/4 + 1/8 = 7/8 und 2^3 = 8",
      "",
      "$$x_{1,2} = -\\frac{p}{2} \\pm \\sqrt{\\frac{p^2}{4} - q}$$",
      "",
      "```rechnen\nü  1\n  345\n+ 128\n-----\n  473\n```",
      "",
      "Dann gilt $\\frac{a}{b} \\cdot \\pi \\le 5$ für alle x.",
    ].join("\n");
    for (const paper of PAPERS) {
      const prefix = run(head, paper.target, 42).doc.pages[0]?.strokes ?? [];
      const a = run(`${head}\n\nLetzter Absatz mit $x^2$.`, paper.target, 42).doc;
      const b = run(
        `${head}\n\nLetzter Absatz, anders und länger: $\\frac{1}{2} + \\sqrt{9}$ ok!`,
        paper.target,
        42,
      ).doc;
      const sa = a.pages[0]?.strokes ?? [];
      const sb = b.pages[0]?.strokes ?? [];
      expect(prefix.length).toBeGreaterThan(100);
      expect(sa.slice(0, prefix.length)).toEqual(prefix);
      expect(sb.slice(0, prefix.length)).toEqual(prefix);
      expect(sa.length).not.toBe(sb.length);
    }
  });
});

describe("Parser-Befunde (behoben)", () => {
  // Früher zerlegt in Text "Löse: 3(", Mathe "x - 2", Text ") = 2x + 5"; jetzt ein Cluster.
  test("3(x - 2) = 2x + 5 ist ein einziger Mathe-Knoten", () => {
    const b = parse("Löse: 3(x - 2) = 2x + 5").blocks[0] as { inlines: { type: string }[] };
    expect(b.inlines.filter((i) => i.type === "math")).toHaveLength(1);
    expect(b.inlines.filter((i) => i.type === "text")).toHaveLength(1);
  });
});

// Gemessene Referenzwerte (Karo 5 mm, Seed 42, Demo-Bibliothek createDemoLibrary(1))
// Neu festgelegt nach Parser-Kontextregeln (Klammer nach Ziffer, `2x`, Einheiten) im Folgeauftrag.
// ENGINE_VERSION 0.3.0: nur `provenance.engineVersion` geändert, Striche identisch (vorher f36cbed8/c7e5983).
const EXPECTED_CORPUS_HASH = "3b5ddf1b";
const EXPECTED_JOINED_STATS: { strokes: number; points: number }[] = [
  { strokes: 230, points: 9454 },
  { strokes: 363, points: 15216 },
  { strokes: 215, points: 8797 },
  { strokes: 161, points: 6735 },
  { strokes: 155, points: 6182 },
  { strokes: 10, points: 385 },
];
const EXPECTED_JOINED_HASH = "c7dfc90a";
