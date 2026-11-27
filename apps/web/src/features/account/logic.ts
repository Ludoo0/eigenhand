import type {
  ConsentKind,
  ConsentStatus,
  ConsentVersion,
  DataExportStatus,
  Me,
} from "@gng/api-contract";

/** Welche Einstellungs-Bereiche eine Rolle sieht (UI-Sichtbarkeit; die API prüft unabhängig). */
export interface SettingsVisibility {
  members: boolean;
  invitations: boolean;
  dataAndDeletion: boolean;
  /** Einwilligungen: jede Person sieht ihre Rechtstexte (terms/privacy); Profil-Einwilligungen verwaltet nur der Owner. */
  consents: boolean;
  /** Profil-Einwilligungen (Probenspeicherung, Verbesserung) ansehen und ändern. */
  profileConsents: boolean;
  admin: boolean;
}

export function settingsVisibility(me: Pick<Me, "role" | "isAdmin">): SettingsVisibility {
  const owner = me.role === "owner";
  return {
    members: true,
    invitations: owner,
    dataAndDeletion: owner,
    consents: true,
    profileConsents: owner,
    admin: me.isAdmin,
  };
}

/** Status eines Kontos im Admin-Bereich (Sperre vor Löschantrag vor aktiv). */
export type AdminStatus = "active" | "disabled" | "deletion";
export function adminAccountStatus(a: {
  disabledAt: string | null;
  deletionRequestedAt: string | null;
}): AdminStatus {
  if (a.deletionRequestedAt) return "deletion";
  return a.disabledAt ? "disabled" : "active";
}
export const ADMIN_STATUS_LABEL: Record<AdminStatus, string> = {
  active: "Aktiv",
  disabled: "Gesperrt",
  deletion: "Löschung angefordert",
};

export const formatBytes = (n: number): string =>
  n >= 1024 ** 3
    ? `${(n / 1024 ** 3).toFixed(1).replace(".", ",")} GB`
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

/** Info-Zeile für Mitglieder in der Konto-Karte (neutral formuliert). */
export const memberNoticeText = (ownerName: string | null): string =>
  `Du bist Mitglied im Konto${ownerName ? ` von ${ownerName}` : ""}. Datenexport, Löschung und die Einwilligungen für Profile verwaltet die Inhaberin bzw. der Inhaber.`;

export const CONSENT_LABEL: Record<ConsentKind, { title: string; text: string }> = {
  terms: { title: "Nutzungsregeln", text: "Die Regeln für die Nutzung dieser App im Kreis." },
  privacy: { title: "Datenschutzinfo", text: "Was gespeichert wird und wer Zugriff hat." },
  handwriting_storage: {
    title: "Handschrift speichern",
    text: "Die Striche deiner Proben werden auf dem Server dieses Kreises gespeichert.",
  },
  research_use: {
    title: "Verbesserung der App",
    text: "Proben dürfen anonymisiert zum Testen der Schrift-Erzeugung verwendet werden.",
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
  queued: "In der Warteschlange …",
  running: "Wird zusammengestellt …",
  ready: "Bereit zum Download",
  failed: "Fehlgeschlagen – bitte erneut starten",
  expired: "Abgelaufen – bitte neu starten",
};

export const exportIsBusy = (s: DataExportStatus | undefined): boolean =>
  s === "queued" || s === "running";

const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });
const dayFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "long" });

export const formatDateTime = (iso: string): string => dateFmt.format(new Date(iso));
export const formatDay = (iso: string): string => dayFmt.format(new Date(iso));

/** Verbleibende ganze Tage bis `iso` (mindestens 0). */
export function daysLeft(iso: string, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now.getTime()) / 86_400_000));
}

/** "zuletzt aktiv" ohne Server-Feld: wir zeigen den Beginn der Anmeldung. */
export const sessionTitle = (device: string | null): string => device ?? "Unbekanntes Gerät";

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
