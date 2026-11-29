import type { PublicConfig } from "@gng/api-contract";

/** Wie im Gateway: nur `https://…` oder `mailto:…` ohne Leerzeichen (Groß/Klein egal), sonst `null`. */
export function safeLinkUrl(value: string | undefined): string | null {
  const v = (value ?? "").trim();
  if (v === "" || /\s/.test(v)) return null;
  if (/^https:\/\/\S+$/i.test(v) || /^mailto:\S+$/i.test(v)) return v;
  return null;
}

export interface PublicConfigEnv {
  DEMO_MODE: "off" | "showcase";
  LANDING_CONTACT_URL: string;
  LANDING_CONTACT_LABEL: string;
  LEGAL_IMPRINT_URL: string;
}

export function publicConfigFromEnv(e: PublicConfigEnv): PublicConfig {
  return {
    demoMode: e.DEMO_MODE,
    imprintUrl: safeLinkUrl(e.LEGAL_IMPRINT_URL),
    contactUrl: safeLinkUrl(e.LANDING_CONTACT_URL),
    contactLabel: e.LANDING_CONTACT_LABEL,
  };
}

export const DEFAULT_PUBLIC_CONFIG: PublicConfig = {
  demoMode: "off",
  imprintUrl: null,
  contactUrl: null,
  contactLabel: "Zugang anfragen",
};
