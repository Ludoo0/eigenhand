import { ProblemCode, RATE_LIMITS } from "@gng/api-contract";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { CLIENT_IP_HEADER } from "./auth.ts";
import { countPlaintextRows } from "./crypto/index.ts";
import { newId } from "./db/ids.ts";
import type { AuthCtx, Deps, SessionUser } from "./deps.ts";
import { ProblemError, problemResponse } from "./errors.ts";
import { mcpRoutes } from "./mcp/routes.ts";
import { createHttpMetrics, renderMetrics } from "./metrics.ts";
import { apiRateLimit, appConfig, clientIp, enforceRateLimit } from "./middleware/rate-limit.ts";
import { oauthRoutes } from "./oauth/routes.ts";
import { createRateLimiter, type RateLimiter } from "./ratelimit.ts";
import { routes } from "./routes/index.ts";
import { securityHeaders } from "./security.ts";

export type AppEnv = {
  Variables: {
    requestId: string;
    deps: Deps;
    ctx: AuthCtx;
    user: SessionUser;
    limiter: RateLimiter;
  };
};

/** Problem Details nach RFC 9457 (Spec 07 §5). */
export const problem = problemResponse;

/** JSON-Bodies höchstens 2 MB (REQ-API-042); andere Medientypen (Uploads) prüfen ihre Routen selbst. */
export const JSON_BODY_LIMIT = 2 * 1024 * 1024;

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return d === 0;
}

const INVITATION_EMAIL_CODE_PER_IP = {
  id: "invitation_email_code_ip",
  max: 10,
  windowSeconds: 3600,
  by: "ip",
} as const;
const INVITATION_REGISTER_PER_IP = {
  id: "invitation_register_ip",
  max: 10,
  windowSeconds: 600,
  by: "ip",
} as const;

