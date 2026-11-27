import { z } from "zod";

/** GET /healthz (Liveness). */
export const Health = z.object({ status: z.literal("ok") });
export type Health = z.infer<typeof Health>;

/** GET /readyz (Datenbank und MinIO erreichbar). */
export const Readiness = z.object({
  status: z.enum(["ok", "degraded"]),
  checks: z.object({
    database: z.boolean(),
    storage: z.boolean(),
  }),
});
export type Readiness = z.infer<typeof Readiness>;
