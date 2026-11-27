/**
 * Deterministischer Zufall (ADR-0008).
 * xoshiro128** mit splitmix32-Seeding; reines TS, browser- und servertauglich.
 */

/** 32-bit FNV-1a über einen String. */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Leitet einen Block-Seed aus Dokument-Seed und Schlüssel ab: hash(docSeed, key). */
export function deriveSeed(seed: number, key: string): number {
  return hashString(`${seed >>> 0}:${key}`);
}

function splitmix32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };
}

const rotl = (x: number, k: number): number => ((x << k) | (x >>> (32 - k))) >>> 0;

export interface Rng {
  /** Gleichverteilt in [0, 1). */
  next(): number;
  /** Gleichverteilt in [min, max). */
  range(min: number, max: number): number;
  /** Ganzzahl in [0, n). */
  int(n: number): number;
  /** Normalverteilt (Box-Muller). */
  normal(mean?: number, sd?: number): number;
  /** Zufälliges Element. */
  pick<T>(items: readonly T[]): T;
  /** Unabhängiger Unter-Generator für einen Schlüssel. */
  fork(key: string): Rng;
}

export function createRng(seed: number): Rng {
  const sm = splitmix32(seed);
  let a = sm();
  let b = sm();
  let c = sm();
  let d = sm();
  if ((a | b | c | d) === 0) a = 1;

  const nextU32 = (): number => {
    const result = Math.imul(rotl(Math.imul(b, 5) >>> 0, 7), 9) >>> 0;
    const t = (b << 9) >>> 0;
    c ^= a;
    d ^= b;
    b ^= c;
    a ^= d;
    c ^= t;
    d = rotl(d, 11);
    return result;
  };

  const rng: Rng = {
    next: () => nextU32() / 0x1_0000_0000,
    range: (min, max) => min + (max - min) * rng.next(),
    int: (n) => Math.floor(rng.next() * n),
    normal: (mean = 0, sd = 1) => {
      const u = 1 - rng.next();
      const v = rng.next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    pick: (items) => {
      if (items.length === 0) throw new RangeError("pick() on empty array");
      return items[rng.int(items.length)] as (typeof items)[number];
    },
    fork: (key) => createRng(deriveSeed(seed, key)),
  };
  return rng;
}
