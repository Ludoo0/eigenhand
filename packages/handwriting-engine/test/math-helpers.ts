/**
 * Gemeinsame Helfer der Mathe-Tests (math.test.ts, arithmetic.test.ts, math-perf.test.ts).
 * Hinweis: Kein String.raw mit Nicht-ASCII-Zeichen (Bun 1.4 maskiert sie dort als \uXXXX).
 */
import type { InkDocument, PaperSpec } from "@gng/ink-core";
import { parse } from "@gng/markup";
import {
  createDemoLibrary,
  type LayoutTarget,
  type LayoutTraceEvent,
  layout,
} from "../src/index.ts";

export const A4 = { widthMm: 210, heightMm: 297 } as const;

export const paperTarget = (paper: PaperSpec): LayoutTarget => ({
  kind: "paper",
  paper,
  size: A4,
});

export const SQUARED = paperTarget({ kind: "squared", cellMm: 5, marginMm: 0 });
export const RULED_L4 = paperTarget({ kind: "ruled", lineatur: "L4", marginMm: 0 });
export const BLANK = paperTarget({ kind: "blank" });

export const PAPERS: { name: string; target: LayoutTarget }[] = [
  { name: "Karo 5 mm", target: SQUARED },
  { name: "L4", target: RULED_L4 },
  { name: "leer", target: BLANK },
];

export const lib = createDemoLibrary(1);

export interface Run {
  doc: InkDocument;
  warnings: ReturnType<typeof layout>["warnings"];
  events: LayoutTraceEvent[];
}

export function run(
  text: string,
  target: LayoutTarget,
  seed = 42,
  params: Parameters<typeof layout>[3] = {},
): Run {
  const events: LayoutTraceEvent[] = [];
  const res = layout(parse(text), target, lib, params, seed, { trace: (e) => events.push(e) });
  return { doc: res.doc, warnings: res.warnings, events };
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const area = (b: Box): number => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);

/** Schnittfläche zweier Boxen. */
export function intersection(a: Box, b: Box): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Schnittfläche relativ zur kleineren Box (0 = disjunkt, 1 = eine Box liegt in der anderen). */
export function overlapFraction(a: Box, b: Box): number {
  const m = Math.min(area(a), area(b));
  return m > 0 ? intersection(a, b) / m : 0;
}

export function strokeBox(points: { x: number; y: number }[]): Box {
  let b: Box | null = null;
  for (const p of points) {
    if (!b) b = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    else {
      b.x0 = Math.min(b.x0, p.x);
      b.x1 = Math.max(b.x1, p.x);
      b.y0 = Math.min(b.y0, p.y);
      b.y1 = Math.max(b.y1, p.y);
    }
  }
  return b ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
}
