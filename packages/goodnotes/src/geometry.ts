/**
 * Umwandlung Punktfolge ↔ quadratische Bézier-Segmente (Kugelschreiber-Geometrie).
 * Schreiben: Mittelpunkt-Glättung (Kontrollpunkt = Abtastpunkt, Endpunkt = Mitte zum nächsten).
 */
import type { BallpointGeometry, QuadSegment, Vec2 } from "./tpl.ts";

/** Entfernt Punkte, die näher als `minDist` am vorigen liegen (letzter Punkt bleibt). */
export function simplify(points: Vec2[], minDist: number): Vec2[] {
  if (points.length <= 2) return points.slice();
  const out: Vec2[] = [points[0] as Vec2];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i] as Vec2;
    const last = out[out.length - 1] as Vec2;
    if (Math.hypot(p.x - last.x, p.y - last.y) >= minDist) out.push(p);
  }
  out.push(points[points.length - 1] as Vec2);
  return out;
}

/** Einzelpunkt-Striche werden als winziges Segment kodiert (wie natural-ink, [T]). */
const DOT_EPSILON = 0.001;

export function pointsToBallpoint(points: Vec2[], width: number): BallpointGeometry {
  if (points.length === 0) throw new RangeError("stroke without points");
  const start = points[0] as Vec2;
  const quads: QuadSegment[] = [];
  if (points.length === 1) {
    const end = { x: start.x + DOT_EPSILON, y: start.y };
    quads.push({ c: { ...start }, p: end });
  } else if (points.length === 2) {
    const b = points[1] as Vec2;
    quads.push({ c: { x: (start.x + b.x) / 2, y: (start.y + b.y) / 2 }, p: { ...b } });
  } else {
    for (let i = 1; i < points.length - 1; i++) {
      const c = points[i] as Vec2;
      const n = points[i + 1] as Vec2;
      const isLast = i === points.length - 2;
      quads.push({
        c: { ...c },
        p: isLast ? { ...n } : { x: (c.x + n.x) / 2, y: (c.y + n.y) / 2 },
      });
    }
  }
  return {
    version: 2,
    width,
    commands: [0, ...quads.map(() => 1)],
    moves: [{ ...start }],
    quads,
    trailer: 1,
    widthSamples: [],
  };
}

/** Tastet die Geometrie ab (für Reader/Validierung). `steps` Punkte pro Segment. */
export function ballpointToPoints(g: BallpointGeometry, steps = 4): Vec2[] {
  const out: Vec2[] = [];
  let moveIdx = 0;
  let quadIdx = 0;
  let cur: Vec2 = { x: 0, y: 0 };
  for (const cmd of g.commands) {
    if (cmd === 0) {
      cur = g.moves[moveIdx++] ?? cur;
      out.push({ ...cur });
    } else if (cmd === 1) {
      const q = g.quads[quadIdx++];
      if (!q) break;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const a = (1 - t) * (1 - t);
        const b = 2 * (1 - t) * t;
        const c = t * t;
        out.push({ x: a * cur.x + b * q.c.x + c * q.p.x, y: a * cur.y + b * q.c.y + c * q.p.y });
      }
      cur = q.p;
    }
  }
  return out;
}
