import { z } from "zod";
import { IsoDateTime, Uuid } from "./common.ts";
import { Job } from "./exports.ts";

export const Role = z.enum(["owner", "member"]);
export type Role = z.infer<typeof Role>;

export const ConsentKind = z.enum(["terms", "privacy", "handwriting_storage", "research_use"]);
export type ConsentKind = z.infer<typeof ConsentKind>;

export const Theme = z.enum(["system", "light", "dark"]);
export type Theme = z.infer<typeof Theme>;

export const MagicLinkBody = z.object({
  email: z.email().max(254),
  /** Zielpfad/-URL nach dem Einlösen (muss zum APP_ORIGIN passen, wird serverseitig geprüft) */
  callbackURL: z.string().max(500).optional(),
  /** Einladungs-Token aus dem Link (`/invitations/<token>`): erlaubt die Anmeldung auch ohne bestehendes Konto. */
  metadata: z.object({ invite: z.string().min(16).max(256).optional() }).optional(),
});
export type MagicLinkBody = z.infer<typeof MagicLinkBody>;

export const ConsentStatus = z.object({
  kind: ConsentKind,
  version: z.string(),
  granted: z.boolean(),
  profileId: Uuid.nullable(),
  createdAt: IsoDateTime,
});
export type ConsentStatus = z.infer<typeof ConsentStatus>;

export const Me = z.object({
  userId: z.string(),
  email: z.email(),
  displayName: z.string(),
  locale: z.string(),
  theme: Theme,
  accountId: Uuid,
  role: Role,
  consents: z.array(ConsentStatus),
  /** E-Mail steht in ADMIN_EMAILS (Instanz-Admin, Spec 09 REQ-ACC-007). */
  isAdmin: z.boolean().default(false),
  /** Ende des Zeitfensters für frische Authentifizierung (ISO), null = abgelaufen. REQ-ACC-013. */
  freshUntil: IsoDateTime.nullable().default(null),
});
export type Me = z.infer<typeof Me>;

export const PatchMeBody = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  locale: z.string().min(2).max(10).optional(),
  theme: Theme.optional(),
});
export type PatchMeBody = z.infer<typeof PatchMeBody>;

export const Member = z.object({
  userId: z.string(),
  email: z.email(),
  displayName: z.string(),
  role: Role,
  createdAt: IsoDateTime,
});
export type Member = z.infer<typeof Member>;

export const Invitation = z.object({
  id: Uuid,
  /** null bei einem Link ohne feste Adresse (bindet sich beim Einlösen an die erste Person). */
  email: z.email().nullable(),
  role: z.literal("member"),
  /** member: Mitglied im Konto (Owner oder Admin lädt ein); account: neues Konto (Instanz-Admin lädt ein). */
  kind: z.enum(["member", "account"]).default("member"),
  expiresAt: IsoDateTime,
  acceptedAt: IsoDateTime.nullable(),
  /** Kopierbarer Einmal-Link, nur in der Antwort auf das Erzeugen (danach gibt es nur den Hash). */
  link: z.string().optional(),
});
export type Invitation = z.infer<typeof Invitation>;

/** Ohne E-Mail entsteht ein Einmal-Link, der sich an die erste Person bindet. */
export const CreateInvitationBody = z.object({ email: z.email().max(254).optional() });
export type CreateInvitationBody = z.infer<typeof CreateInvitationBody>;

const Usage = z.object({ used: z.number().int().nonnegative(), limit: z.number().int() });

export const Quota = z.object({
  profiles: Usage,
  documents: Usage,
  storageBytes: Usage,
  /** Mitglieder inkl. Owner (Limit 4, REQ-ACC-004); optional bis die API es liefert. */
  members: Usage.optional(),
});
export type Quota = z.infer<typeof Quota>;

