import { isValidMasterKey } from "./crypto/index.ts";

type Source = Record<string, string | undefined>;

export interface ConfigReport {
  errors: string[];
  warnings: string[];
}

export interface ConfigCheckOptions {
  /** `api` prüft zusätzlich Origins, Cookies, Rate Limits und Passkey-Domain. */
  role: "api" | "worker";
  /** Braucht dieser Prozess SMTP? Der Sandbox-Worker (`WORKER_QUEUES=worksheet`) nicht. */
  needsSmtp?: boolean;
}

/**
 * Produktion = `NODE_ENV=production`. Bewusst keine eigene Variable: Das Compose-/Image-Setup setzt
 * `NODE_ENV` ohnehin, und Bun/Bibliotheken richten sich ebenfalls danach. Dev, Tests und E2E laufen
 * ohne diesen Wert und bleiben unberührt.
 */
export const isProduction = (s: Source): boolean => s.NODE_ENV === "production";

const flag = (v: string | undefined, def: boolean): boolean =>
  v === undefined || v === "" ? def : !["false", "0", "no", "off"].includes(v.toLowerCase());

const isHttps = (url: string): boolean => {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

const hostOf = (url: string): string | undefined => {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
};

/** Prüft die Konfiguration auf Dev-Werte und unsichere Einstellungen. Gibt in Nicht-Produktion nichts aus. */
export function checkProductionConfig(s: Source, opts: ConfigCheckOptions): ConfigReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isProduction(s)) return { errors, warnings };

  if (!isValidMasterKey(s.DATA_MASTER_KEY ?? ""))
    errors.push(
      "DATA_MASTER_KEY fehlt oder ist ungültig (32 Byte base64, `openssl rand -base64 32`).",
    );

  if (!s.S3_SECRET_KEY || s.S3_SECRET_KEY === "gng-dev-secret")
    errors.push("S3_SECRET_KEY fehlt oder ist der Dev-Standardwert.");

  const appOrigins = (s.APP_ORIGIN ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (appOrigins.length === 0 || appOrigins.some((o) => !isHttps(o)))
    errors.push("APP_ORIGIN muss gesetzt sein und nur https-Origins enthalten.");

  if (opts.needsSmtp ?? true) {
    if (!s.SMTP_HOST)
      errors.push("SMTP_HOST fehlt (ohne Mailversand keine Anmeldung/Erinnerungen).");
    if (flag(s.SMTP_IGNORE_TLS, false))
      errors.push("SMTP_IGNORE_TLS=true ist nur für Entwicklung (Mailpit) erlaubt.");
    if (!!s.SMTP_USER !== !!s.SMTP_PASSWORD)
      errors.push("SMTP_USER und SMTP_PASSWORD müssen zusammen gesetzt sein (oder beide leer).");
  }

  if (opts.role === "api") {
    const secret = s.BETTER_AUTH_SECRET ?? "";
    if (secret.length < 32 || secret.includes("change-me"))
      errors.push(
        "BETTER_AUTH_SECRET fehlt, ist kürzer als 32 Zeichen oder ein Dev-Wert (`change-me`).",
      );
    if (!isHttps(s.API_ORIGIN ?? "")) errors.push("API_ORIGIN muss gesetzt und https sein.");
    const rp = (s.PASSKEY_RP_ID ?? "").toLowerCase();
    if (!rp) errors.push("PASSKEY_RP_ID fehlt.");
    else {
      for (const o of appOrigins) {
        const h = hostOf(o)?.toLowerCase();
        if (h && h !== rp && !h.endsWith(`.${rp}`))
          errors.push(`PASSKEY_RP_ID (${rp}) passt nicht zum Host von APP_ORIGIN (${h}).`);
      }
    }
    if (flag(s.OPEN_SIGNUP, false))
      errors.push("OPEN_SIGNUP=true ist in Produktion nicht erlaubt.");
    if (!flag(s.RATE_LIMIT_ENABLED, true))
      errors.push("RATE_LIMIT_ENABLED=false ist in Produktion nicht erlaubt.");
    if (!s.METRICS_TOKEN) warnings.push("METRICS_TOKEN ist leer: /metrics ist deaktiviert.");
  }

  if (!(s.ADMIN_EMAILS ?? "").trim())
    warnings.push("ADMIN_EMAILS ist leer: niemand kann sich als Admin anmelden.");

  return { errors, warnings };
}

/** Bricht den Start mit einer klaren Meldung ab (Fehler), Warnungen gehen als JSON-Zeile ins Log. */
export function assertProductionConfig(s: Source, opts: ConfigCheckOptions): void {
  const { errors, warnings } = checkProductionConfig(s, opts);
  for (const w of warnings)
    console.warn(JSON.stringify({ level: "warn", msg: "config", detail: w }));
  if (errors.length > 0)
    throw new Error(
      `Ungültige Produktions-Konfiguration (NODE_ENV=production):\n${errors.map((e) => `  - ${e}`).join("\n")}`,
    );
}
