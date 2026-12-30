import type { Stroke } from "@gng/ink-core";
import { useCallback, useEffect, useRef } from "react";
import { tx } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  DoubleTapDetector,
  mmToPx,
  type Sample,
  StrokeCapture,
  sampleFromPointer,
} from "./capture.ts";
import { drawCell, readColors } from "./draw.ts";
import { hasNoPressure } from "./pressure.ts";
import type { CellEntry } from "./store.ts";

const supportsCoalesced =
  typeof PointerEvent !== "undefined" && "getCoalescedEvents" in PointerEvent.prototype;
const supportsPredicted =
  typeof PointerEvent !== "undefined" && "getPredictedEvents" in PointerEvent.prototype;

export interface RecorderCellProps {
  index: number;
  cell: CellEntry;
  active: boolean;
  /** false, solange nicht kalibriert ist */
  enabled: boolean;
  /** Schalter „Maus/Finger erlauben“ (REQ-SMP-001) */
  allowTouch: boolean;
  mmPerCssPx: number;
  /** Feld wurde angetippt oder der Stift setzt an */
  onActivate: (cellKey: string) => void;
  /** Ein neuer Strich beginnt (Auto-Weiter-Timer abbrechen) */
  onStrokeStart: (cellKey: string) => void;
  onStroke: (cellKey: string, stroke: Stroke, pointerType: string) => void;
  /** Doppeltipp mit dem Finger */
  onClear: (cellKey: string) => void;
  /** `true`, wenn der Stift keinen Druck liefert (nur Stift-Eingabe) */
  onPressureInfo: (absent: boolean) => void;
}

interface Active {
  capture: StrokeCapture;
  rect: DOMRect;
  predicted: Sample[];
}

export function RecorderCell(props: RecorderCellProps) {
  const { cell, index } = props;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef<Active | null>(null);
  const frameRef = useRef(0);
  const tapRef = useRef(new DoubleTapDetector());
  const propsRef = useRef(props);
  propsRef.current = props;

  const widthPx = mmToPx(cell.guide.widthMm, props.mmPerCssPx);
  const heightPx = mmToPx(cell.guide.heightMm, props.mmPerCssPx);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d", { desynchronized: true });
    if (!canvas || !ctx) return;
    const p = propsRef.current;
    const dpr = window.devicePixelRatio || 1;
    const a = activeRef.current;
    const toPoint = (s: Sample) => ({ x: s.x, y: s.y, t: 0, p: s.pressure });
    drawCell(ctx, {
      width: canvas.width / dpr,
      height: canvas.height / dpr,
      dpr,
      mmPerCssPx: p.mmPerCssPx,
      guide: p.cell.guide,
      colors: readColors(canvas),
      strokes: p.cell.strokes,
      live: a ? { points: a.capture.points, predicted: a.predicted.map(toPoint) } : null,
    });
  }, []);

  const scheduleDraw = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      draw();
    });
  }, [draw]);

  // Canvas-Größe an CSS-Größe und DPR koppeln
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      draw();
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [draw]);

  // Neu zeichnen, wenn sich Striche, Größe oder Kalibrierung ändern (auch bei Farbwechsel hell/dunkel)
  useEffect(() => {
    draw();
  }, [draw, cell.cellKey, cell.strokes, props.mmPerCssPx, widthPx, heightPx]);

  // Native Listener: nötig für getCoalescedEvents/getPredictedEvents und die volle Eingaberate
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const accepts = (e: PointerEvent) =>
      propsRef.current.enabled && (propsRef.current.allowTouch || e.pointerType === "pen");

    const sample = (e: PointerEvent, rect: DOMRect): Sample =>
      sampleFromPointer(e, rect, propsRef.current.mmPerCssPx);

    const onDown = (e: PointerEvent) => {
      const p = propsRef.current;
      if (!accepts(e)) {
        // Finger tippt nur: Feld aktivieren, Doppeltipp leert das Feld.
        if (e.pointerType === "touch" && p.enabled) {
          p.onActivate(p.cell.cellKey);
          if (tapRef.current.tap(e.timeStamp, e.clientX, e.clientY)) p.onClear(p.cell.cellKey);
        }
        return;
      }
      if (activeRef.current) return;
      e.preventDefault();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // synthetische oder bereits beendete Zeiger: ohne Capture weiterzeichnen
      }
      const rect = canvas.getBoundingClientRect();
      p.onActivate(p.cell.cellKey);
      p.onStrokeStart(p.cell.cellKey);
      activeRef.current = {
        capture: new StrokeCapture(e.pointerType, e.pointerId, sample(e, rect)),
        rect,
        predicted: [],
      };
      scheduleDraw();
    };

    const onMove = (e: PointerEvent) => {
      const a = activeRef.current;
      if (!a) return;
      // Palm Rejection: nur der Zeigertyp des aktiven Strichs zählt (REQ-SMP-006).
      if (e.pointerType !== a.capture.pointerType) return;
      e.preventDefault();
      const coalesced = supportsCoalesced ? e.getCoalescedEvents() : [];
      const source = coalesced.length > 0 ? coalesced : [e];
      a.capture.addMoves(source.map((c) => sample(c, a.rect)));
      const predicted = supportsPredicted ? e.getPredictedEvents() : [];
      a.predicted = predicted.map((c) => sample(c, a.rect));
      scheduleDraw();
    };

    const finish = (e: PointerEvent, withUpPoint: boolean) => {
      const a = activeRef.current;
      if (!a || e.pointerType !== a.capture.pointerType) return;
      if (withUpPoint) a.capture.addUp(sample(e, a.rect));
      activeRef.current = null;
      const p = propsRef.current;
      const stroke = a.capture.toStroke();
      if (a.capture.pointerType === "pen" && a.capture.length >= 3) {
        p.onPressureInfo(hasNoPressure(a.capture.points.map((pt) => pt.p)));
      }
      p.onStroke(p.cell.cellKey, stroke, a.capture.pointerType);
      scheduleDraw();
    };
    const onUp = (e: PointerEvent) => finish(e, true);
    const onCancel = (e: PointerEvent) => finish(e, false);

    const block = (e: Event) => e.preventDefault();
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onCancel);
    canvas.addEventListener("touchstart", block, { passive: false });
    canvas.addEventListener("contextmenu", block);
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("touchstart", block);
      canvas.removeEventListener("contextmenu", block);
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [scheduleDraw]);

  return (
    <div
      className={cn(
        "relative shrink-0 rounded-lg border-2 bg-paper shadow-sm transition-colors duration-[var(--duration-fast)] motion-reduce:transition-none",
        props.active ? "border-accent ring-2 ring-ring" : "border-border",
        !props.enabled && "opacity-60",
      )}
      data-active={props.active}
      data-captured={cell.captured}
    >
      <canvas
        ref={canvasRef}
        data-testid={props.active ? "recorder-cell" : `recorder-cell-${index}`}
        role="img"
        aria-label={tx.recorder.cellLabel(
          index + 1,
          cell.label,
          cell.captured ? tx.recorder.cellWritten : tx.recorder.cellEmpty,
        )}
        className="block touch-none select-none rounded-lg [-webkit-touch-callout:none]"
        style={{ width: widthPx, height: heightPx, touchAction: "none" }}
      />
      {cell.overflow && (
        <span className="pointer-events-none absolute inset-x-0 bottom-1 text-center text-small text-warning">
          {tx.recorder.writeSmaller}
        </span>
      )}
    </div>
  );
}
