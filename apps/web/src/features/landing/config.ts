import { DEMO_DEFAULT_MAX_CHARS, parseMaxChars } from "./limits";

/** Nur `https:` oder `mailto:` (ADR-0025); alles andere (leer, Platzhalter, `javascript:`) gilt als nicht gesetzt. */
export function safeUrl(raw: string | undefined | null): string | undefined {
  const v = raw?.trim();
  return v && /^(https:\/\/|mailto:)\S+$/i.test(v) ? v : undefined;
}

export interface LandingConfig {
  showcase: boolean;
  contactUrl?: string;
  contactLabel: string;
  imprintUrl?: string;
  demoMaxChars: number;
}

/**
 * Konfiguration aus den `VITE_`-Variablen (Build/Dev/E2E). Zur Laufzeit gilt `GET /api/v1/public/config`
 * (`usePublicConfig`); dies ist nur der Rückfall.
 */
export function readLandingConfig(
  env: Record<string, string | undefined> = import.meta.env,
): LandingConfig {
  return {
    showcase: env.VITE_DEMO_MODE === "showcase",
    contactUrl: safeUrl(env.VITE_LANDING_CONTACT_URL),
    contactLabel: env.VITE_LANDING_CONTACT_LABEL?.trim() || "Zugang anfragen",
    imprintUrl: safeUrl(env.VITE_LEGAL_IMPRINT_URL),
    demoMaxChars: env.VITE_DEMO_MAX_CHARS
      ? parseMaxChars(env.VITE_DEMO_MAX_CHARS)
      : DEMO_DEFAULT_MAX_CHARS,
  };
}