export const Account = z.object({
  id: Uuid,
  name: z.string(),
  ownerUserId: z.string(),
  locale: z.string(),
  members: z.array(Member),
  invitations: z.array(Invitation),
  quota: Quota,
  deletionRequestedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type Account = z.infer<typeof Account>;

export const Consent = z.object({
  id: Uuid,
  kind: ConsentKind,
  version: z.string(),
  granted: z.boolean(),
  profileId: Uuid.nullable(),
  grantedByUserId: z.string(),
  createdAt: IsoDateTime,
});
export type Consent = z.infer<typeof Consent>;

export const ConsentBody = z.object({
  kind: ConsentKind,
  version: z.string().min(1).max(32),
  granted: z.boolean(),
  profileId: Uuid.optional(),
});
export type ConsentBody = z.infer<typeof ConsentBody>;

export const ConsentList = z.object({ items: z.array(Consent) });
export type ConsentList = z.infer<typeof ConsentList>;

/** Löschantrag mit Bestätigung (Spec 09). */
export const DeletionBody = z.object({ confirmName: z.string().min(1).max(120) });
export type DeletionBody = z.infer<typeof DeletionBody>;

export const Deletion = z.object({
  requestedAt: IsoDateTime,
  /** Ende der Karenzzeit, danach wird hart gelöscht. */
  effectiveAt: IsoDateTime,
});
export type Deletion = z.infer<typeof Deletion>;

export const AcceptInvitationResponse = z.object({ accountId: Uuid, role: Role.optional() });
export type AcceptInvitationResponse = z.infer<typeof AcceptInvitationResponse>;

// ---------------------------------------------------------------------------
// Wave 0 (Phase 4): Mitglieder, Einladungen, Sessions, Einwilligungs-Versionen,
// Datenexport, Löschstatus. Passkey-Endpunkte laufen über better-auth (Wildcard in `endpoints`).
// ---------------------------------------------------------------------------

export const MemberList = z.object({ items: z.array(Member) });
export type MemberList = z.infer<typeof MemberList>;

export const InvitationList = z.object({ items: z.array(Invitation) });
export type InvitationList = z.infer<typeof InvitationList>;

/**
 * Rolle ändern. `owner` überträgt die Inhaberschaft: Der bisherige Owner wird Mitglied
 * (es gibt genau einen Owner je Konto). Verlangt frische Authentifizierung.
 */
export const PatchMemberBody = z.object({ role: Role });
export type PatchMemberBody = z.infer<typeof PatchMemberBody>;

export const UserIdParam = z.object({ userId: z.string().min(1) });
export type UserIdParam = z.infer<typeof UserIdParam>;

export const InvitationTokenParam = z.object({ token: z.string().min(16).max(256) });
export type InvitationTokenParam = z.infer<typeof InvitationTokenParam>;

/** Aktive Anmeldung (better-auth-Session), ohne Token. */
export const SessionInfo = z.object({
  id: z.string().min(1),
  createdAt: IsoDateTime,
  expiresAt: IsoDateTime,
  /** Kurzform des User-Agents, z. B. "Safari 18 · iPadOS" (serverseitig gekürzt). */
  device: z.string().max(120).nullable(),
  /** Gekürzte IP (letztes Oktett bzw. /64 maskiert), nie die volle Adresse. */
  ipHint: z.string().max(64).nullable(),
  /** true für die Session, mit der die Anfrage gestellt wurde. */
  current: z.boolean(),
});
export type SessionInfo = z.infer<typeof SessionInfo>;

export const SessionList = z.object({ items: z.array(SessionInfo) });
export type SessionList = z.infer<typeof SessionList>;

export const SessionIdParam = z.object({ id: z.string().min(1) });
export type SessionIdParam = z.infer<typeof SessionIdParam>;

/** Aktuell gültige Version eines Rechtstexts bzw. einer Einwilligung (REQ-ACC-030). */
export const ConsentVersion = z.object({
  kind: ConsentKind,
  version: z.string().min(1).max(32),
  /** Ohne Bestätigung ist die App nicht nutzbar (terms, privacy). */
  required: z.boolean(),
  /** Pro Profil (handwriting_storage, research_use) statt pro Konto. */
  perProfile: z.boolean(),
  /** Für den Nutzer des Aufrufs: aktuell gültige Version bereits erteilt? */
  granted: z.boolean(),
});
export type ConsentVersion = z.infer<typeof ConsentVersion>;

export const CurrentConsents = z.object({ items: z.array(ConsentVersion) });
export type CurrentConsents = z.infer<typeof CurrentConsents>;

export const DataExportStatus = z.enum(["queued", "running", "ready", "failed", "expired"]);
export type DataExportStatus = z.infer<typeof DataExportStatus>;

/** Datenexport nach Art. 15/20 (ZIP mit account.json, Proben als JSON + InkML, Dokumenten). */
export const DataExport = z.object({
  id: Uuid,
  status: DataExportStatus,
  jobId: Uuid.nullable(),
  sizeBytes: z.number().int().nonnegative().nullable(),
  /** Download-Link gültig bis (24 h nach Fertigstellung). */
  downloadExpiresAt: IsoDateTime.nullable(),
  /** Datei wird gelöscht nach (7 Tage). */
  deleteAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type DataExport = z.infer<typeof DataExport>;

/** 202-Antwort von POST /account/data-export. */
export const DataExportAccepted = z.object({ dataExport: DataExport, job: Job });
export type DataExportAccepted = z.infer<typeof DataExportAccepted>;

/** Status der Kontolöschung; `deletion` ist null, wenn kein Antrag läuft. */
export const DeletionStatus = z.object({ deletion: Deletion.nullable() });
export type DeletionStatus = z.infer<typeof DeletionStatus>;

// Instanz-Admin (REQ-ACC-007, ADR-0009): nur E-Mails aus ADMIN_EMAILS.
export const AdminAccount = z.object({
  id: Uuid,
  name: z.string(),
  ownerEmail: z.email(),
  memberCount: z.number().int().nonnegative(),
  profileCount: z.number().int().nonnegative().default(0),
  documentCount: z.number().int().nonnegative().default(0),
  storageBytes: z.number().int().nonnegative().default(0),
  disabledAt: IsoDateTime.nullable(),
  deletionRequestedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type AdminAccount = z.infer<typeof AdminAccount>;

export const AdminAccountList = z.object({ items: z.array(AdminAccount) });
export type AdminAccountList = z.infer<typeof AdminAccountList>;

export const AdminUser = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string(),
  accounts: z.array(z.object({ accountId: Uuid, accountName: z.string(), role: Role })),
  passkeyCount: z.number().int().nonnegative(),
  activeSessions: z.number().int().nonnegative(),
  lastLoginAt: IsoDateTime.nullable(),
  disabledAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
});
export type AdminUser = z.infer<typeof AdminUser>;

export const AdminUserList = z.object({ items: z.array(AdminUser) });
export type AdminUserList = z.infer<typeof AdminUserList>;

/**
 * Einladung vom Admin. Ohne `accountId`: neues eigenes Konto (Owner), sonst Mitglied in diesem Konto.
 * Ohne `email`: Einmal-Link, der sich an die erste Person bindet. Mit `email`: nur für diese Adresse,
 * per Mail verschickt, außer `sendMail` ist false.
 */
export const CreateAdminInvitationBody = z.object({
  email: z.email().max(254).optional(),
  accountId: Uuid.optional(),
  sendMail: z.boolean().optional(),
});
export type CreateAdminInvitationBody = z.infer<typeof CreateAdminInvitationBody>;
/** Rückwärtskompatibler Name. */
export const CreateAccountInvitationBody = CreateAdminInvitationBody;

export const AdminInvitation = z.object({
  id: Uuid,
  kind: z.enum(["member", "account"]),
  email: z.string().nullable(),
  accountId: Uuid.nullable(),
  accountName: z.string().nullable(),
  /** E-Mail der einladenden Person (Admin oder Owner). */
  invitedByEmail: z.string().nullable(),
  expiresAt: IsoDateTime,
  acceptedAt: IsoDateTime.nullable(),
  /** Nur direkt nach dem Erzeugen. */
  link: z.string().optional(),
});
export type AdminInvitation = z.infer<typeof AdminInvitation>;

export const AdminInvitationList = z.object({ items: z.array(AdminInvitation) });
export type AdminInvitationList = z.infer<typeof AdminInvitationList>;

/** Abmelden erzwingen; `resetPasskeys` entfernt zusätzlich alle Passkeys (frische Anmeldung nötig). */
export const AdminSignOutBody = z.object({ resetPasskeys: z.boolean().optional() });
export type AdminSignOutBody = z.infer<typeof AdminSignOutBody>;

/** Einmal-Code zum Anmelden: wird nur einmal angezeigt (nur der Hash liegt in der DB). */
export const LoginCodeIssued = z.object({
  /** Gut lesbar gruppiert, z. B. `ABCD-EFGH`. */
  code: z.string(),
  link: z.string(),
  expiresAt: IsoDateTime,
});
export type LoginCodeIssued = z.infer<typeof LoginCodeIssued>;

export const RedeemLoginCodeBody = z.object({ code: z.string().min(6).max(24) });
export type RedeemLoginCodeBody = z.infer<typeof RedeemLoginCodeBody>;

/** Öffentliche Kurzinfo zu einem Einladungs-Token (für die Annahme-Seite). */
export const InvitationInfo = z.object({
  kind: z.enum(["member", "account"]),
  accountName: z.string().nullable(),
  /** Vorgegebene Adresse; null = frei wählbar. */
  email: z.string().nullable(),
  expiresAt: IsoDateTime,
});
export type InvitationInfo = z.infer<typeof InvitationInfo>;
