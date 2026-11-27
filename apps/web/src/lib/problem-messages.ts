import { ProblemCode, type ProblemDetails } from "@gng/api-contract";

const RESOURCE_LABEL: Record<string, string> = {
  profiles: "Profile",
  documents: "Dokumente",
  storageBytes: "Speicherplatz",
  members: "Mitglieder",
};

const fmtBytes = (n: number): string => {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1).replace(".", ",")} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${Math.round(n / 1024)} KB`;
};

/** "in 45 Sekunden" / "in 3 Minuten" / "in 2 Stunden" */
export function formatWait(seconds: number): string {
  if (seconds < 90) return `in ${Math.max(1, Math.round(seconds))} Sekunden`;
  if (seconds < 5400) return `in ${Math.round(seconds / 60)} Minuten`;
  return `in ${Math.round(seconds / 3600)} Stunden`;
}

/**
 * Verständliche deutsche Meldung für Fehlercodes der Phase 4 (Kontingent, Rate Limit, Konto gesperrt …).
 * `null`, wenn der Code hier nicht behandelt wird (dann greift die allgemeine Statusmeldung).
 */
export function problemMessage(p: ProblemDetails | null): string | null {
  if (!p) return null;
  switch (p.code) {
    case ProblemCode.quotaExceeded: {
      const q = p.quota;
      if (!q) return "Das Limit deines Kontos ist erreicht.";
      const label = RESOURCE_LABEL[q.resource] ?? q.resource;
      const [used, limit] =
        q.resource === "storageBytes" ? [fmtBytes(q.used), fmtBytes(q.limit)] : [q.used, q.limit];
      return `Limit erreicht: ${label} (${used} von ${limit}). Lösche etwas, das du nicht mehr brauchst.`;
    }
    case ProblemCode.rateLimited:
      return p.retryAfterSeconds
        ? `Zu viele Anfragen. Versuche es ${formatWait(p.retryAfterSeconds)} noch einmal.`
        : "Zu viele Anfragen. Warte kurz und versuche es erneut.";
    case ProblemCode.accountDisabled:
      return "Dieses Konto ist gesperrt. Wende dich an den Betreiber.";
    case ProblemCode.reauthRequired:
      return "Bitte bestätige zuerst noch einmal, dass du es bist.";
    case ProblemCode.consentRequired:
      return "Dafür fehlt noch eine Einwilligung. Du findest sie unter Einstellungen.";
    case ProblemCode.invitationInvalid:
      return "Diese Einladung ist ungültig oder abgelaufen. Bitte frage nach einer neuen.";
    case ProblemCode.invitationAlreadyMember:
      return "Diese Person ist bereits Mitglied oder eingeladen.";
    case ProblemCode.dataExportInProgress:
      return "Ein Datenexport läuft bereits. Warte, bis er fertig ist.";
    case ProblemCode.deletionPending:
      return "Für dieses Konto läuft bereits ein Löschantrag.";
    case ProblemCode.exportExpired:
      return "Der Download ist abgelaufen. Starte einen neuen Export.";
    default:
      return null;
  }
}
