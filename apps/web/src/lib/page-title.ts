import { useEffect } from "react";

const BRAND = "Eigenhand";
const t = (name: string) => `${name} – ${BRAND}`;

/** Titel der Landingpage in der SPA; gleich wie `<title>` in `landing.html`. */
export const LANDING_TITLE =
  "Eigenhand – getippter Text in deiner Handschrift, als Goodnotes-Datei";

const RULES: [RegExp, string][] = [
  [/^\/login\/?$/, t("Anmelden")],
  [/^\/auth\/callback\/?$/, t("Anmeldung")],
  [/^\/privacy\/?$/, t("Datenschutz")],
  [/^\/consent\/?$/, t("Einwilligung")],
  [/^\/connect\/?$/, t("Zugriff erlauben")],
  [/^\/onboarding\/?$/, t("Willkommen")],
  [/^\/invitations\/[^/]+\/?$/, t("Einladung")],
  [/^\/profiles\/?$/, t("Profile")],
  [/^\/profiles\/[^/]+\/record\/?$/, t("Handschrift aufnehmen")],
  [/^\/profiles\/[^/]+\/?$/, t("Profil")],
  [/^\/documents\/[^/]+\/worksheet\/?$/, t("Arbeitsblatt")],
  [/^\/documents\/[^/]+\/?$/, t("Dokument")],
  [/^\/settings\/?$/, t("Einstellungen")],
  [/^\/admin\/?$/, t("Verwaltung")],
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
