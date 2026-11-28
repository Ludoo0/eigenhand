import { isValidMasterKey } from "@gng/api/crypto";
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
  /** Master-Key der Handschrift-Verschlüsselung (ADR-0017), Pflicht. */
  DATA_MASTER_KEY: z
    .string()
    .refine(isValidMasterKey, "DATA_MASTER_KEY muss 32 Byte in base64 sein."),
  /** Mailversand für Erinnerungen an inaktive Konten. */
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_FROM: z.string().default("gng@localhost"),
  /** Kommagetrennte Instanz-Admins (von der Inaktivitäts-Löschung ausgenommen). */
  ADMIN_EMAILS: z.string().default(""),
  APP_ORIGIN: z.string().default("http://localhost:5173"),
  /** Kill-Switch (REQ-EXP-051): false erzwingt den PDF-Fallback. */
  GOODNOTES_EXPORT_ENABLED: bool(true),
  /** Allow-List der Queues dieses Prozesses (kommagetrennt, Gruppen wie `worksheet` erlaubt); leer = alle. */
  WORKER_QUEUES: z.string().default(""),
  /** Queues, die dieser Prozess nicht bearbeitet (z. B. der normale Worker ohne `worksheet`). */
  WORKER_QUEUES_EXCLUDE: z.string().default(""),
  /** Parallele Arbeitsblatt-Jobs je Prozess (ADR-0018: 1–2). */
  WORKSHEET_CONCURRENCY: z.coerce.number().int().min(1).max(2).default(1),
});
export type WorkerEnv = z.infer<typeof Env>;
export const parseEnv = (source: Record<string, string | undefined>): WorkerEnv =>
  Env.parse(source);
