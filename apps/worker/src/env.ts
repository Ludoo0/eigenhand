import { z } from "zod";

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) =>
      v === undefined || v === "" ? def : !["false", "0", "no", "off"].includes(v.toLowerCase()),
    );

const Env = z.object({
  DATABASE_URL: z.string().default("postgres://gng:gng@localhost:5432/gng"),
  S3_ENDPOINT: z.string().default("http://localhost:9000"),
  S3_ACCESS_KEY: z.string().default("gng"),
  S3_SECRET_KEY: z.string().default("gng-dev-secret"),
  S3_BUCKET: z.string().default("gng"),
  /** Kill-Switch (REQ-EXP-051): false erzwingt den PDF-Fallback. */
  GOODNOTES_EXPORT_ENABLED: bool(true),
});
export type WorkerEnv = z.infer<typeof Env>;
export const parseEnv = (source: Record<string, string | undefined>): WorkerEnv =>
  Env.parse(source);
