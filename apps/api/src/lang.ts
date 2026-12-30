/** Sprache für alles, was ohne Browser entsteht (Mails, Datenexport), REQ-NFR-005 / ADR-0027. */
import { eq } from "drizzle-orm";
import { type Db, schema } from "./db/index.ts";

export type Lang = "de" | "en";

/** `accounts.locale` (`de-DE`, `en`) als Sprache. */
export const langOf = (locale: string | null | undefined): Lang =>
  /^de\b/i.test(locale ?? "de") ? "de" : "en";

export const localeOf = (lang: Lang): string => (lang === "de" ? "de-DE" : "en");

/**
 * Sprache einer Anfrage aus `Accept-Language`; die Web-App setzt dort die gewählte Sprache. Es zählt der erste
 * Eintrag, wie im Browser. Ohne Header gilt Deutsch, passend zum Standard von `accounts.locale`.
 */
export const requestLang = (headers: Headers | null | undefined): Lang =>
  langOf(headers?.get("accept-language")?.split(/[,;]/)[0]?.trim() || undefined);

/** Sprache des Kontos, zu dem diese Adresse gehört; ohne Konto `undefined`. */
export async function langOfEmail(db: Db, email: string): Promise<Lang | undefined> {
  const [row] = await db
    .select({ locale: schema.tenantAccount.locale })
    .from(schema.user)
    .innerJoin(schema.accountMembers, eq(schema.accountMembers.userId, schema.user.id))
    .innerJoin(schema.tenantAccount, eq(schema.tenantAccount.id, schema.accountMembers.accountId))
    .where(eq(schema.user.email, email.toLowerCase()))
    .limit(1);
  return row && langOf(row.locale);
}

export async function langOfAccount(db: Db, accountId: string): Promise<Lang> {
  const [row] = await db
    .select({ locale: schema.tenantAccount.locale })
    .from(schema.tenantAccount)
    .where(eq(schema.tenantAccount.id, accountId));
  return langOf(row?.locale);
}
