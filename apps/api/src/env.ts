import { z } from "zod";
import { isValidMasterKey } from "./crypto/index.ts";
import { smtpShape } from "./smtp-env.ts";

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? def : !["false", "0", "no"].includes(v)));

const EnvSchema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1).default("postgres://gng:gng@localhost:5432/gng"),
  S3_ENDPOINT: z.string().default("http://localhost:9000"),
  S3_ACCESS_KEY: z.string().default("gng"),
  S3_SECRET_KEY: z.string().default("gng-dev-secret"),
  S3_BUCKET: z.string().default("gng"),
  // Dev-Default; in Produktion MUSS ein eigener Wert gesetzt werden.
  BETTER_AUTH_SECRET: z.string().min(16).default("dev-only-secret-change-me-please-0123456789"),
  /** Öffentliche Basis-URL der API (better-auth baseURL). */
  API_ORIGIN: z.string().default("http://localhost:3000"),
  APP_ORIGIN: z.string().default("http://localhost:5173"),
  ...smtpShape,
  /** Master-Key für die Verschlüsselung der Handschrift (ADR-0017): 32 Byte, base64. Pflicht, kein Default. */
  DATA_MASTER_KEY: z
    .string()
    .refine(
      isValidMasterKey,
      "DATA_MASTER_KEY muss 32 Byte in base64 sein (z. B. `openssl rand -base64 32`).",
    ),
  /** Kommagetrennte Instanz-Admins (Spec 09, REQ-ACC-007). */
  ADMIN_EMAILS: z.string().default(""),
  /** Standard false: Konten entstehen nur per Einladungslink (ADR-0009); Admins aus ADMIN_EMAILS dürfen sich immer anmelden. */
  OPEN_SIGNUP: bool(false),
  /** Kill-Switch (REQ-EXP-051): false erzwingt den PDF-Fallback. */
  GOODNOTES_EXPORT_ENABLED: bool(true),
  EXPORT_TTL_DAYS: z.coerce.number().int().positive().default(7),
  /** WebAuthn Relying Party: Domain ohne Schema/Port (Passkeys sind daran gebunden). */
  PASSKEY_RP_ID: z.string().default("localhost"),
  PASSKEY_RP_NAME: z.string().default("Eigenhand"),
  /** Bearer-Token für /metrics; leer = Endpunkt deaktiviert (404). */
  METRICS_TOKEN: z.string().default(""),
  /** `__Host-`-Session-Cookie mit Secure (REQ-ACC-012). Leer = automatisch, wenn API_ORIGIN mit https beginnt. */
  SECURE_COOKIES: z
    .string()
    .optional()
    .transform((v) =>
      v === undefined || v === "" ? undefined : !["false", "0", "no"].includes(v),
    ),
  /** Rate Limits (REQ-API-040) an/aus, nur für Tests und Lasttests abschaltbar. */
  RATE_LIMIT_ENABLED: bool(true),
  /** Client-IP aus `X-Forwarded-For` lesen (hinter Caddy true). */
  TRUST_PROXY: bool(true),
  /**
   * Anzahl Proxys vor der API, die jeweils die Peer-IP an `X-Forwarded-For` anhängen (nur mit TRUST_PROXY).
   * Die Client-IP ist der Eintrag `hops` von rechts. Nur Caddy: 1; Traefik -> Caddy -> API: 2.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(10).default(1),
  /** Landingpage/Demo (ADR-0025): off (Standard) oder showcase; alles andere ist ein Startfehler. */
  DEMO_MODE: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? "off" : v.trim()))
    .pipe(z.enum(["off", "showcase"])),
  LANDING_CONTACT_URL: z.string().default(""),
  LANDING_CONTACT_LABEL: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? "Zugang anfragen" : v.trim())),
  LEGAL_IMPRINT_URL: z.string().default(""),
});

export type Env = z.infer<typeof EnvSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  return EnvSchema.parse(source);
}

let cached: Env | undefined;

/** Lazy: wird erst beim ersten Zugriff geparst. */
export const env: Env = new Proxy({} as Env, {
  get(_t, prop) {
    cached ??= parseEnv(process.env);
    return cached[prop as keyof Env];
  },
});

export const secureCookies = (e: Pick<Env, "SECURE_COOKIES" | "API_ORIGIN">): boolean =>
  e.SECURE_COOKIES ?? e.API_ORIGIN.startsWith("https://");

export const adminEmails = (e: Pick<Env, "ADMIN_EMAILS">): string[] =>
  e.ADMIN_EMAILS.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

/** `APP_ORIGIN` darf mehrere kommagetrennte Origins enthalten (Vite direkt und Caddy im LAN). */
export const appOrigins = (e: Pick<Env, "APP_ORIGIN">): string[] =>
  e.APP_ORIGIN.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
