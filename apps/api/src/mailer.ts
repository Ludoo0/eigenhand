import nodemailer, { type Transporter } from "nodemailer";
import { logoAttachments } from "./mail/logo.ts";
import type { SmtpConfig } from "./smtp-env.ts";

/** `html` optional: dann `multipart/alternative` (text + html) mit eingebettetem Logo (CID). */
export type SendMail = (to: string, subject: string, text: string, html?: string) => Promise<void>;

type Transport = Pick<Transporter, "sendMail">;

/** Nodemailer-Optionen aus der SMTP-Konfiguration (einzeln testbar). */
export function smtpTransportOptions(e: SmtpConfig) {
  const auth =
    e.SMTP_USER && e.SMTP_PASSWORD ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined;
  return {
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: e.SMTP_SECURE,
    ignoreTLS: e.SMTP_IGNORE_TLS,
    requireTLS: e.SMTP_REQUIRE_TLS,
    ...(auth ? { auth } : {}),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    dnsTimeout: 10_000,
  };
}

/**
 * SMTP-Versand. Fehler werden ohne Empfänger und Inhalt protokolliert (REQ-NFR-040) und weitergereicht,
 * damit Aufrufer (z. B. der Inaktivitäts-Job) den Versand wiederholen können.
 */
export function createMailer(
  e: SmtpConfig,
  transport: Transport = nodemailer.createTransport(smtpTransportOptions(e)),
): SendMail {
  return async (to, subject, text, html) => {
    try {
      await transport.sendMail({
        from: e.SMTP_FROM,
        to,
        subject,
        text,
        ...(html ? { html, attachments: logoAttachments() } : {}),
      });
    } catch (err) {
      const f = err as { code?: unknown; responseCode?: unknown; command?: unknown };
      console.error(
        JSON.stringify({
          level: "error",
          msg: "mail send failed",
          host: e.SMTP_HOST,
          port: e.SMTP_PORT,
          code: typeof f.code === "string" ? f.code : undefined,
          responseCode: typeof f.responseCode === "number" ? f.responseCode : undefined,
          command: typeof f.command === "string" ? f.command : undefined,
        }),
      );
      throw err;
    }
  };
}
