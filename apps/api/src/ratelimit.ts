/**
 * Rate Limits (REQ-API-040): Fixed-Window-Zähler im Speicher einer Instanz (Spec erlaubt Postgres
 * oder In-Memory pro Instanz; für den engeren Kreis mit einer API-Instanz genügt der Speicher).
 * Überschreitung → 429 `rate_limited` mit `Retry-After` (siehe `middleware/rate-limit.ts`).
 */
import type { RateLimitRule } from "@gng/api-contract";

export interface RateLimitResult {
  ok: boolean;
  /** Sekunden bis zum Ende des Fensters (nur bei `ok: false` relevant, mindestens 1). */
  retryAfterSeconds: number;
  remaining: number;
}

export interface RateLimiter {
  hit(rule: RateLimitRule, key: string): RateLimitResult;
}

export function createRateLimiter(now: () => number = Date.now): RateLimiter {
  const windows = new Map<string, { count: number; resetAt: number }>();
  let lastSweep = now();
  return {
    hit(rule, key) {
      const t = now();
      if (t - lastSweep > 60_000 || windows.size > 20_000) {
        for (const [k, w] of windows) if (w.resetAt <= t) windows.delete(k);
        lastSweep = t;
      }
      const id = `${rule.id}|${key}`;
      let w = windows.get(id);
      if (!w || w.resetAt <= t) {
        w = { count: 0, resetAt: t + rule.windowSeconds * 1000 };
        windows.set(id, w);
      }
      if (w.count >= rule.max)
        return {
          ok: false,
          retryAfterSeconds: Math.max(1, Math.ceil((w.resetAt - t) / 1000)),
          remaining: 0,
        };
      w.count++;
      return { ok: true, retryAfterSeconds: 0, remaining: rule.max - w.count };
    },
  };
}
