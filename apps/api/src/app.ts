import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { newId } from "./db/ids.ts";
import type { AuthCtx, Deps, SessionUser } from "./deps.ts";
import { ProblemError, problemResponse } from "./errors.ts";
import { routes } from "./routes/index.ts";

export type AppEnv = {
  Variables: { requestId: string; deps: Deps; ctx: AuthCtx; user: SessionUser };
};

/** Problem Details nach RFC 9457 (Spec 07 §5). */
export const problem = problemResponse;

export function createApp(deps?: Deps) {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    const requestId = `req_${newId()}`;
    c.set("requestId", requestId);
    if (deps) c.set("deps", deps);
    await next();
    c.res.headers.set("X-Request-Id", requestId);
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
    return c.json(
      { status: ok ? "ok" : "degraded", checks: { database, storage } },
      ok ? 200 : 503,
    );
  });

  app.on(["GET", "POST"], "/api/auth/*", (c) => {
    const handler = c.get("deps")?.authHandler;
    if (!handler) return problem(c.get("requestId"), 404, "not_found", "Nicht gefunden.");
    return handler(c.req.raw);
  });

  app.route("/api/v1", routes);

  app.notFound((c) => problem(c.get("requestId"), 404, "not_found", "Nicht gefunden."));

  app.onError((err, c) => {
    const requestId = c.get("requestId") ?? `req_${newId()}`;
    if (err instanceof ProblemError)
      return problem(requestId, err.status, err.code, err.title, err.extra);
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
