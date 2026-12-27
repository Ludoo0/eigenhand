/**
 * Drizzle-Schema (Spec 08 §2). IDs sind UUIDv7 und werden von der App erzeugt (ids.ts).
 * Hinweis: `citext` wird als `text` abgebildet; E-Mails werden vor dem Speichern kleingeschrieben.
 * Hinweis: `pages (document_id, position)` ist in der Spec DEFERRABLE; Drizzle kennt das nicht,
 * die Migration muss den Constraint ggf. von Hand anpassen.
 */

import type { DocumentLayout, McpScope } from "@gng/api-contract";
import type { ProfileMetrics } from "@gng/handwriting-engine";
import type { PageBackground, PaperSpec, Stroke } from "@gng/ink-core";
import { relations, sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () =>
  ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** Binärspalte (`bytea`) als `Uint8Array`; Chiffrate und umhüllte Schlüssel (ADR-0017). */
export const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength),
  fromDriver: (v) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength),
});

// ---------------------------------------------------------------------------
// better-auth (unverändert übernommen)
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  /** Anzeige-Theme (Spec 07 /me); Erweiterung der better-auth-Tabelle. */
  theme: text("theme").$type<"system" | "light" | "dark">().notNull().default("system"),
  /** Vom Instanz-Admin gesperrt: keine Anmeldung, Sitzungen enden (Spec 09 REQ-ACC-007). */
  disabledAt: ts("disabled_at"),
  /** Letzte Aktivität (neue Session, höchstens 1×/Tag bei Anfragen), Grundlage der Inaktivitäts-Löschung (ADR-0017 §3). */
  lastActiveAt: ts("last_active_at").notNull().defaultNow(),
  /** Zeitpunkt der Erinnerungsmail wegen Inaktivität; null = keine offen. */
  inactivityNoticeAt: ts("inactivity_notice_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Per Einmal-Code entstanden: nie frisch für App-Aktionen, nur Passkey-Registrierung (ADR-0021). */
    viaLoginCode: boolean("via_login_code").notNull().default(false),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

/** better-auth `account` (OAuth-/Credential-Konten); nicht mit `tenantAccount` verwechseln. */
export const authAccount = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const passkey = pgTable(
  "passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: ts("created_at"),
    aaguid: text("aaguid"),
  },
  (t) => [
    index("passkey_user_id_idx").on(t.userId),
    index("passkey_credential_id_idx").on(t.credentialID),
  ],
);

// ---------------------------------------------------------------------------
// 2.1 Mandanten und Mitglieder
// ---------------------------------------------------------------------------

/** Familienkonto (Mandant). */
export const tenantAccount = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id),
    locale: text("locale").notNull().default("de-DE"),
    quotaProfiles: integer("quota_profiles").notNull().default(10),
    quotaStorageBytes: bigint("quota_storage_bytes", { mode: "number" })
      .notNull()
      .default(2 * 1024 * 1024 * 1024),
    deletionRequestedAt: ts("deletion_requested_at"),
    /** Konto vom Instanz-Admin deaktiviert (Anmeldung gesperrt, Spec 09 REQ-ACC-007). */
    disabledAt: ts("disabled_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("accounts_owner_user_id_idx").on(t.ownerUserId)],
);

/**
 * Datenschlüssel (DEK) je Konto, mit dem Master-Key umhüllt (ADR-0017 §1). Beim Löschen eines Kontos
 * wird die Zeile zuerst gelöscht (Crypto-Shredding). Der Inhalt liegt zusätzlich getrennt im Backup-Schlüsselbund.
 */
export const accountKeys = pgTable("account_keys", {
  accountId: uuid("account_id")
    .primaryKey()
    .references(() => tenantAccount.id, { onDelete: "cascade" }),
  wrappedDek: bytea("wrapped_dek").notNull(),
  kekId: text("kek_id").notNull().default("k1"),
  createdAt: createdAt(),
});

