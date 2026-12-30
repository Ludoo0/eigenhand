import type {
  ConsentKind,
  ConsentStatus,
  ConsentVersion,
  DataExportStatus,
  McpScope,
} from "@gng/api-contract";
import { fmtDecimal, intlLocale, tx } from "@/i18n";

/** Status eines Nutzers im Admin-Bereich (Löschantrag vor Sperre vor aktiv). */
export type AdminStatus = "active" | "disabled" | "deletion";
export function adminUserStatus(a: {
  disabledAt: string | null;
  deletionRequestedAt: string | null;
}): AdminStatus {
  if (a.deletionRequestedAt) return "deletion";
  return a.disabledAt ? "disabled" : "active";
}
export const ADMIN_STATUS_LABEL: Record<AdminStatus, string> = {
  active: tx.account.statusActive,
  disabled: tx.account.statusDisabled,
  deletion: tx.account.statusDeletion,
};

export const formatBytes = (n: number): string =>
  n >= 1024 ** 3
    ? `${fmtDecimal(n / 1024 ** 3)} GB`
    : n >= 1024 ** 2
      ? `${Math.round(n / 1024 ** 2)} MB`
      : `${Math.round(n / 1024)} KB`;

/** Suchfilter: Groß-/Kleinschreibung egal, alle Wörter müssen irgendwo vorkommen. */
export function matchesSearch(q: string, ...fields: (string | null | undefined)[]): boolean {
  const hay = fields.join(" ").toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

/** Einlösecode tolerant vergleichen/senden: Großbuchstaben, ohne Trenner. */
export const normalizeCodeInput = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Löschbestätigung (ADR-0022): Die getippte E-Mail muss zur erwarteten Adresse passen
 * (ohne Groß/Klein und Randleerzeichen, wie die API). Leere erwartete Adresse passt nie.
 */
export const deletionEmailMatches = (
  typed: string,
  expected: string | null | undefined,
): boolean => {
  const e = (expected ?? "").trim().toLowerCase();
  return e !== "" && typed.trim().toLowerCase() === e;
};

export const CONSENT_LABEL: Record<ConsentKind, { title: string; text: string }> = {
  terms: { title: tx.common.terms, text: tx.account.termsText },
  privacy: { title: tx.common.privacyNotice, text: tx.account.privacyText },
  handwriting_storage: {
    title: tx.account.storageTitle,
    text: tx.account.storageText,
  },
  research_use: {
    title: tx.account.researchTitle,
    text: tx.account.researchText,
  },
};

/** Erforderliche Einwilligungen (kontoweit), die noch fehlen. */
export const missingRequiredConsents = (items: readonly ConsentVersion[]): ConsentVersion[] =>
  items.filter((c) => c.required && !c.perProfile && !c.granted);

/** Aktueller Stand einer Einwilligung für ein Profil (oder kontoweit) aus `Me.consents`. */
export function consentGranted(
  consents: readonly ConsentStatus[],
  kind: ConsentKind,
  profileId: string | null,
): boolean {
  const matches = consents.filter((c) => c.kind === kind && c.profileId === profileId);
  const latest = matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return latest?.granted ?? false;
}

export const EXPORT_STATUS_LABEL: Record<DataExportStatus, string> = {
  queued: tx.account.exportQueued,
  running: tx.account.exportRunning,
  ready: tx.account.exportReady,
  failed: tx.account.exportFailed,
  expired: tx.account.exportExpired,
};

export const exportIsBusy = (s: DataExportStatus | undefined): boolean =>
  s === "queued" || s === "running";

const dateFmt = new Intl.DateTimeFormat(intlLocale, { dateStyle: "medium", timeStyle: "short" });
const dayFmt = new Intl.DateTimeFormat(intlLocale, { dateStyle: "long" });

export const formatDateTime = (iso: string): string => dateFmt.format(new Date(iso));
export const formatDay = (iso: string): string => dayFmt.format(new Date(iso));

/** Verbleibende ganze Tage bis `iso` (mindestens 0). */
export function daysLeft(iso: string, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / 86_400_000));
}

export const MCP_SCOPE_LABEL: Record<McpScope, string> = {
  read: tx.account.scopeRead,
  write: tx.account.scopeWrite,
};

/** "zuletzt aktiv" ohne Server-Feld: wir zeigen den Beginn der Anmeldung. */
export const sessionTitle = (device: string | null): string => device ?? tx.account.unknownDevice;

// Einladungslink: Token bleibt über die Anmeldung hinweg erhalten.
const INVITE_KEY = "gng.pendingInvite";
const INVITE_PATH = /^\/invitations\/([^/]{16,256})\/?$/;

export const inviteTokenFromPath = (pathname: string): string | null =>
  INVITE_PATH.exec(pathname)?.[1] ?? null;

export function savePendingInvite(token: string): void {
  try {
    localStorage.setItem(INVITE_KEY, token);
  } catch {
    /* Speicher gesperrt: der Link funktioniert trotzdem, wenn er nach der Anmeldung erneut geöffnet wird. */
  }
}

export function readPendingInvite(): string | null {
  try {
    return localStorage.getItem(INVITE_KEY);
  } catch {
    return null;
  }
}

export function clearPendingInvite(): void {
  try {
    localStorage.removeItem(INVITE_KEY);
  } catch {
    /* egal */
  }
}

export const isValidEmail = (s: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
