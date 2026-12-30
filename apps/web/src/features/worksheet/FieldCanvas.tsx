/**
 * Seite mit Feld-Overlays (REQ-UX-008, REQ-PAP-030/033): Seitenbild (WebP vom Server), SVG-Overlay in mm.
 * Antippen wählt, das gewählte Feld lässt sich ziehen und über vier 44-px-Eckgriffe skalieren. Im Zeichenmodus
 * zieht ein Finger/Pencil ein neues Rechteck auf. Einrasten mit 2 mm; Alt oder zweiter Finger schaltet es ab.
 * Zoom per Pinch oder Knöpfen, Verschieben per Scrollen (Zweifingerwischen/Wischen auf freier Fläche).
 */
import type { Field, PageSnap, RectMm } from "@gng/api-contract";
import type { Page } from "@gng/ink-core";
import { Minus, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { fmtPercent, tx } from "@/i18n";
import { cn } from "@/lib/utils";
import { PT_TO_MM, strokeToPath } from "../editor/strokes.ts";
import { imageWidthFor, pageImageUrl } from "./api.ts";
import {
  clamp,
  clampRect,
  type Handle,
  MIN_FIELD_SIZE_MM,
  type Pt,
  rectFromPoints,
  resizeRect,
} from "./geometry.ts";
import { snapMove, snapPoint, snapTargets } from "./snap.ts";

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const HIT_PX = 44;
export const LOW_CONFIDENCE = 0.5;

type Drag =
  | { kind: "move"; id: string; start: Pt; origin: RectMm }
  | { kind: "resize"; id: string; handle: Handle; origin: RectMm }
  | { kind: "draw"; start: Pt };

export interface FieldCanvasProps {
  worksheetId: string;
  pageIndex: number;
  widthMm: number;
  heightMm: number;
  snap: PageSnap | undefined;
  imageVersion: number;
  /** Felder dieser Seite (ohne abgelehnte) */
  fields: Field[];
  numbers: ReadonlyMap<string, number>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Verschieben/Größe geändert (nach Loslassen) */
  onRectChange: (id: string, before: RectMm, after: RectMm) => void;
  /** true = „Felder anpassen“ (verschieben, Größe, zeichnen); false = „Ausfüllen“ (nur antippen) */
  editable: boolean;
  /** Felder mit Text (im Ausfüllen-Modus durchgezogen, leere gestrichelt) */
  filledIds: ReadonlySet<string>;
  drawMode: boolean;
  onDraw: (rect: RectMm) => void;
  overflowIds: ReadonlySet<string>;
  /** Wird erhöht, wenn das gewählte Feld ins Bild gescrollt werden soll (auch bei gleicher Auswahl) */
  revealNonce?: number;
  /** Vorschau der Handschrift auf dieser Seite */
  inkPage?: Page | undefined;
  penColor: string;
  penWidthMm: number;
}

export function FieldCanvas(props: FieldCanvasProps) {
  const { widthMm: W, heightMm: H, fields, numbers, selectedId, editable } = props;
  const drawMode = editable && props.drawMode;
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [fitPx, setFitPx] = useState(400);
  const [zoom, setZoom] = useState(1);
  const [draft, setDraft] = useState<{ id: string | null; rect: RectMm } | null>(null);
  const drag = useRef<Drag | null>(null);
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  const altRef = useRef(false);
  const [snapOff, setSnapOff] = useState(false);

  const targets = useMemo(() => snapTargets(props.snap), [props.snap]);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setFitPx(Math.max(240, el.clientWidth - 24));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      altRef.current = e.altKey;
      setSnapOff(e.altKey || touches.current.size >= 2);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
    };
  }, []);

  const pxWidth = fitPx * zoom;
  const scale = pxWidth / W;
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const src = pageImageUrl(
    props.worksheetId,
    props.pageIndex,
    imageWidthFor(pxWidth, dpr),
    props.imageVersion,
  );

  const toMm = (e: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return { x: 0, y: 0 };
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const snapEnabled = () => !(altRef.current || touches.current.size >= 2);

  // --- Zeiger auf dem Container: Pinch-Zoom und „zweiter Finger = Snap aus“ ---
  const dist = () => {
    const [a, b] = [...touches.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onWrapDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setSnapOff(altRef.current || touches.current.size >= 2);
    if (touches.current.size === 2 && !drag.current) pinch.current = { dist: dist(), zoom };
  };
  const onWrapMove = (e: React.PointerEvent) => {
    if (!touches.current.has(e.pointerId)) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 2 && pinch.current && pinch.current.dist > 0 && !drag.current)
      setZoom(clamp(pinch.current.zoom * (dist() / pinch.current.dist), MIN_ZOOM, MAX_ZOOM));
  };
  const onWrapEnd = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    setSnapOff(altRef.current || touches.current.size >= 2);
  };

  // --- Ziehen ---
  const begin = (d: Drag, e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = d;
    if (d.kind === "draw")
      setDraft({ id: null, rect: { x: d.start.x, y: d.start.y, w: 0.01, h: 0.01 } });
    else setDraft({ id: d.id, rect: d.origin });
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toMm(e);
    const snapOn = snapEnabled();
    if (d.kind === "move") {
      const moved = {
        ...d.origin,
        x: d.origin.x + (p.x - d.start.x),
        y: d.origin.y + (p.y - d.start.y),
      };
      const snapped = snapMove(clampRect(moved, W, H), targets, snapOn);
      setDraft({ id: d.id, rect: clampRect(snapped, W, H) });
    } else if (d.kind === "resize") {
      const q = snapPoint({ x: clamp(p.x, 0, W), y: clamp(p.y, 0, H) }, targets, snapOn);
      setDraft({ id: d.id, rect: resizeRect(d.origin, d.handle, q) });
    } else {
      const q = snapPoint({ x: clamp(p.x, 0, W), y: clamp(p.y, 0, H) }, targets, snapOn);
      const s = snapPoint(d.start, targets, snapOn);
      setDraft({ id: null, rect: rectFromPoints(s, q) });
    }
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    const cur = draft;
    setDraft(null);
    if (!d || !cur) return;
    if (d.kind === "draw") {
      if (cur.rect.w >= MIN_FIELD_SIZE_MM && cur.rect.h >= MIN_FIELD_SIZE_MM)
        props.onDraw(cur.rect);
    } else if (cur.id) {
      const o = d.origin;
      const r = cur.rect;
      if (
        Math.abs(o.x - r.x) + Math.abs(o.y - r.y) + Math.abs(o.w - r.w) + Math.abs(o.h - r.h) >
        0.05
      )
        props.onRectChange(cur.id, o, r);
    }
  };

  // Gewähltes Feld ins Bild holen (Ausfüllen: beim Wechsel mit Nächstes/Vorheriges)
  useEffect(() => {
    const el = wrapRef.current;
    const f = selectedId ? fields.find((x) => x.id === selectedId) : undefined;
    if (!el || !f) return;
    const pad = 12;
    const top = pad + f.rect.y * scale;
    const left = pad + f.rect.x * scale;
    const h = f.rect.h * scale;
    const w = f.rect.w * scale;
    const nextTop = Math.max(0, top + h / 2 - el.clientHeight / 2);
    const nextLeft = Math.max(0, left + w / 2 - el.clientWidth / 2);
    const visible =
      top >= el.scrollTop &&
      top + h <= el.scrollTop + el.clientHeight &&
      left >= el.scrollLeft &&
      left + w <= el.scrollLeft + el.clientWidth;
    if (!visible && typeof el.scrollTo === "function")
      el.scrollTo({ top: nextTop, left: nextLeft, behavior: "smooth" });
  }, [selectedId, props.revealNonce, props.pageIndex]);

  const handleR = HIT_PX / 2 / scale;
  const dotR = 5 / scale;
  const fs = 13 / scale;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={wrapRef}
        data-testid="ws-canvas-scroll"
        onPointerDown={onWrapDown}
        onPointerMove={onWrapMove}
        onPointerUp={onWrapEnd}
        onPointerCancel={onWrapEnd}
        className="min-h-0 flex-1 overflow-auto bg-surface-2 p-3"
        style={{ touchAction: "pan-x pan-y" }}
      >
        <div className="relative mx-auto" style={{ width: pxWidth, height: (pxWidth * H) / W }}>
          <img
            data-testid="ws-page-image"
            src={src}
            alt={tx.worksheet.pageOfSheet(props.pageIndex + 1)}
            draggable={false}
            className="absolute inset-0 size-full select-none bg-paper shadow-md"
          />
          <svg
            ref={svgRef}
            data-testid="ws-overlay"
            viewBox={`0 0 ${W} ${H}`}
            className="absolute inset-0 size-full"
            role="group"
            onClick={(e) => {
              if (e.target === e.currentTarget) props.onSelect(null);
            }}
            aria-label={tx.worksheet.fieldsOnPage}
          >
            {drawMode && (
              <rect
                data-testid="ws-draw-surface"
                x={0}
                y={0}
                width={W}
                height={H}
                fill="transparent"
                style={{ touchAction: "none", cursor: "crosshair" }}
                onPointerDown={(e) => begin({ kind: "draw", start: toMm(e) }, e)}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
              />
            )}
            {props.inkPage && (
              <g
                fill={props.penColor}
                transform={`scale(${PT_TO_MM})`}
                pointerEvents="none"
                data-testid="ws-ink"
              >
                {props.inkPage.strokes.map((s, i) => (
                  <path
                    key={i}
                    d={strokeToPath(s, props.penWidthMm)}
                    fill={s.color ?? props.penColor}
                  />
                ))}
              </g>
            )}
            {fields.map((f) => {
              const sel = f.id === selectedId;
              const rect = draft?.id === f.id ? draft.rect : f.rect;
              const over = props.overflowIds.has(f.id);
              const low = f.confidence !== null && f.confidence < LOW_CONFIDENCE;
              const n = numbers.get(f.id);
              const filled = props.filledIds.has(f.id);
              const color = over ? "var(--color-danger)" : "var(--color-accent)";
              // Ausfüllen: leere Felder gestrichelt und hell, ausgefüllte dünn und ruhig (die Handschrift zählt).
              // Anpassen: alle deutlich; unsichere Erkennung gestrichelt.
              const dashed = editable ? low : !filled && !over;
              const fillOpacity = sel ? 0.2 : over ? 0.12 : editable ? 0.1 : filled ? 0.03 : 0.07;
              const strokeOpacity = editable || sel || over ? 1 : filled ? 0.45 : 0.7;
              const canMove = editable && sel && !drawMode;
              return (
                <g key={f.id}>
                  <rect
                    data-testid={`ws-field-${f.id}`}
                    data-selected={sel || undefined}
                    data-low-confidence={low || undefined}
                    data-overflow={over || undefined}
                    data-filled={filled || undefined}
                    data-status={f.status}
                    x={rect.x}
                    y={rect.y}
                    width={rect.w}
                    height={rect.h}
                    rx={0.8}
                    fill={color}
                    fillOpacity={fillOpacity}
                    stroke={color}
                    strokeOpacity={strokeOpacity}
                    strokeWidth={(sel ? 2.5 : editable ? 1.5 : 1.2) / scale}
                    strokeDasharray={dashed ? `${5 / scale} ${3 / scale}` : undefined}
                    style={{
                      touchAction: canMove ? "none" : "auto",
                      cursor: canMove ? "move" : "pointer",
                      pointerEvents: drawMode ? "none" : "auto",
                    }}
                    onClick={() => props.onSelect(f.id)}
                    onPointerDown={
                      canMove
                        ? (e) =>
                            begin({ kind: "move", id: f.id, start: toMm(e), origin: f.rect }, e)
                        : undefined
                    }
                    onPointerMove={onMove}
                    onPointerUp={onUp}
                    onPointerCancel={onUp}
                  />
                  {n !== undefined && (
                    <g pointerEvents="none">
                      <circle
                        cx={rect.x}
                        cy={rect.y}
                        r={fs * 0.85}
                        fill={color}
                        fillOpacity={editable || sel || over ? 1 : 0.7}
                      />
                      <text
                        x={rect.x}
                        y={rect.y}
                        fontSize={fs}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="var(--color-accent-fg)"
                        fontWeight={600}
                      >
                        {n}
                      </text>
                    </g>
                  )}
                  {canMove && (
                    <>
                      {(
                        [
                          ["nw", rect.x, rect.y],
                          ["ne", rect.x + rect.w, rect.y],
                          ["se", rect.x + rect.w, rect.y + rect.h],
                          ["sw", rect.x, rect.y + rect.h],
                        ] as const
                      ).map(([h, cx, cy]) => (
                        <g key={h}>
                          <circle
                            cx={cx}
                            cy={cy}
                            r={dotR}
                            fill="var(--color-paper)"
                            stroke={color}
                            strokeWidth={2 / scale}
                            pointerEvents="none"
                          />
                          <circle
                            data-testid={`ws-handle-${h}`}
                            cx={cx}
                            cy={cy}
                            r={handleR}
                            fill="transparent"
                            style={{ touchAction: "none", cursor: "nwse-resize" }}
                            onPointerDown={(e) =>
                              begin({ kind: "resize", id: f.id, handle: h, origin: f.rect }, e)
                            }
                            onPointerMove={onMove}
                            onPointerUp={onUp}
                            onPointerCancel={onUp}
                          />
                        </g>
                      ))}
                    </>
                  )}
                </g>
              );
            })}
            {draft && draft.id === null && (
              <rect
                data-testid="ws-draft"
                x={draft.rect.x}
                y={draft.rect.y}
                width={draft.rect.w}
                height={draft.rect.h}
                fill="var(--color-accent)"
                fillOpacity={0.15}
                stroke="var(--color-accent)"
                strokeWidth={2 / scale}
                pointerEvents="none"
              />
            )}
          </svg>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border bg-surface px-3 py-1">
        {editable ? (
          <span
            data-testid="ws-snap-state"
            className={cn("text-small", snapOff ? "text-warning" : "text-muted")}
          >
            {snapOff ? tx.worksheet.snapOff : tx.worksheet.snapOn}
          </span>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            data-testid="ws-zoom-out"
            aria-label={tx.common.zoomOut}
            onClick={() => setZoom((z) => clamp(z / 1.25, MIN_ZOOM, MAX_ZOOM))}
          >
            <Minus />
          </Button>
          <button
            type="button"
            data-testid="ws-zoom-reset"
            className="min-h-11 min-w-14 rounded-md text-small tabular-nums hover:bg-surface-2"
            onClick={() => setZoom(1)}
          >
            {fmtPercent(Math.round(zoom * 100))}
          </button>
          <Button
            variant="ghost"
            size="icon"
            data-testid="ws-zoom-in"
            aria-label={tx.common.zoomIn}
            onClick={() => setZoom((z) => clamp(z * 1.25, MIN_ZOOM, MAX_ZOOM))}
          >
            <Plus />
          </Button>
        </div>
      </div>
    </div>
  );
}
