import type { Point, Stroke } from "@gng/ink-core";
import type { SampleGuide, SampleInput } from "../src/index.ts";

export const GUIDE: SampleGuide = { widthMm: 24, heightMm: 24, baselineMm: 16, xHeightMm: 4 };

/** Polylinie mit ca. 0,5 mm Punktabstand und t = 8 ms pro Punkt. */
export function line(x0: number, y0: number, x1: number, y1: number, withP = false): Stroke {
  const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.5) + 1);
  const points: Point[] = [];
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1);
    const p: Point = { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f, t: i * 8 };
    if (withP) p.p = 0.3 + 0.4 * f;
    points.push(p);
  }
  return { points };
}

export function circle(cx: number, cy: number, r: number, n = 60): Stroke {
  const points: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI;
    points.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), t: i * 5 });
  }
  return { points };
}

export function sample(fieldKey: string, strokes: Stroke[], variant = 0): SampleInput {
  return { fieldKey, variant, strokes, guide: GUIDE };
}
