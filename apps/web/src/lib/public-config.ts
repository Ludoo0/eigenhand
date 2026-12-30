import { PublicConfig, paths } from "@gng/api-contract";
import { useQuery } from "@tanstack/react-query";
import { readLandingConfig, safeUrl } from "@/features/landing/config";
import { tx } from "@/i18n";

export type { PublicConfig };

/** Öffentliche Laufzeit-Konfiguration (ADR-0025, `GET /api/v1/public/config`, ohne Anmeldung); Schema im Vertrag. */
export const PUBLIC_CONFIG_PATH = paths.publicConfig;
const DEFAULT_CONTACT_LABEL = tx.common.requestAccess;

/** Rückfall aus den `VITE_`-Variablen (Dev/E2E) bzw. „nicht gesetzt“. */
export function fallbackPublicConfig(
  env: Record<string, string | undefined> = import.meta.env,
): PublicConfig {
  const c = readLandingConfig(env);
  return {
    demoMode: c.showcase ? "showcase" : "off",
    imprintUrl: c.imprintUrl ?? null,
    contactUrl: c.contactUrl ?? null,
    contactLabel: c.contactLabel,
  };
}

/** Prüft die Antwort; URLs laufen erneut durch `safeUrl` (nur https:/mailto:). Ungültige Form → `null`. */
export function parsePublicConfig(json: unknown): PublicConfig | null {
  const r = PublicConfig.safeParse(json);
  if (!r.success) return null;
  return {
    demoMode: r.data.demoMode,
    imprintUrl: safeUrl(r.data.imprintUrl) ?? null,
    contactUrl: safeUrl(r.data.contactUrl) ?? null,
    contactLabel: r.data.contactLabel.trim() || DEFAULT_CONTACT_LABEL,
  };
}

/** Eigener `fetch` statt `api()`: ein Fehler hier darf keinen Toast auslösen. */
export async function fetchPublicConfig(signal?: AbortSignal): Promise<PublicConfig> {
  const res = await fetch(PUBLIC_CONFIG_PATH, {
    headers: { Accept: "application/json" },
    credentials: "same-origin",
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) throw new Error(`public config: HTTP ${res.status}`);
  const cfg = parsePublicConfig(await res.json());
  if (!cfg) throw new Error("public config: ungültige Antwort");
  return cfg;
}

/**
 * Öffentliche Konfiguration. `config` ist nie leer: bis zur Antwort und bei Fehlern gilt der Rückfall aus
 * den `VITE_`-Werten. `settled` ist erst wahr, wenn Antwort oder Fehler da ist.
 */
export function usePublicConfig(): { config: PublicConfig; settled: boolean } {
  const q = useQuery({
    queryKey: ["public-config"],
    queryFn: ({ signal }) => fetchPublicConfig(signal),
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return { config: q.data ?? fallbackPublicConfig(), settled: !q.isPending };
}
