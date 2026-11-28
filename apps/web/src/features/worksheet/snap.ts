/** Einrasten von Feldkanten an erkannte Linien und Kästchen (REQ-PAP-033, Toleranz 2 mm). */
import type { PageSnap, RectMm } from "@gng/api-contract";
import type { Pt } from "./geometry.ts";

export const SNAP_TOLERANCE_MM = 2;

export interface SnapTargets {
  xs: number[];
  ys: number[];
}

/** Kandidatenlinien aus `pages[].snap`: Kästchenkanten, Linien-y und -Endpunkte. */
export function snapTargets(snap: PageSnap | undefined): SnapTargets {
  const xs = new Set<number>();
  const ys = new Set<number>();
  if (snap) {
    for (const l of snap.lines) {
      ys.add(l.y);
      xs.add(l.x1);
      xs.add(l.x2);
    }
    for (const b of snap.boxes) {
      xs.add(b.x);
      xs.add(b.x + b.w);
      ys.add(b.y);
      ys.add(b.y + b.h);
    }
  }
  return { xs: [...xs].sort((a, b) => a - b), ys: [...ys].sort((a, b) => a - b) };
}

/** Nächster Kandidat innerhalb der Toleranz, sonst `null`. */
export function nearest(
  v: number,
  candidates: readonly number[],
  tol = SNAP_TOLERANCE_MM,
): number | null {
  let best: number | null = null;
  let bestD = tol + 1e-9;
  for (const c of candidates) {
    const d = Math.abs(c - v);
    if (d <= bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}

/** Kleinster Versatz, mit dem eine der Kanten auf einen Kandidaten fällt (0 = nichts in Reichweite). */
function bestDelta(edges: readonly number[], candidates: readonly number[], tol: number): number {
  let best = 0;
  let bestAbs = tol + 1e-9;
  for (const e of edges) {
    const c = nearest(e, candidates, tol);
    if (c === null) continue;
    const d = c - e;
    if (Math.abs(d) < bestAbs) {
      best = d;
      bestAbs = Math.abs(d);
    }
  }
  return best;
}

/** Verschieben: links/rechts bzw. oben/unten rasten ein (die nächste Kante gewinnt). */
export function snapMove(
  r: RectMm,
  t: SnapTargets,
  enabled: boolean,
  tol = SNAP_TOLERANCE_MM,
): RectMm {
  if (!enabled) return r;
  return {
    ...r,
    x: r.x + bestDelta([r.x, r.x + r.w], t.xs, tol),
    y: r.y + bestDelta([r.y, r.y + r.h], t.ys, tol),
  };
}

/** Größe ändern/Aufziehen: der bewegte Eckpunkt rastet ein. */
export function snapPoint(p: Pt, t: SnapTargets, enabled: boolean, tol = SNAP_TOLERANCE_MM): Pt {
  if (!enabled) return p;
  return { x: nearest(p.x, t.xs, tol) ?? p.x, y: nearest(p.y, t.ys, tol) ?? p.y };
}
