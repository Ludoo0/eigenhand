import { useEffect } from "react";
import { type Lang, tx } from "@/i18n";

const BRAND = "Eigenhand";
const t = (name: string) => `${name} – ${BRAND}`;

/** Titel der Landingpage in der SPA; gleich wie `<title>` in `landing.html` und `landing-en.html`. */
export const LANDING_TITLES: Record<Lang, string> = {
  de: "Eigenhand – getippter Text in deiner Handschrift, als Goodnotes-Datei",
  en: "Eigenhand – typed text in your handwriting, as a Goodnotes file",
};

const RULES: [RegExp, string][] = [
  [/^\/login\/?$/, t(tx.common.signIn)],
  [/^\/auth\/callback\/?$/, t(tx.titles.signingIn)],
  [/^\/privacy\/?$/, t(tx.titles.privacy)],
  [/^\/consent\/?$/, t(tx.titles.consent)],
  [/^\/connect\/?$/, t(tx.titles.allowAccess)],
  [/^\/onboarding\/?$/, t(tx.titles.welcome)],
  [/^\/invitations\/[^/]+\/?$/, t(tx.titles.invitation)],
  [/^\/profiles\/?$/, t(tx.common.profiles)],
  [/^\/profiles\/[^/]+\/record\/?$/, t(tx.titles.record)],
  [/^\/profiles\/[^/]+\/?$/, t(tx.common.profile)],
  [/^\/documents\/[^/]+\/worksheet\/?$/, t(tx.common.worksheet)],
  [/^\/documents\/[^/]+\/?$/, t(tx.common.document)],
  [/^\/settings\/?$/, t(tx.common.settings)],
  [/^\/admin\/?$/, t(tx.common.admin)],
];

/** `document.title` für einen Pfad der SPA; die Startseite der App und Unbekanntes heißen nur „Eigenhand“. */
export function titleForPath(pathname: string): string {
  return RULES.find(([re]) => re.test(pathname))?.[1] ?? BRAND;
}

/** Setzt `document.title` (zentral im Shell, ein Aufruf pro Route). */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
