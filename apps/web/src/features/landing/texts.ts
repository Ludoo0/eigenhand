import { landing as de, type LandingTexts } from "@/i18n/de/landing";
import { landing as en } from "@/i18n/en/landing";
import type { Lang } from "@/i18n/lang";

export type { LandingTexts, Lang };

/** Texte der Startseite in der Sprache der Adresse, unabhängig von der Spracheinstellung der App. */
export const landingTexts = (lang: Lang): LandingTexts => (lang === "de" ? de : en);

/** Sprache aus einem `data-lang`-Attribut; unbekannt = Deutsch. */
export const parseLang = (raw: string | undefined): Lang => (raw === "en" ? "en" : "de");
