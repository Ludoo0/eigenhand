import type { InkDocument, PaperSpec } from "@gng/ink-core";
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { fmtPercent, tx } from "@/i18n";
import { InkPage } from "./InkPage";

const MM_TO_PX = 96 / 25.4;
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 4;
const clamp = (v: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v));

interface Props {
  ink: InkDocument | null;
  paper: PaperSpec;
  penColor: string;
  penWidthMm: number;
  loading: boolean;
  renderMs: number | null;
  renderError: string | null;
  toolbar: ReactNode;
  banner?: ReactNode;
}

export function PreviewPane({
  ink,
  paper,
  penColor,
  penWidthMm,
  loading,
  renderMs,
  renderError,
  toolbar,
  banner,
}: Props) {
  const [pageIdx, setPageIdx] = useState(0);
  /** Vergrößerung relativ zur Seitenbreite-Ansicht (1 = Seite füllt die Breite) */
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [fitPx, setFitPx] = useState(400);

  const pageCount = ink?.pages.length ?? 0;
  const safeIdx = Math.min(pageIdx, Math.max(0, pageCount - 1));
  const page = ink?.pages[safeIdx];

  useEffect(() => {
    if (pageIdx !== safeIdx) setPageIdx(safeIdx);
  }, [pageIdx, safeIdx]);

  // Breite der Seitenbreite-Ansicht aus dem Container messen
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setFitPx(Math.max(160, el.clientWidth - 32));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pxWidth = fitPx * zoom;
  const realPct = page ? Math.round((pxWidth / (page.widthMm * MM_TO_PX)) * 100) : 100;

  // Doppeltipp: Seitenbreite <-> 100 % (echte Größe)
  const lastTap = useRef(0);
  const toggleZoom = () => {
    if (!page) return;
    const real = (page.widthMm * MM_TO_PX) / fitPx;
    setZoom((z) => (Math.abs(z - 1) < 0.02 ? clamp(real) : 1));
  };

  // Pinch-Zoom (zwei Zeiger)
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = useRef<{ dist: number; zoom: number } | null>(null);
  const dist = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) pinchStart.current = { dist: dist(), zoom };
    if (pointers.current.size === 1) {
      const now = Date.now();
      if (now - lastTap.current < 300) toggleZoom();
      lastTap.current = now;
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinchStart.current && pinchStart.current.dist > 0) {
      setZoom(clamp(pinchStart.current.zoom * (dist() / pinchStart.current.dist)));
    }
  };
  const onPointerEnd = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchStart.current = null;
  };

  return (
    <section
      data-testid="preview"
      aria-label={tx.common.preview}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div className="flex flex-col gap-2 border-b border-border bg-surface px-3 py-2">
        {toolbar}
      </div>
      {banner}

      {loading && (
        <div
          data-testid="preview-loading"
          role="progressbar"
          aria-label={tx.editor.previewUpdating}
          className="absolute inset-x-0 top-0 z-10 h-1 animate-pulse bg-accent"
          style={{ top: 0 }}
        />
      )}

      <div
        ref={scrollRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        className="min-h-0 flex-1 overflow-auto bg-surface-2 p-4"
        style={{ touchAction: "pan-x pan-y" }}
      >
        {renderError ? (
          <p role="alert" className="p-4 text-danger">
            {tx.editor.previewFailed}
          </p>
        ) : page ? (
          <div className="mx-auto w-fit">
            <InkPage
              page={page}
              paper={paper}
              pxWidth={pxWidth}
              penColor={penColor}
              penWidthMm={penWidthMm}
            />
          </div>
        ) : (
          <div className="mx-auto aspect-[210/297] w-full max-w-md animate-pulse rounded-lg bg-surface" />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface px-3 py-1">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            data-testid="preview-prev"
            aria-label={tx.common.previousPage}
            disabled={safeIdx <= 0}
            onClick={() => setPageIdx(safeIdx - 1)}
          >
            <ChevronLeft />
          </Button>
          <span
            data-testid="preview-page-label"
            aria-live="polite"
            className="text-small tabular-nums"
          >
            {tx.common.page} {pageCount ? safeIdx + 1 : 0} / {pageCount}
          </span>
          <Button
            variant="ghost"
            size="icon"
            data-testid="preview-next"
            aria-label={tx.common.nextPage}
            disabled={safeIdx >= pageCount - 1}
            onClick={() => setPageIdx(safeIdx + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
        <div className="flex items-center gap-1">
          {import.meta.env.DEV && renderMs !== null && (
            <span
              data-testid="preview-render-ms"
              className="mr-2 text-small text-muted tabular-nums"
            >
              {renderMs.toFixed(1)} ms
            </span>
          )}
          <Button
            variant="ghost"
            size="icon"
            data-testid="preview-zoom-out"
            aria-label={tx.common.zoomOut}
            onClick={() => setZoom((z) => clamp(z / 1.25))}
          >
            <Minus />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={tx.editor.toggleZoom}
            onClick={toggleZoom}
            className="min-w-16 tabular-nums"
          >
            {fmtPercent(realPct)}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            data-testid="preview-zoom-in"
            aria-label={tx.common.zoomIn}
            onClick={() => setZoom((z) => clamp(z * 1.25))}
          >
            <Plus />
          </Button>
        </div>
      </div>
    </section>
  );
}
