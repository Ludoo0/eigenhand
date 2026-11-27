import { API_PREFIX } from "./paths.ts";

/** Startwerte für Kontingente, Fristen und Rate Limits (Spec 07 §7, Spec 09). Konfigurierbar, hier nur die Defaults. */
export const QUOTA_DEFAULTS = {
  profiles: 10,
  documents: 2000,
  storageBytes: 2 * 1024 ** 3,
  /** Mitglieder je Konto inklusive Owner (REQ-ACC-004). */
  members: 4,
} as const;

export const ACCOUNT_LIMITS = {
  /** Gültigkeit einer Einladung in Tagen (REQ-ACC-004). */
  invitationTtlDays: 7,
  /** Karenzzeit der Kontolöschung in Tagen (REQ-ACC-041). */
  deletionGraceDays: 7,
  /** Maximales Alter einer Anmeldung für kritische Aktionen in Minuten (REQ-ACC-013). */
  freshAuthMinutes: 10,
  /** Download-Link des Datenexports in Stunden bzw. Aufbewahrung in Tagen (REQ-ACC-040). */
  dataExportDownloadHours: 24,
  dataExportRetentionDays: 7,
  /** Gültigkeit eines Einmal-Codes zum Anmelden in Minuten (Admin, Gerät verloren). */
  loginCodeMinutes: 15,
} as const;

/** Rate-Limit-Regel: `max` Anfragen je `windowSeconds` für den Schlüssel `by` (REQ-API-040). */
export interface RateLimitRule {
  readonly id: string;
  readonly max: number;
  readonly windowSeconds: number;
  readonly by: "email" | "ip" | "account" | "session";
}

export const RATE_LIMITS = {
  magicLinkPerEmail: { id: "magic_link_email", max: 5, windowSeconds: 3600, by: "email" },
  loginCodePerIp: { id: "login_code_ip", max: 10, windowSeconds: 600, by: "ip" },
  loginCodeGlobal: { id: "login_code_all", max: 200, windowSeconds: 3600, by: "ip" },
  invitationLookupPerIp: { id: "invitation_lookup", max: 60, windowSeconds: 600, by: "ip" },
  magicLinkPerIp: { id: "magic_link_ip", max: 20, windowSeconds: 3600, by: "ip" },
  exportsPerAccount: { id: "exports", max: 60, windowSeconds: 3600, by: "account" },
  uploadsPerAccount: { id: "uploads", max: 30, windowSeconds: 3600, by: "account" },
  apiPerSession: { id: "api", max: 600, windowSeconds: 60, by: "session" },
} as const satisfies Record<string, RateLimitRule>;

/**
 * Endpunkte, die frische Authentifizierung verlangen (`auth.reauth_required`, 403), als `METHOD path`.
 * POST consents nur beim Widerruf (`granted: false`).
 */
export const REAUTH_REQUIRED_ENDPOINTS = [
  `DELETE ${API_PREFIX}/account/members/:userId`,
  `PATCH ${API_PREFIX}/account/members/:userId`,
  `POST ${API_PREFIX}/account/consents`,
  `POST ${API_PREFIX}/account/data-export`,
  `POST ${API_PREFIX}/account/deletion`,
  `POST ${API_PREFIX}/admin/accounts/:id/deletion`,
  `POST ${API_PREFIX}/admin/users/:id/login-code`,
] as const;
