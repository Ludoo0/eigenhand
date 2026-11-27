import type { Point } from "@gng/ink-core";

/** Punkt mit Rohdruck (vor der Druck-Erkennung). */
export type PressurePoint = Omit<Point, "p"> & { p: number };

/**
 * REQ-SMP-021: Ein Stift ohne Drucksensor liefert für alle Punkte denselben pressure-Wert
 * (nur der letzte Punkt darf 0 sein, das ist der pointerup).
 */
export function hasNoPressure(pressures: readonly number[]): boolean {
  if (pressures.length === 0) return true;
  const last = pressures[pressures.length - 1] as number;
  const body = last === 0 && pressures.length > 1 ? pressures.slice(0, -1) : pressures;
  const first = body[0] as number;
  return body.every((v) => v === first);
}

/** Entfernt `p` aus allen Punkten, wenn kein Druck erkannt wird; sonst bleibt `p` (auf 0..1 begrenzt). */
export function finalizePressure(points: readonly PressurePoint[]): Point[] {
  const absent = hasNoPressure(points.map((pt) => pt.p));
  return points.map((pt) => {
    const { p, ...rest } = pt;
    return absent ? rest : { ...rest, p: Math.min(1, Math.max(0, p)) };
  });
}
