/**
 * Sprache der Oberfläche (REQ-NFR-005): Deutsch oder Englisch.
 * Reihenfolge: eigene Auswahl auf diesem Gerät, sonst Browsersprache (`de*` = Deutsch, alles andere Englisch).
 * Nach der Anmeldung gilt die im Konto gespeicherte Sprache (`Me.locale`, siehe `useAccountLang`).
 */
export type Lang = "de" | "en";
export const LANGS: readonly Lang[] = ["de", "en"];

const STORAGE_KEY = "gng.lang";

/** `de`, `de-DE`, `de-AT` … ergibt Deutsch, alles andere Englisch. */
export const langOf = (locale: string | null | undefined): Lang =>
  /^de\b/i.test(locale ?? "") ? "de" : "en";

/** Wert für `accounts.locale`. */
export const localeOf = (lang: Lang): string => (lang === "de" ? "de-DE" : "en");

export function detectLang(stored: string | null, browser: readonly string[]): Lang {
  if (stored === "de" || stored === "en") return stored;
  return langOf(browser[0]);
}

function initialLang(): Lang {
  // Ohne Browser (Vorrendern der Startseite, Unit-Tests) gilt Deutsch.
  if (typeof window === "undefined" || typeof document === "undefined") return "de";
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    // localStorage nicht verfügbar (privater Modus o. Ä.)
  }
  return detectLang(
    stored,
    navigator.languages?.length ? navigator.languages : [navigator.language],
  );
}

export const lang: Lang = initialLang();

/**
 * Startseite für Besucher in der Sprache der Oberfläche (ADR-0027). Angemeldete landen von beiden Adressen in der App.
 */
export const homePath: "/" | "/en" = lang === "de" ? "/" : "/en";

/** Locale für Datums- und Zahlenformate; bei Englisch die Variante des Browsers (en-US, en-GB …). */
export const intlLocale: string =
  lang === "de"
    ? "de-DE"
    : typeof navigator !== "undefined" && /^en\b/i.test(navigator.language ?? "")
      ? navigator.language
      : "en-GB";

/**
 * Merkt sich die Sprache auf diesem Gerät und lädt die Seite neu. Das Neuladen ist Absicht: Beschriftungen
 * dürfen dadurch in Modul-Konstanten stehen. Ohne localStorage bleibt es bei der Browsersprache.
 */
export function switchLang(next: Lang): void {
  if (next === lang) return;
  try {
    localStorage.setItem(STORAGE_KEY, next);
    if (localStorage.getItem(STORAGE_KEY) !== next) return;
  } catch {
    return;
  }
  window.location.reload();
}
