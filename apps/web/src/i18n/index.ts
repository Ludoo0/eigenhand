import { serverTextEn } from "@gng/api-contract";
import { de, type Messages } from "./de";
import { en } from "./en";
import { intlLocale, lang } from "./lang";

export { homePath, intlLocale, LANGS, type Lang, lang, langOf, localeOf, switchLang } from "./lang";

/** Zahl mit fester Zahl an Nachkommastellen: „1,5“ bzw. „1.5“. */
export const fmtDecimal = (n: number, digits = 1): string =>
  n.toLocaleString(intlLocale, { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** „85 %“ auf Deutsch, „85%“ auf Englisch. */
export const fmtPercent = (n: number): string => (lang === "de" ? `${n} %` : `${n}%`);

/** Vom Server oder der Engine gelieferte, deutsch formulierte Meldung in der Sprache der Oberfläche. */
export const serverText = (message: string): string =>
  lang === "de" ? message : serverTextEn(message);

/** Alle Texte der Oberfläche in der aktiven Sprache. */
export const tx: Messages = lang === "de" ? de : en;
