/**
 * Schriftliches Rechnen im Karo-Raster (Spec 04 §6 REQ-ENG-011, Spec 03 §4.3):
 * eine Ziffer pro 5-mm-Kästchen, Spaltenausrichtung, Ergebnisstrich, Übertragsziffern.
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { parse } from "@gng/markup";
import { paperGeometry } from "@gng/paper/geometry";
import { type LayoutTraceEvent, loadMathSupport } from "../src/index.ts";
import { ARITH_CORPUS } from "./math-corpus.ts";
import {
  A4,
  type Box,
  median,
  RULED_L4,
  type Run,
  run,
  SQUARED,
  strokeBox,
} from "./math-helpers.ts";

beforeAll(async () => {
  await loadMathSupport();
});

const EPS = 1e-6;
const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const NEATNESS = [0, 0.5, 1];
const grid = paperGeometry(SQUARED.kind === "paper" ? SQUARED.paper : { kind: "blank" }, A4);
if (grid.kind !== "squared") throw new Error("Karo-Geometrie erwartet");
const near = (list: number[], v: number, tol: number): boolean =>
  list.some((g) => Math.abs(g - v) <= tol);

type Cell = NonNullable<LayoutTraceEvent["cell"]>;
type AEvent = LayoutTraceEvent & { cell: Cell; ink: Box };

const arithEvents = (res: Run): AEvent[] => {
  const all = res.events.filter((e) => e.source === "arithmetic");
  for (const e of all) {
    expect(e.cell).toBeDefined();
    expect(e.ink).toBeDefined();
  }
  return all as AEvent[];
};

/** Horizontale Striche des Dokuments, die breiter als jede Ziffer sind (Ergebnis-/Rechenstriche). */
function ruleStrokes(res: Run): Box[] {
  const out: Box[] = [];
  for (const page of res.doc.pages)
    for (const s of page.strokes) {
      const b = strokeBox(s.points);
      if (b.x1 - b.x0 > 4.5 && b.y1 - b.y0 < 0.8) out.push(b);
    }
  return out;
}

/** Zuordnung Ereignisse → Zeilen des Blocks (Ziffern-Zeilen in Quellreihenfolge). */
function rowsOf(text: string, events: AEvent[]) {
  const block = parse(text).blocks.find((b) => b.type === "arithmetic");
  if (!block || block.type !== "arithmetic") throw new Error("rechnen-Block erwartet");
  const rows: { small: boolean; events: AEvent[] }[] = [];
  let i = 0;
  for (const r of block.rows) {
    if (r.kind !== "digits") continue;
    const n = r.cells.filter((c) => c !== null && c !== " ").length;
    rows.push({ small: !!r.small, events: events.slice(i, i + n) });
    i += n;
  }
  expect(i).toBe(events.length);
  return rows;
}

for (const paper of [
  { name: "Karo 5 mm", target: SQUARED, squared: true },
  { name: "L4 (virtuelles Raster)", target: RULED_L4, squared: false },
]) {
  describe(`Rechnen auf ${paper.name}: Kästchen`, () => {
    for (const task of ARITH_CORPUS)
      test(`${task.id}: Seeds 1..20 x Neatness 0/0,5/1`, () => {
        for (const seed of SEEDS)
          for (const neatness of NEATNESS) {
            const res = run(task.text, paper.target, seed, { neatness });
            expect(res.warnings.filter((w) => w.code !== "missing_glyph")).toEqual([]);
            const ev = arithEvents(res);
            expect(ev.length).toBeGreaterThan(3);
            const seen = new Set<string>();
            const first = ev[0] as AEvent;
            for (const e of ev) {
              const c = e.cell;
              const k = `${e.page}|${c.x.toFixed(4)}|${c.y.toFixed(4)}`;
              // genau eine Ziffer pro Kästchen
              expect(seen.has(k)).toBe(false);
              seen.add(k);
              // Kästchen 5 x 5 mm
              expect(Math.abs(c.w - 5)).toBeLessThan(EPS);
              expect(Math.abs(c.h - 5)).toBeLessThan(EPS);
              // Tinte komplett im Kästchen (Wackeln nur innerhalb)
              expect(e.ink.x0).toBeGreaterThanOrEqual(c.x - EPS);
              expect(e.ink.x1).toBeLessThanOrEqual(c.x + c.w + EPS);
              expect(e.ink.y0).toBeGreaterThanOrEqual(c.y - EPS);
              expect(e.ink.y1).toBeLessThanOrEqual(c.y + c.h + EPS);
              // Spaltenausrichtung: gleiche Spalte → gleiches cell.x (ganze Kästchen-Vielfache)
              const colF = (c.x - first.cell.x) / 5;
              expect(Math.abs(colF - Math.round(colF))).toBeLessThan(EPS);
              const rowF = (c.y - first.cell.y) / 5;
              expect(Math.abs(rowF - Math.round(rowF))).toBeLessThan(EPS);
              if (paper.squared) {
                // auf dem Papier-Raster
                expect(near(grid.xs, c.x, EPS)).toBe(true);
                expect(near(grid.xs, c.x + c.w, EPS)).toBe(true);
                expect(near(grid.ys, c.y, EPS)).toBe(true);
                expect(near(grid.ys, c.y + c.h, EPS)).toBe(true);
              }
            }
          }
      });
  });
}

