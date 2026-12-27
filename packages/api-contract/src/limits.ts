import { API_PREFIX } from "./paths.ts";

/** Startwerte für Kontingente, Fristen und Rate Limits (Spec 07 §7, Spec 09). Konfigurierbar, hier nur die Defaults. */
export const QUOTA_DEFAULTS = {
  profiles: 10,
  documents: 2000,
  storageBytes: 2 * 1024 ** 3,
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
  // MCP und OAuth (ADR-0026). Je IP großzügig: Assistenten hinter einem Router teilen sich die Adresse.
  mcpPerIp: { id: "mcp_ip", max: 1200, windowSeconds: 60, by: "ip" },
  mcpPerConnection: { id: "mcp", max: 240, windowSeconds: 60, by: "session" },
  oauthAuthorizePerIp: { id: "oauth_authorize", max: 300, windowSeconds: 900, by: "ip" },
  oauthRegisterPerIp: { id: "oauth_register", max: 100, windowSeconds: 900, by: "ip" },
  oauthTokenPerIp: { id: "oauth_token", max: 600, windowSeconds: 900, by: "ip" },
} as const satisfies Record<string, RateLimitRule>;

/**
 * Endpunkte, die frische Authentifizierung verlangen (`auth.reauth_required`, 403), als `METHOD path`.
 * POST consents nur beim Widerruf (`granted: false`).
 */
export const REAUTH_REQUIRED_ENDPOINTS = [
  `POST ${API_PREFIX}/account/consents`,
  `POST ${API_PREFIX}/account/data-export`,
  `POST ${API_PREFIX}/account/deletion`,
  `POST ${API_PREFIX}/admin/users/:id/deletion`,
  `POST ${API_PREFIX}/admin/users/:id/login-code`,
] as const;

/**
 * Upload-Grenzen für Arbeitsblätter (REQ-API-041, REQ-PAP-010/011). Quelle der Wahrheit für API, Worker
 * und Web (Vorabprüfung im Browser). Der Typ wird serverseitig über Magic Bytes bestimmt, nie über Endung
 * oder den vom Client gesendeten Content-Type.
 */
export const UPLOAD_LIMITS = {
  pdf: {
    maxBytes: 25 * 1024 * 1024,
    maxPages: 20,
    mime: ["application/pdf"],
  },
  image: {
    maxBytes: 15 * 1024 * 1024,
    /** Höchstens 40 Megapixel (Breite × Höhe nach EXIF-Drehung) */
    maxPixels: 40_000_000,
    /** Vom Server akzeptiert (HEIC wird abgelehnt, siehe heicBrands) */
    mime: ["image/jpeg", "image/png", "image/webp"],
    /** Browser wandelt HEIC/HEIF vor dem Upload in JPEG um; der Server lehnt diese ftyp-Marken mit 415 upload.heic_unsupported ab */
    heicBrands: ["heic", "heix", "mif1", "hevc"],
    /** MIME-Typen, die der Browser vor dem Konvertieren akzeptiert (accept-Attribut) */
    clientMime: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"],
  },
  /** Fotos je Upload (ergeben ein mehrseitiges Arbeitsblatt, max. so viele Seiten wie ein PDF) */
  maxImagesPerUpload: 20,
  /** Gesamtgröße des Multipart-Bodys (20 Fotos zu je 15 MB wären zu viel für den Privatbetrieb) */
  maxTotalBytes: 100 * 1024 * 1024,
  /** Multipart-Formularfeld; bei Fotos mehrfach, in Lesereihenfolge */
  formField: "file",
} as const;

/** Alle erlaubten MIME-Typen für den Arbeitsblatt-Upload. */
export const WORKSHEET_UPLOAD_MIME_TYPES = [
  ...UPLOAD_LIMITS.pdf.mime,
  ...UPLOAD_LIMITS.image.mime,
] as const;
export type WorksheetUploadMime = (typeof WORKSHEET_UPLOAD_MIME_TYPES)[number];
