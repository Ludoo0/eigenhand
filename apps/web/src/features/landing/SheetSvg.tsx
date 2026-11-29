import type { Page, PaperSpec, Stroke } from "@gng/ink-core";
import { strokeOutlineMm } from "@gng/pdf-export/outline";
import { memo, useMemo } from "react";
import { PaperLines, safePaperGeometry } from "@/features/editor/InkPage";

const r2 = (n: number) => Math.round(n * 20) / 20;

/**
 * Kompakter Pfad (mm) der Strichkontur: gleiche Kontur wie PDF/Editor-Vorschau, aber Linienzüge statt
 * Splines und ohne Punkte unter 0,12 mm Abstand. Hält das vorgerenderte HTML klein.
 */
export function compactStrokePath(stroke: Stroke, fallbackWidthMm: number): string {
  const poly = strokeOutlineMm(stroke, stroke.widthMm ?? fallbackWidthMm);
  const out: string[] = [];
  let lx = Number.NaN;
  let ly = Number.NaN;
  for (const { x, y } of poly) {
    const rx = r2(x);
    const ry = r2(y);
    if (Math.hypot(rx - lx, ry - ly) < 0.12) continue;
    out.push(`${rx} ${ry}`);
    lx = rx;
    ly = ry;
  }
  return out.length < 3 ? "" : `M${out.join(" ")}Z`;
}

interface Props {
  page: Page;
  paper: PaperSpec;
  penColor: string;
  penWidthMm: number;
  label: string;
  testId?: string;
  className?: string;
}

/** Eine A5-Seite als responsives SVG (viewBox in mm, feste Proportion → kein Layout-Springen). */
export const SheetSvg = memo(function SheetSvg({
  page,
  paper,
  penColor,
  penWidthMm,
  label,
  testId,
  className,
}: Props) {
  const { widthMm: w, heightMm: h } = page;
  const geo = useMemo(() => safePaperGeometry(paper, page), [paper, page]);
  const paths = useMemo(
    () => page.strokes.map((s) => compactStrokePath(s, penWidthMm)),
    [page.strokes, penWidthMm],
  );
  return (
    <svg
      data-testid={testId}
      role="img"
      aria-label={label}
      viewBox={`0 0 ${w} ${h}`}
      className={className ?? "block h-auto w-full bg-paper"}
      style={{ aspectRatio: `${w} / ${h}` }}
    >
      <PaperLines geo={geo} w={w} h={h} />
      <g fill={penColor}>{paths.map((d, i) => (d ? <path key={i} d={d} /> : null))}</g>
    </svg>
  );
});