/** Gelöschte (geshredderte) Konten, bewusst ohne FK; das Backup entfernt deren Schlüssel aus alten Backups. */
export const shreddedAccounts = pgTable("shredded_accounts", {
  accountId: uuid("account_id").primaryKey(),
  shreddedAt: ts("shredded_at").notNull().defaultNow(),
});

export const accountMembers = pgTable(
  "account_members",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").$type<"owner" | "member">().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.userId] }),
    // ADR-0022: ein Nutzer, ein Konto.
    uniqueIndex("account_members_user_id_uq").on(t.userId),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey(),
    /** null bei Konto-Einladungen (kind = account): das Konto entsteht erst bei der Annahme. */
    accountId: uuid("account_id").references(() => tenantAccount.id, { onDelete: "cascade" }),
    /** Seit ADR-0022 immer account (Instanz-Admin lädt einen neuen Nutzer ein); member ist Altlast. */
    kind: text("kind").$type<"member" | "account">().notNull().default("account"),
    invitedByUserId: text("invited_by_user_id"),
    email: text("email").notNull(), // citext in der Spec
    tokenHash: text("token_hash").notNull(),
    role: text("role").$type<"member">().notNull().default("member"),
    /** false = Einmal-Link ohne feste Adresse: `email` ist leer, bis sich die erste Person bindet. */
    emailLocked: boolean("email_locked").notNull().default(true),
    expiresAt: ts("expires_at").notNull(),
    acceptedAt: ts("accepted_at"),
    /** ADR-0024: Code-Bestätigung der Adresse bei Links ohne feste Adresse (nur HMAC, nie der Klartext). */
    emailCodeHash: text("email_code_hash"),
    /** Adresse (lower-case), für die der Code gilt. */
    emailCodeEmail: text("email_code_email"),
    emailCodeExpiresAt: ts("email_code_expires_at"),
    emailCodeAttempts: integer("email_code_attempts").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("invitations_account_id_idx").on(t.accountId),
    uniqueIndex("invitations_token_hash_uq").on(t.tokenHash),
  ],
);

/** Einmal-Code zum Anmelden (Admin erzeugt ihn, z. B. Gerät verloren): nur der HMAC liegt in der DB. */
export const loginCodes = pgTable(
  "login_codes",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    createdByUserId: text("created_by_user_id"),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("login_codes_code_hash_uq").on(t.codeHash),
    index("login_codes_user_id_idx").on(t.userId),
  ],
);

// ---------------------------------------------------------------------------
// Verbundene KI-Assistenten (MCP mit OAuth, ADR-0026)
// ---------------------------------------------------------------------------

