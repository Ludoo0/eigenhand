import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { appConfig } from "../middleware/rate-limit.ts";
import { DEFAULT_PUBLIC_CONFIG } from "../public-config.ts";

/** Öffentliche Routen ohne Session und ohne Einwilligungsprüfung (ADR-0025). */
export const publicRoutes = new Hono<AppEnv>();

publicRoutes.get("/public/config", (c) => {
  c.header("Cache-Control", "public, max-age=300");
  return c.json(appConfig(c).publicConfig ?? DEFAULT_PUBLIC_CONFIG);
});
