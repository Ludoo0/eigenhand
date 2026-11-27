import type { Point, Stroke } from "@gng/ink-core";
import { finalizePressure, type PressurePoint } from "./pressure.ts";

/** Ein Messpunkt in Feldkoordinaten (mm), noch mit absolutem Zeitstempel. */
export interface Sample {
  x: number;
  y: number;
  /** PointerEvent.timeStamp (ms) */
  ts: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
}

/** Minimales Abbild eines PointerEvents (damit die Logik ohne DOM testbar bleibt). */
export interface PointerLike {
  clientX: number;
  clientY: number;
  timeStamp: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
}

const round = (v: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

/** px (relativ zum Feld) -> mm. `mmPerCssPx` kommt aus der Kalibrierung. */
export const pxToMm = (px: number, mmPerCssPx: number): number => round(px * mmPerCssPx, 3);
export const mmToPx = (mm: number, mmPerCssPx: number): number => mm / mmPerCssPx;

export function sampleFromPointer(
  ev: PointerLike,
  rect: { left: number; top: number },
  mmPerCssPx: number,
): Sample {
  return {
    x: pxToMm(ev.clientX - rect.left, mmPerCssPx),
    y: pxToMm(ev.clientY - rect.top, mmPerCssPx),
    ts: ev.timeStamp,
    pressure: ev.pressure,
    tiltX: ev.tiltX,
    tiltY: ev.tiltY,
  };
}

const clampTilt = (v: number): number => Math.min(90, Math.max(-90, Number.isFinite(v) ? v : 0));

/**
 * Sammelt die Punkte eines Strichs. Zeitstempel sind relativ zum Strichbeginn und monoton
 * (REQ-SMP-022), der pointerup-Punkt wird nur übernommen, wenn er nicht vor dem letzten Punkt liegt.
 * Zeigerzuordnung geschieht über den aktiven Strich, nicht über die pointerId (REQ-SMP-006).
 */
export class StrokeCapture {
  readonly pointerType: string;
  readonly pointerId: number;
  private readonly startTs: number;
  private readonly pts: PressurePoint[] = [];
  private lastTs: number;

  constructor(pointerType: string, pointerId: number, first: Sample) {
    this.pointerType = pointerType;
    this.pointerId = pointerId;
    this.startTs = first.ts;
    this.lastTs = first.ts;
    this.pts.push(this.convert(first, 0));
  }

  private convert(s: Sample, t: number): PressurePoint {
    return {
      x: s.x,
      y: s.y,
      t: round(t, 2),
      p: s.pressure,
      tiltX: clampTilt(s.tiltX),
      tiltY: clampTilt(s.tiltY),
    };
  }

  get length(): number {
    return this.pts.length;
  }

  /** Aktuelle Punkte (für das Zeichnen), mit Rohdruck. */
  get points(): readonly PressurePoint[] {
    return this.pts;
  }

  /** Zwischenpunkte (coalesced). Doppelte Zeitstempel bleiben erlaubt, Rückschritte werden angehoben. */
  addMoves(samples: readonly Sample[]): void {
    for (const s of samples) {
      const ts = Math.max(s.ts, this.lastTs);
      this.lastTs = ts;
      this.pts.push(this.convert(s, ts - this.startTs));
    }
  }

  /** @returns true, wenn der pointerup-Punkt übernommen wurde. */
  addUp(s: Sample): boolean {
    if (s.ts < this.lastTs) return false;
    this.lastTs = s.ts;
    this.pts.push(this.convert(s, s.ts - this.startTs));
    return true;
  }

  toStroke(): Stroke {
    const points: Point[] = finalizePressure(this.pts);
    return { points };
  }
}

/** Zwei Tipps mit dem Finger kurz nacheinander am selben Ort (leert das Feld). */
export class DoubleTapDetector {
  private last: { ts: number; x: number; y: number } | null = null;
  constructor(
    private readonly maxGapMs = 350,
    private readonly maxDistPx = 30,
  ) {}

  /** @returns true bei Doppeltipp */
  tap(ts: number, x: number, y: number): boolean {
    const prev = this.last;
    if (
      prev &&
      ts - prev.ts <= this.maxGapMs &&
      Math.hypot(x - prev.x, y - prev.y) <= this.maxDistPx
    ) {
      this.last = null;
      return true;
    }
    this.last = { ts, x, y };
    return false;
  }
}
