import { ProblemCode, type RateLimitRule } from "@gng/api-contract";
import { getConnInfo } from "@hono/bun";
import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "../app.ts";
import { DEFAULT_CONFIG } from "../deps.ts";
import { ProblemError } from "../errors.ts";

export const appConfig = (c: Context<AppEnv>) => ({
  ...DEFAULT_CONFIG,
  ...c.get("deps")?.config,
});

/**
 * Client-IP bei `TRUST_PROXY`: Eintrag `trustProxyHops` von rechts in `X-Forwarded-For`. Jeder vertrauenswürdige
 * Proxy hängt die Adresse seines Peers an; ein vom Client mitgeschicktes Präfix steht links davon und wird
 * ignoriert (nicht fälschbar). Mit weniger Einträgen als Hops zählt der erste. Ohne XFF `X-Real-IP`, sonst
 * die Verbindungsadresse.
 */
export function clientIp(c: Context<AppEnv>): string {
  const cfg = appConfig(c);
  if (cfg.trustProxy) {
    const chain = (c.req.header("x-forwarded-for") ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const hops = Math.max(1, cfg.trustProxyHops ?? 1);
    const xff = chain.length > 0 ? chain[Math.max(0, chain.length - hops)] : undefined;
    if (xff) return xff;
    const real = c.req.header("x-real-ip")?.trim();
    if (real) return real;
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}

/** Zählt einen Treffer und wirft bei Überschreitung 429 (mit `retryAfterSeconds`, Header setzt `onError`). */
export function enforceRateLimit(c: Context<AppEnv>, rule: RateLimitRule, key: string): void {
  if (!appConfig(c).rateLimitEnabled) return;
  const r = c.get("limiter").hit(rule, key);
  if (!r.ok)
    throw new ProblemError(429, ProblemCode.rateLimited, "Zu viele Anfragen. Bitte warte kurz.", {
      retryAfterSeconds: r.retryAfterSeconds,
    });
}

/** Rate Limit je Konto (nach `requireMember`), z. B. Exporte und Uploads. */
export const rateLimitPerAccount =
  (rule: RateLimitRule): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    enforceRateLimit(c, rule, c.get("ctx").accountId);
    await next();
  };

/** Allgemeine API-Grenze je Session (Cookie), ohne Cookie je IP (REQ-API-040). */
export const apiRateLimit =
  (rule: RateLimitRule): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    const cookie = c.req.header("cookie");
    const key = cookie ? `s:${Bun.hash(cookie).toString(36)}` : `ip:${clientIp(c)}`;
    enforceRateLimit(c, rule, key);
    await next();
  };
