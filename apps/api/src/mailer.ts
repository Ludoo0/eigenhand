import nodemailer from "nodemailer";
import type { Env } from "./env.ts";

/** SMTP-Versand (Dev: Mailpit auf Port 1025). */
export function createMailer(e: Pick<Env, "SMTP_HOST" | "SMTP_PORT" | "SMTP_FROM">) {
  const transport = nodemailer.createTransport({
    host: e.SMTP_HOST,
    port: e.SMTP_PORT,
    secure: false,
    ignoreTLS: true,
  });
  return async (to: string, subject: string, text: string): Promise<void> => {
    await transport.sendMail({ from: e.SMTP_FROM, to, subject, text });
  };
}
