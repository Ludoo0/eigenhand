import type { Page, PaperSpec } from "@gng/ink-core";
import { type PaperGeometry, paperGeometry } from "@gng/paper/geometry";
import { memo, useMemo } from "react";
import { tx } from "@/i18n";
import { PT_TO_MM, strokeToPath } from "./strokes";

/** Papiergeometrie; bei nicht unterstützter Lineatur Fallback auf leeres Blatt. */
export function safePaperGeometry(
  spec: PaperSpec,
  size: { widthMm: number; heightMm: number },
): PaperGeometry {
  try {
    return paperGeometry(spec, size);
  } catch {
    return { kind: "blank" };
  }
}

const LINE_STYLE = { stroke: "var(--color-paper-line)", strokeWidth: 0.15 } as const;

export function PaperLines({ geo, w, h }: { geo: PaperGeometry; w: number; h: number }) {
  switch (geo.kind) {
    case "blank":
      return null;
    case "squared":
      return (
        <g style={LINE_STYLE}>
          {geo.xs.map((x) => (
            <line key={`x${x}`} x1={x} y1={0} x2={x} y2={h} />
          ))}
          {geo.ys.map((y) => (
            <line key={`y${y}`} x1={0} y1={y} x2={w} y2={y} />
          ))}
          {geo.marginX !== null && (
            <line
              x1={geo.marginX}
              y1={0}
              x2={geo.marginX}
              y2={h}
              style={{ stroke: "var(--color-danger)", strokeWidth: 0.2, opacity: 0.5 }}
            />
          )}
        </g>
      );
    case "ruled":
      return (
        <g style={LINE_STYLE}>
          {geo.baselines.map((y) => (
            <line key={`b${y}`} x1={0} y1={y} x2={w} y2={y} />
          ))}
          {geo.marginX !== null && (
            <line
              x1={geo.marginX}
              y1={0}
              x2={geo.marginX}
              y2={h}
              style={{ stroke: "var(--color-danger)", strokeWidth: 0.2, opacity: 0.5 }}
            />
          )}
        </g>
      );
    case "dotted":
      return (
        <g style={{ fill: "var(--color-paper-line)" }}>
          {geo.ys.flatMap((y) =>
            geo.xs.map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r={0.2} />),
          )}
        </g>
      );
  }
}

interface Props {
  page: Page;
  paper: PaperSpec;
  /** Breite in CSS-Pixeln */
  pxWidth: number;
  penColor: string;
  penWidthMm: number;
}

/** Eine Vorschauseite als SVG (viewBox in mm). Papier ist immer hell (bg-paper). */
export const InkPage = memo(function InkPage({
  page,
  paper,
  pxWidth,
  penColor,
  penWidthMm,
}: Props) {
  const { widthMm: w, heightMm: h } = page;
  const geo = useMemo(() => safePaperGeometry(paper, page), [paper, page]);
  const paths = useMemo(
    () => page.strokes.map((s) => ({ d: strokeToPath(s, penWidthMm), color: s.color })),
    [page.strokes, penWidthMm],
  );
  return (
    <svg
      data-testid="preview-page"
      role="img"
      aria-label={tx.editor.pagePreview}
      viewBox={`0 0 ${w} ${h}`}
      width={pxWidth}
      height={(pxWidth * h) / w}
      className="block max-w-none bg-paper shadow-md"
    >
      <PaperLines geo={geo} w={w} h={h} />
      <g fill={penColor} transform={`scale(${PT_TO_MM})`}>
        {paths.map((p, i) => (
          <path key={i} d={p.d} fill={p.color ?? penColor} />
        ))}
      </g>
    </svg>
  );
});
