import { z } from "zod";

/** Boolesche Env-Variable: leer = Default, `false`/`0`/`no`/`off` = false, sonst true. */
export const envBool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) =>
      v === undefined || v === "" ? def : !["false", "0", "no", "off"].includes(v.toLowerCase()),
    );

/** SMTP-Einstellungen, gemeinsam für API und Worker (Dev: Mailpit auf localhost:1025 ohne TLS/Login). */
export const smtpShape = {
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  /** Absender, auch mit Anzeigename: `Eigenhand <noreply@example.org>`. */
  SMTP_FROM: z.string().default("gng@localhost"),
  /** Login nur, wenn beides gesetzt ist. */
  SMTP_USER: z.string().default(""),
  SMTP_PASSWORD: z.string().default(""),
  /** true = implizites TLS (typisch Port 465); false = STARTTLS, sobald der Server es anbietet. */
  SMTP_SECURE: envBool(false),
  /** true = ohne TLS (STARTTLS oder implizit) kein Versand. */
  SMTP_REQUIRE_TLS: envBool(false),
  /** true = STARTTLS nie nutzen (nur Dev/Mailpit; in Produktion verboten). */
  SMTP_IGNORE_TLS: envBool(false),
} as const;

export type SmtpConfig = {
  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_FROM: string;
  SMTP_USER: string;
  SMTP_PASSWORD: string;
  SMTP_SECURE: boolean;
  SMTP_REQUIRE_TLS: boolean;
  SMTP_IGNORE_TLS: boolean;
};
