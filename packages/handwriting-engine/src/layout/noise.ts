/**
 * Glatte, deterministische Value-Noise (2D) für die elastische Verzerrung (Spec 04 §4).
 * Reine Integer-Hashes + Smoothstep, keine plattformabhängigen Funktionen (ADR-0008).
 */
import { hashString } from "@gng/ink-core";

/** Hash zweier Gitterkoordinaten auf [-1, 1]. */
function lattice(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ seed) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 0x7fffffff - 1;
}

export type Noise2 = (x: number, y: number) => number;

/** Erzeugt eine 2D-Value-Noise-Funktion mit Werten in [-1, 1] (Gitterweite 1). */
export function createNoise2(seed: number, channel: string): Noise2 {
  const s = hashString(`${seed >>> 0}:noise:${channel}`) | 0;
  return (x, y) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = lattice(x0, y0, s);
    const b = lattice(x0 + 1, y0, s);
    const c = lattice(x0, y0 + 1, s);
    const d = lattice(x0 + 1, y0 + 1, s);
    const top = a + (b - a) * u;
    const bottom = c + (d - c) * u;
    return top + (bottom - top) * v;
  };
}