export const mcpConnections = pgTable(
  "mcp_connections",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** SHA-256 der (signierten, nicht gespeicherten) Client-ID. */
    clientHash: text("client_hash").notNull(),
    clientName: text("client_name").notNull(),
    scope: text("scope").$type<McpScope>().notNull(),
    lastUsedAt: ts("last_used_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("mcp_connections_user_client_uq").on(t.userId, t.clientHash)],
);

export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    /** SHA-256 des Tokens; der Klartext wird nie gespeichert. */
    tokenHash: text("token_hash").primaryKey(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => mcpConnections.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"access" | "refresh">().notNull(),
    expiresAt: ts("expires_at").notNull(),
    /** Refresh-Token: Zeitpunkt der ersten Einlösung (Rotation). */
    usedAt: ts("used_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("mcp_tokens_connection_id_idx").on(t.connectionId),
    index("mcp_tokens_expires_at_idx").on(t.expiresAt),
  ],
);

// ---------------------------------------------------------------------------
// 2.2 Profile, Proben, Glyphen
// ---------------------------------------------------------------------------

export type RenderParams = {
  neatness: number;
  sizeScale: number;
  slantDeg: number;
  spacingScale: number;
  fatigue: number;
};

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    gradeLevel: smallint("grade_level"),
    handedness: text("handedness").$type<"left" | "right">(),
    defaultPaper: jsonb("default_paper").$type<PaperSpec>().notNull(),
    renderParams: jsonb("render_params").$type<RenderParams>().notNull(),
    // FK auf glyph_libraries ist zirkulär; wird in der Migration als ON DELETE SET NULL ergänzt.
    activeLibraryId: uuid("active_library_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("profiles_account_id_idx").on(t.accountId)],
);

export const consents = pgTable(
  "consents",
  {
    id: uuid("id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id").references(() => profiles.id, { onDelete: "cascade" }),
    kind: text("kind")
      .$type<"terms" | "privacy" | "handwriting_storage" | "research_use">()
      .notNull(),
    version: text("version").notNull(),
    granted: boolean("granted").notNull(),
    grantedByUserId: text("granted_by_user_id")
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
  },
  (t) => [index("consents_account_kind_created_idx").on(t.accountId, t.kind, t.createdAt.desc())],
);

export type DeviceInfo = {
  userAgent?: string;
  sampleRateHz?: number;
  pressureAvailable?: boolean;
  [key: string]: unknown;
};

export const sampleSessions = pgTable(
  "sample_sessions",
  {
    id: uuid("id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    templateKey: text("template_key").notNull(),
    templateVersion: integer("template_version").notNull(),
    status: text("status").$type<"open" | "completed" | "abandoned">().notNull().default("open"),
    deviceInfo: jsonb("device_info").$type<DeviceInfo>().notNull().default({}),
    createdAt: createdAt(),
    completedAt: ts("completed_at"),
  },
  (t) => [
    index("sample_sessions_account_id_idx").on(t.accountId),
    index("sample_sessions_profile_id_idx").on(t.profileId),
  ],
);

/** Feldgeometrie in mm (Grundlinie, x-Höhe, Box). */
export type CellGuide = Record<string, unknown>;
/** Ergebnis der Qualitätsprüfung (Spec 02). */
export type CellQuality = Record<string, unknown>;

export const sampleCells = pgTable(
  "sample_cells",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sampleSessions.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    cellKey: text("cell_key").notNull(),
    label: text("label").notNull(),
    guide: jsonb("guide").$type<CellGuide>().notNull(),
    /** Altbestand im Klartext; neue Zeilen schreiben nur `strokesEnc` (ADR-0017), `strokes` bleibt null. */
    strokes: jsonb("strokes").$type<Stroke[]>(),
    /** Verschlüsselte Striche (JSON), AAD `sample_cells:<id>`. */
    strokesEnc: bytea("strokes_enc"),
    quality: jsonb("quality").$type<CellQuality>(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("sample_cells_session_cell_uq").on(t.sessionId, t.cellKey),
    index("sample_cells_account_id_idx").on(t.accountId),
  ],
);

export type GlyphMetricsRow = {
  xHeightMm: number;
  ascenderRatio: number;
  descenderRatio: number;
  meanSlantDeg: number;
  meanStrokeWidthMm: number;
  /** Aus den Kontrollsätzen (Set `saetze`) gemessen; fehlt bei Bestandsbibliotheken (nur Typ, jsonb) */
  profile?: ProfileMetrics;
};

export const glyphLibraries = pgTable(
  "glyph_libraries",
  {
    id: uuid("id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    engineVersion: text("engine_version").notNull(),
    sourceSessionIds: uuid("source_session_ids").array().notNull().default(sql`'{}'::uuid[]`),
    metrics: jsonb("metrics").$type<GlyphMetricsRow>().notNull(),
    contentHash: text("content_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("glyph_libraries_profile_version_uq").on(t.profileId, t.version),
    index("glyph_libraries_account_id_idx").on(t.accountId),
  ],
);

export const glyphs = pgTable(
  "glyphs",
  {
    id: uuid("id").primaryKey(),
    libraryId: uuid("library_id")
      .notNull()
      .references(() => glyphLibraries.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    kind: text("kind").$type<"char" | "ligature" | "math_symbol">().notNull(),
  },
  (t) => [
    unique("glyphs_library_key_uq").on(t.libraryId, t.key),
    index("glyphs_account_id_idx").on(t.accountId),
  ],
);

export type Anchor = { x: number; y: number };
export type BBox = { x: number; y: number; w: number; h: number };

export const glyphVariants = pgTable(
  "glyph_variants",
  {
    id: uuid("id").primaryKey(),
    glyphId: uuid("glyph_id")
      .notNull()
      .references(() => glyphs.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    sourceCellId: uuid("source_cell_id").references(() => sampleCells.id, { onDelete: "set null" }),
    /** Altbestand im Klartext (siehe `sampleCells.strokes`). */
    strokes: jsonb("strokes").$type<Stroke[]>(),
    /** Verschlüsselte Striche (JSON), AAD `glyph_variants:<id>`. */
    strokesEnc: bytea("strokes_enc"),
    advance: doublePrecision("advance").notNull(),
    entry: jsonb("entry").$type<Anchor>(),
    exit: jsonb("exit").$type<Anchor>(),
    bbox: jsonb("bbox").$type<BBox>().notNull(),
    enabled: boolean("enabled").notNull().default(true),
  },
  (t) => [
    index("glyph_variants_glyph_enabled_idx").on(t.glyphId).where(sql`${t.enabled}`),
    index("glyph_variants_account_id_idx").on(t.accountId),
  ],
);

// ---------------------------------------------------------------------------
// 2.3 Dokumente, Seiten, Arbeitsblätter
// ---------------------------------------------------------------------------

export type PenSpecRow = { color: string; width: "fine" | "medium" | "bold" };

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    source: text("source").notNull().default(""),
    fieldTexts: jsonb("field_texts").$type<Record<string, string>>().notNull().default({}),
    /** Optionen je Arbeitsblatt-Feld (Schlüssel = Feld-ID), z. B. kleinere x-Höhe (REQ-PAP-034) */
    fieldOptions: jsonb("field_options")
      .$type<Record<string, { xHeightMm?: number }>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** Schrift & Layout pro Dokument (überschreibt Profilwerte); `{}` = alles aus dem Profil */
    layout: jsonb("layout").$type<DocumentLayout>().notNull().default(sql`'{}'::jsonb`),
    seed: integer("seed").notNull(),
    pen: jsonb("pen").$type<PenSpecRow>().notNull(),
    libraryId: uuid("library_id").references(() => glyphLibraries.id, { onDelete: "set null" }),
    revision: integer("revision").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("documents_account_profile_updated_idx").on(t.accountId, t.profileId, t.updatedAt.desc()),
  ],
);

export type PageFormat = {
  size: "A4" | "A5";
  orientation: "portrait" | "landscape";
  widthMm: number;
  heightMm: number;
};

export const pages = pgTable(
  "pages",
  {
    id: uuid("id").primaryKey(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    format: jsonb("format").$type<PageFormat>().notNull(),
    background: jsonb("background").$type<PageBackground>().notNull(),
  },
  (t) => [
    // Spec: deferrable (siehe Kopfkommentar)
    unique("pages_document_position_uq").on(t.documentId, t.position),
    index("pages_account_id_idx").on(t.accountId),
    // „Welche Dokumente verwenden dieses Arbeitsblatt?“ (Löschsperre, usedByDocuments)
    index("pages_worksheet_idx").on(sql`(${t.background}->>'worksheetId')`),
  ],
);

export type PageMeta = {
  widthMm: number;
  heightMm: number;
  /** Schlüssel des 1024-px-Seitenbilds (WebP, verschlüsselt); weitere Breiten siehe `services/worksheets.ts` */
  rasterKey: string;
  hasVectorLines: boolean;
  /** Einrastkandidaten (REQ-PAP-033), mm */
  snap?: { lines: { y: number; x1: number; x2: number }[]; boxes: Rect[] };
  /** Foto-Arbeitsblatt: verschlüsseltes entzerrtes/rotiertes Original dieser Seite (für `rectify`) */
  photoKey?: string;
  /** Foto-Seite (true): Frontend zeigt den Entzerr-Editor */
  isPhoto?: boolean;
  /** Eckenvorschlag (normiert 0–1: oben links, oben rechts, unten rechts, unten links) und Konfidenz */
  suggestedCorners?: { corners: { x: number; y: number }[]; confidence: number };
  /** Seite wurde entzerrt (Ecken des letzten Laufs) */
  rectified?: boolean;
};

export const worksheets = pgTable(
  "worksheets",
  {
    id: uuid("id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    originalName: text("original_name").notNull(),
    mime: text("mime").notNull(),
    storageKey: text("storage_key").notNull(),
    normalizedPdfKey: text("normalized_pdf_key"),
    sha256: text("sha256").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    pageCount: integer("page_count").notNull(),
    pagesMeta: jsonb("pages_meta").$type<PageMeta[]>().notNull().default([]),
    analysisStatus: text("analysis_status")
      .$type<"pending" | "running" | "done" | "failed">()
      .notNull()
      .default("pending"),
    /** Meldung der letzten fehlgeschlagenen Analyse (analysis_status = failed), sonst null */
    analysisError: text("analysis_error"),
    createdAt: createdAt(),
  },
  (t) => [index("worksheets_account_id_idx").on(t.accountId)],
);

export type Rect = { x: number; y: number; w: number; h: number };

export const worksheetFields = pgTable(
  "worksheet_fields",
  {
    id: uuid("id").primaryKey(),
    worksheetId: uuid("worksheet_id")
      .notNull()
      .references(() => worksheets.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    pageIndex: integer("page_index").notNull(),
    kind: text("kind").$type<"line" | "box" | "gap" | "grid_area" | "free">().notNull(),
    rect: jsonb("rect").$type<Rect>().notNull(),
    linePitchMm: doublePrecision("line_pitch_mm"),
    source: text("source").$type<"detected" | "manual">().notNull(),
    status: text("status").$type<"suggested" | "confirmed" | "rejected">().notNull(),
    confidence: real("confidence"),
    orderIndex: integer("order_index").notNull(),
  },
  (t) => [
    index("worksheet_fields_order_idx").on(t.worksheetId, t.pageIndex, t.orderIndex),
    index("worksheet_fields_account_id_idx").on(t.accountId),
  ],
);

// ---------------------------------------------------------------------------
// 2.4 Exporte, Jobs, Audit
// ---------------------------------------------------------------------------

export type ExportWarningRow = {
  code: string;
  message: string;
  pageIndex: number | null;
  fieldId?: string | null;
};

export type ExportSnapshot = {
  title: string;
  source: string;
  pen: PenSpecRow;
  renderParams: RenderParams;
  /** Layout des Dokuments zum Zeitpunkt des Exports (fehlt bei Alt-Snapshots = leer) */
  layout?: DocumentLayout;
  pages: { format: PageFormat; background: PageBackground }[];
  /** Arbeitsblatt-Modus: Text und Optionen je Feld sowie die Felder (nicht abgelehnt) zum Zeitpunkt des Exports */
  fieldTexts?: Record<string, string>;
  fieldOptions?: Record<string, { xHeightMm?: number }>;
  fields?: {
    id: string;
    pageIndex: number;
    kind: "line" | "box" | "gap" | "grid_area" | "free";
    rect: Rect;
    linePitchMm: number | null;
    order: number;
  }[];
  /** Arbeitsblatt-Seiten (Zahl der Quellseiten, Rest = Zusatzseiten) – nur zur Diagnose */
  worksheetPageCount?: number;
};

export const exports = pgTable(
  "exports",
  {
    id: uuid("id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    requestedFormat: text("requested_format").$type<"goodnotes" | "pdf">().notNull(),
    format: text("format"),
    fallbackReason: text("fallback_reason"),
    writerProfile: text("writer_profile"),
    libraryId: uuid("library_id")
      .notNull()
      .references(() => glyphLibraries.id),
    seed: integer("seed").notNull(),
    storageKey: text("storage_key"),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    status: text("status")
      .$type<"queued" | "running" | "ready" | "failed" | "expired">()
      .notNull()
      .default("queued"),
    jobId: uuid("job_id"),
    /** Nicht fatale Hinweise der Engine (Spec 06), als ExportWarning[]. */
    warnings: jsonb("warnings").$type<ExportWarningRow[]>().notNull().default([]),
    overflow: boolean("overflow").notNull().default(false),
    /** Überlauf je Arbeitsblatt-Feld (REQ-PAP-034) */
    fieldOverflows: jsonb("field_overflows")
      .$type<{ fieldId: string; pageIndex: number; overflowChars: number; canShrink: boolean }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Dokument-Revision zum Zeitpunkt der Anforderung. */
    documentRevision: integer("document_revision"),
    /** Fester Stand des Dokuments (Quelltext, Stift, Seiten, Render-Parameter); der Worker rendert diesen Stand. */
    snapshot: jsonb("snapshot").$type<ExportSnapshot>(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("exports_account_created_idx").on(t.accountId, t.createdAt.desc()),
    index("exports_expires_ready_idx").on(t.expiresAt).where(sql`${t.status} = 'ready'`),
    index("exports_document_id_idx").on(t.documentId),
  ],
);

/** Datenexport nach Art. 15/20 (Spec 09 REQ-ACC-040): ZIP in MinIO, 24 h Download, 7 Tage Aufbewahrung. */
export const dataExports = pgTable(
  "data_exports",
  {
    id: uuid("id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    requestedByUserId: text("requested_by_user_id").notNull(),
    status: text("status")
      .$type<"queued" | "running" | "ready" | "failed" | "expired">()
      .notNull()
      .default("queued"),
    jobId: uuid("job_id"),
    storageKey: text("storage_key"),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    downloadExpiresAt: ts("download_expires_at"),
    deleteAt: ts("delete_at"),
    createdAt: createdAt(),
  },
  (t) => [index("data_exports_account_created_idx").on(t.accountId, t.createdAt.desc())],
);

/** Zuordnung pg-boss-Job -> Konto, damit Mandanten nur eigene Jobs sehen. */
export const jobRefs = pgTable(
  "job_refs",
  {
    jobId: uuid("job_id").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => tenantAccount.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    subjectType: text("subject_type").notNull(),
    subjectId: uuid("subject_id").notNull(),
  },
  (t) => [index("job_refs_account_id_idx").on(t.accountId)],
);

/** Audit-Log: bewusst ohne FK (überlebt Kontolöschung); meta enthält keine Strich-/Inhaltsdaten. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    accountId: uuid("account_id"),
    actorUserId: text("actor_user_id"),
    action: text("action").notNull(),
    subjectType: text("subject_type"),
    subjectId: uuid("subject_id"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    ipHash: text("ip_hash"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_account_created_idx").on(t.accountId, t.createdAt.desc())],
);

// ---------------------------------------------------------------------------
// Relationen
// ---------------------------------------------------------------------------

export const dataExportsRelations = relations(dataExports, ({ one }) => ({
  account: one(tenantAccount, { fields: [dataExports.accountId], references: [tenantAccount.id] }),
}));

export const userRelations = relations(user, ({ many }) => ({
  memberships: many(accountMembers),
}));

export const tenantAccountRelations = relations(tenantAccount, ({ one, many }) => ({
  owner: one(user, { fields: [tenantAccount.ownerUserId], references: [user.id] }),
  members: many(accountMembers),
  invitations: many(invitations),
  consents: many(consents),
  profiles: many(profiles),
  documents: many(documents),
  worksheets: many(worksheets),
  exports: many(exports),
  jobRefs: many(jobRefs),
}));

export const accountMembersRelations = relations(accountMembers, ({ one }) => ({
  account: one(tenantAccount, {
    fields: [accountMembers.accountId],
    references: [tenantAccount.id],
  }),
  user: one(user, { fields: [accountMembers.userId], references: [user.id] }),
}));

export const invitationsRelations = relations(invitations, ({ one }) => ({
  account: one(tenantAccount, { fields: [invitations.accountId], references: [tenantAccount.id] }),
}));

export const consentsRelations = relations(consents, ({ one }) => ({
  account: one(tenantAccount, { fields: [consents.accountId], references: [tenantAccount.id] }),
  profile: one(profiles, { fields: [consents.profileId], references: [profiles.id] }),
  grantedBy: one(user, { fields: [consents.grantedByUserId], references: [user.id] }),
}));

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  account: one(tenantAccount, { fields: [profiles.accountId], references: [tenantAccount.id] }),
  activeLibrary: one(glyphLibraries, {
    fields: [profiles.activeLibraryId],
    references: [glyphLibraries.id],
    relationName: "activeLibrary",
  }),
  sampleSessions: many(sampleSessions),
  libraries: many(glyphLibraries, { relationName: "profileLibraries" }),
  documents: many(documents),
}));

export const sampleSessionsRelations = relations(sampleSessions, ({ one, many }) => ({
  profile: one(profiles, { fields: [sampleSessions.profileId], references: [profiles.id] }),
  cells: many(sampleCells),
}));

export const sampleCellsRelations = relations(sampleCells, ({ one }) => ({
  session: one(sampleSessions, {
    fields: [sampleCells.sessionId],
    references: [sampleSessions.id],
  }),
}));

export const glyphLibrariesRelations = relations(glyphLibraries, ({ one, many }) => ({
  profile: one(profiles, {
    fields: [glyphLibraries.profileId],
    references: [profiles.id],
    relationName: "profileLibraries",
  }),
  glyphs: many(glyphs),
}));

export const glyphsRelations = relations(glyphs, ({ one, many }) => ({
  library: one(glyphLibraries, { fields: [glyphs.libraryId], references: [glyphLibraries.id] }),
  variants: many(glyphVariants),
}));

export const glyphVariantsRelations = relations(glyphVariants, ({ one }) => ({
  glyph: one(glyphs, { fields: [glyphVariants.glyphId], references: [glyphs.id] }),
  sourceCell: one(sampleCells, {
    fields: [glyphVariants.sourceCellId],
    references: [sampleCells.id],
  }),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  profile: one(profiles, { fields: [documents.profileId], references: [profiles.id] }),
  library: one(glyphLibraries, { fields: [documents.libraryId], references: [glyphLibraries.id] }),
  pages: many(pages),
  exports: many(exports),
}));

export const pagesRelations = relations(pages, ({ one }) => ({
  document: one(documents, { fields: [pages.documentId], references: [documents.id] }),
}));

export const worksheetsRelations = relations(worksheets, ({ one, many }) => ({
  account: one(tenantAccount, { fields: [worksheets.accountId], references: [tenantAccount.id] }),
  fields: many(worksheetFields),
}));

export const worksheetFieldsRelations = relations(worksheetFields, ({ one }) => ({
  worksheet: one(worksheets, {
    fields: [worksheetFields.worksheetId],
    references: [worksheets.id],
  }),
}));

export const exportsRelations = relations(exports, ({ one }) => ({
  document: one(documents, { fields: [exports.documentId], references: [documents.id] }),
  library: one(glyphLibraries, { fields: [exports.libraryId], references: [glyphLibraries.id] }),
}));

export const jobRefsRelations = relations(jobRefs, ({ one }) => ({
  account: one(tenantAccount, { fields: [jobRefs.accountId], references: [tenantAccount.id] }),
}));
