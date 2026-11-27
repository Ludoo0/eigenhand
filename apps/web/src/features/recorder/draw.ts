import type { Point } from "@gng/ink-core";
import { getStroke } from "perfect-freehand";
import { hasNoPressure } from "./pressure.ts";
import type { CellGuideInput } from "./store.ts";

export const PEN_WIDTH_MM = 0.7;

export interface DrawColors {
  guide: string;
  ink: string;
}

export interface DrawInput {
  /** Feldgröße in CSS-px */
  width: number;
  height: number;
  dpr: number;
  mmPerCssPx: number;
  guide: CellGuideInput;
  colors: DrawColors;
  strokes: readonly { points: readonly Point[] }[];
  /** Laufender Strich (Rohdruck), plus vorhergesagte Punkte, die nur gezeichnet werden. */
  live?: { points: readonly Point[]; predicted: readonly Point[] } | null;
}

/** Lesbare Farbwerte aus den Design-Tokens (CSS-Variablen), mit Rückfall für Tests ohne CSS. */
export function readColors(el: Element): DrawColors {
  const cs = getComputedStyle(el);
  return {
    guide: cs.getPropertyValue("--paper-line").trim() || "currentColor",
    ink: cs.getPropertyValue("--ink-default").trim() || "currentColor",
  };
}

function paintStroke(
  ctx: CanvasRenderingContext2D,
  points: readonly Point[],
  k: number,
  complete: boolean,
): void {
  if (points.length === 0) return;
  const noPressure = hasNoPressure(points.map((p) => p.p ?? 0.5));
  const input = points.map((p) =>
    noPressure ? [p.x * k, p.y * k] : [p.x * k, p.y * k, p.p ?? 0.5],
  );
  const outline = getStroke(input, {
    size: PEN_WIDTH_MM * k,
    thinning: 0.5,
    smoothing: 0.5,
    streamline: 0.4,
    simulatePressure: noPressure,
    last: complete,
  });
  const [first, ...rest] = outline as [number, number][];
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(first[0], first[1]);
  for (const [x, y] of rest) ctx.lineTo(x, y);
  ctx.closePath();
  ctx.fill();
}

export function drawCell(ctx: CanvasRenderingContext2D, d: DrawInput): void {
  const k = 1 / d.mmPerCssPx; // CSS-px pro mm
  ctx.setTransform(d.dpr, 0, 0, d.dpr, 0, 0);
  ctx.clearRect(0, 0, d.width, d.height);

  // Hilfslinien: Oberlinie, Mittellinie (x-Höhe), Grundlinie
  const { baselineMm, xHeightMm } = d.guide;
  const lines = [
    { y: Math.max(0, baselineMm - 2 * xHeightMm), w: 1 },
    { y: baselineMm - xHeightMm, w: 1 },
    { y: baselineMm, w: 1.5 },
  ];
  ctx.strokeStyle = d.colors.guide;
  for (const l of lines) {
    ctx.lineWidth = l.w;
    ctx.beginPath();
    const y = Math.round(l.y * k) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(d.width, y);
    ctx.stroke();
  }

  ctx.fillStyle = d.colors.ink;
  for (const s of d.strokes) paintStroke(ctx, s.points, k, true);
  if (d.live) paintStroke(ctx, [...d.live.points, ...d.live.predicted], k, false);
}