export function createApp(deps?: Deps) {
  const app = new Hono<AppEnv>();
  const limiter = createRateLimiter();
  const http = createHttpMetrics();
  const startedAt = Date.now();

  app.use("*", securityHeaders());

  app.use("*", async (c, next) => {
    const requestId = `req_${newId()}`;
    const t0 = performance.now();
    c.set("requestId", requestId);
    c.set("limiter", limiter);
    if (deps) c.set("deps", deps);
    await next();
    c.res.headers.set("X-Request-Id", requestId);
    http.observe(c.res.status, (performance.now() - t0) / 1000);
  });

  app.get("/healthz", (c) => c.json({ status: "ok" }));

  app.get("/readyz", async (c) => {
    const d = c.get("deps");
    let database = false;
    let storage = false;
    if (d) {
      database = await d.db.$client`select 1`.then(
        () => true,
        () => false,
      );
      storage = await d.storage.ping();
    }
    const ok = database && storage;
    // Warnung, kein Fehler (ADR-0017): Zeilen mit Klartext-Strichen, solange `crypto:migrate` nicht gelaufen ist.
    let plaintextRows = 0;
    if (database && d)
      plaintextRows = (await countPlaintextRows(d.db).catch(() => null))?.total ?? 0;
    return c.json(
      {
        status: ok ? "ok" : "degraded",
        checks: { database, storage, plaintextRows },
      },
      ok ? 200 : 503,
    );
  });

  /** Prometheus-Textformat; ohne `METRICS_TOKEN` deaktiviert (404), sonst Bearer-Token (konstante Zeit). */
  app.get("/metrics", async (c) => {
    const d = c.get("deps");
    const token = appConfig(c).metricsToken;
    if (!d || !token) return problem(c.get("requestId"), 404, "not_found", "Nicht gefunden.");
    const given = c.req.header("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
    if (!timingSafeEqual(new TextEncoder().encode(given), new TextEncoder().encode(token)))
      return problem(c.get("requestId"), 401, "auth.unauthenticated", "Nicht angemeldet.");
    return new Response(await renderMetrics(d, http, startedAt), {
      headers: { "content-type": "text/plain; version=0.0.4; charset=utf-8" },
    });
  });

  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    const handler = c.get("deps")?.authHandler;
    if (!handler) return problem(c.get("requestId"), 404, "not_found", "Nicht gefunden.");
    // Magic Link anfordern: 5/h je E-Mail und 20/h je IP (REQ-API-040); den Rest begrenzt better-auth.
    if (c.req.method === "POST" && c.req.path === "/api/auth/sign-in/magic-link") {
      enforceRateLimit(c, RATE_LIMITS.magicLinkPerIp, clientIp(c));
      const email = await c.req.raw
        .clone()
        .json()
        .then((b: unknown) =>
          typeof (b as { email?: unknown })?.email === "string"
            ? (b as { email: string }).email.trim().toLowerCase()
            : null,
        )
        .catch(() => null);
      if (email) enforceRateLimit(c, RATE_LIMITS.magicLinkPerEmail, email);
    }
    // Einmal-Code einlösen: 10 Versuche/10 min je IP und global 60/h (Brute-Force-Schutz, Code hat ~40 Bit).
    if (c.req.method === "POST" && c.req.path === "/api/auth/login-code/redeem") {
      enforceRateLimit(c, RATE_LIMITS.loginCodePerIp, clientIp(c));
      enforceRateLimit(c, RATE_LIMITS.loginCodeGlobal, "all");
    }
    // Einladung ohne Anmeldung (ADR-0024): Codes 10/h je IP, Registrierung 10/10 min je IP.
    if (c.req.method === "POST" && c.req.path === "/api/auth/invitation/email-code")
      enforceRateLimit(c, INVITATION_EMAIL_CODE_PER_IP, clientIp(c));
    if (c.req.method === "POST" && c.req.path === "/api/auth/invitation/register")
      enforceRateLimit(c, INVITATION_REGISTER_PER_IP, clientIp(c));
    // Client-IP für better-auth (Rate Limit, Session-IP): immer selbst ermittelt, nie vom Client.
    const headers = new Headers(c.req.raw.headers);
    headers.delete(CLIENT_IP_HEADER);
    const ip = clientIp(c);
    if (ip !== "unknown") headers.set(CLIENT_IP_HEADER, ip);
    return handler(new Request(c.req.raw, { headers }));
  });

  // MCP-Server und sein OAuth-Server (ADR-0026)
  app.route("/", oauthRoutes);
  app.route("/", mcpRoutes);

  app.use("/api/v1/*", async (c, next) => {
    const type = c.req.header("content-type") ?? "";
    if (type === "" || type.startsWith("application/json"))
      return bodyLimit({
        maxSize: JSON_BODY_LIMIT,
        onError: () =>
          problem(c.get("requestId"), 413, ProblemCode.payloadTooLarge, "Anfrage zu groß."),
      })(c, next);
    return next();
  });
  app.use("/api/v1/*", apiRateLimit(RATE_LIMITS.apiPerSession));
  app.route("/api/v1", routes);

  app.notFound((c) => problem(c.get("requestId"), 404, "not_found", "Nicht gefunden."));

  app.onError((err, c) => {
    const requestId = c.get("requestId") ?? `req_${newId()}`;
    if (err instanceof ProblemError) {
      const res = problem(requestId, err.status, err.code, err.title, err.extra);
      if (err.status === 429 && err.extra.retryAfterSeconds)
        res.headers.set("Retry-After", String(err.extra.retryAfterSeconds));
      return res;
    }
    if (err instanceof HTTPException) {
      const code = err.status === 401 ? "auth.unauthenticated" : `http.${err.status}`;
      return problem(requestId, err.status, code, err.message || "Fehler.");
    }
    // Keine Details nach außen (REQ-API-022).
    console.error(requestId, err);
    return problem(requestId, 500, "internal", "Interner Fehler.");
  });

  return app;
}

export type App = ReturnType<typeof createApp>;