describe("Spaltenausrichtung (Beispiele)", () => {
  const byId = (id: string) => ARITH_CORPUS.find((t) => t.id === id)?.text ?? "";

  test("Addition: Einerziffern 5, 8, 3 in einer Spalte; Übertrag über der Zehnerspalte", () => {
    for (const seed of SEEDS) {
      const text = byId("rechnen-add");
      const ev = arithEvents(run(text, SQUARED, seed));
      const rows = rowsOf(text, ev);
      // Zeilen: Übertrag, 345, + 128, 473
      const ones = [rows[1], rows[2], rows[3]].map((r) => r?.events.at(-1)?.cell.x);
      expect(new Set(ones).size).toBe(1);
      const tens = [rows[1], rows[2], rows[3]].map((r) => r?.events.at(-2)?.cell.x);
      expect(new Set(tens).size).toBe(1);
      expect(rows[0]?.events[0]?.cell.x).toBe(tens[0] as number);
      // Spalten liegen rechts voneinander im Abstand eines Kästchens
      expect((ones[0] as number) - (tens[0] as number)).toBeCloseTo(5, 6);
    }
  });

  test("Subtraktion und Multiplikation: Einerspalte gemeinsam", () => {
    for (const id of ["rechnen-sub", "rechnen-auto"]) {
      const text = byId(id);
      const ev = arithEvents(run(text, SQUARED, 3));
      const rows = rowsOf(text, ev);
      const last = rows.map((r) => r.events.at(-1)?.cell.x);
      expect(new Set(last).size).toBe(1);
    }
  });
});

describe("Ergebnisstrich", () => {
  for (const paper of [
    { name: "Karo", target: SQUARED, squared: true },
    { name: "L4", target: RULED_L4, squared: false },
  ])
    for (const task of ARITH_CORPUS)
      test(`${paper.name}: ${task.id}: Strich auf Rasterlinie und über den Spalten`, () => {
        for (const seed of SEEDS)
          for (const neatness of NEATNESS) {
            const res = run(task.text, paper.target, seed, { neatness });
            const ev = arithEvents(res);
            const rules = ruleStrokes(res);
            expect(rules.length).toBeGreaterThan(0);
            const boundaries = [...new Set(ev.map((e) => e.cell.y + e.cell.h))];
            for (const r of rules) {
              const y = (r.y0 + r.y1) / 2;
              // liegt auf einer Rasterlinie (±0,6 mm; doppelter Strich liegt ±0,35 mm daneben)
              const line = boundaries.reduce(
                (best, b) => (Math.abs(b - y) < Math.abs(best - y) ? b : best),
                boundaries[0] as number,
              );
              expect(Math.abs(line - y)).toBeLessThanOrEqual(0.6);
              if (paper.squared) {
                const g = grid.ys.reduce(
                  (best, v) => (Math.abs(v - y) < Math.abs(best - y) ? v : best),
                  grid.ys[0] as number,
                );
                expect(Math.abs(g - y)).toBeLessThanOrEqual(0.6);
              }
              // überdeckt die Ziffernspalten der Zeile darüber (Operatoren ausgenommen)
              const above = ev.filter(
                (e) => Math.abs(e.cell.y + e.cell.h - line) < EPS && /\p{N}/u.test(e.key),
              );
              if (above.length === 0) continue;
              const x0 = Math.min(...above.map((e) => e.cell.x));
              const x1 = Math.max(...above.map((e) => e.cell.x + e.cell.w));
              expect(r.x0).toBeLessThanOrEqual(x0 + 0.6);
              expect(r.x1).toBeGreaterThanOrEqual(x1 - 0.6);
            }
          }
      });
});

describe("Übertragsziffern", () => {
  const ids = ["rechnen-add"];
  for (const paper of [
    { name: "Karo", target: SQUARED },
    { name: "L4", target: RULED_L4 },
  ])
    for (const id of ids)
      test(`${paper.name}: ${id}: klein und unten rechts im Kästchen`, () => {
        const task = ARITH_CORPUS.find((t) => t.id === id);
        expect(task).toBeDefined();
        const text = task?.text ?? "";
        for (const seed of SEEDS)
          for (const neatness of NEATNESS) {
            const ev = arithEvents(run(text, paper.target, seed, { neatness }));
            const rows = rowsOf(text, ev);
            const carries = rows.filter((r) => r.small).flatMap((r) => r.events);
            const normal = rows.filter((r) => !r.small).flatMap((r) => r.events);
            expect(carries.length).toBeGreaterThan(0);
            const normalH = median(
              normal.filter((e) => /\p{N}/u.test(e.key)).map((e) => e.ink.y1 - e.ink.y0),
            );
            for (const e of carries) {
              expect(e.ink.y1 - e.ink.y0).toBeLessThanOrEqual(0.7 * normalH);
              // Mitte der Tinte in der unteren rechten Hälfte des Kästchens
              const cx = (e.ink.x0 + e.ink.x1) / 2;
              const cy = (e.ink.y0 + e.ink.y1) / 2;
              expect(cx).toBeGreaterThanOrEqual(e.cell.x + e.cell.w / 2);
              expect(cy).toBeGreaterThanOrEqual(e.cell.y + e.cell.h / 2);
            }
          }
      });
});
