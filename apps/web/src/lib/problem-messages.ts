import { ProblemCode, type ProblemDetails, UPLOAD_LIMITS } from "@gng/api-contract";

const RESOURCE_LABEL: Record<string, string> = {
  profiles: "Profile",
  documents: "Dokumente",
  storageBytes: "Speicherplatz",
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
      return "Für diese Adresse gibt es schon einen Zugang oder eine offene Einladung.";
    case ProblemCode.invitationCodeInvalid:
      return "Der Code stimmt nicht oder ist abgelaufen. Fordere einen neuen an.";
    case ProblemCode.invitationEmailMismatch:
      return "Diese Einladung gilt für eine andere Adresse.";
    case ProblemCode.dataExportInProgress:
      return "Ein Datenexport läuft bereits. Warte, bis er fertig ist.";
    case ProblemCode.deletionPending:
      return "Für dieses Konto läuft bereits ein Löschantrag.";
    case ProblemCode.exportExpired:
      return "Der Download ist abgelaufen. Starte einen neuen Export.";
    case ProblemCode.payloadTooLarge:
      return `Die Datei ist zu groß. Erlaubt sind ${Math.round(UPLOAD_LIMITS.pdf.maxBytes / 1024 ** 2)} MB für ein PDF und ${Math.round(UPLOAD_LIMITS.image.maxBytes / 1024 ** 2)} MB pro Foto.`;
    case ProblemCode.unsupportedMediaType:
      return "Dieser Dateityp wird nicht unterstützt. Nimm ein PDF oder ein Foto (JPEG, PNG, WebP).";
    case ProblemCode.uploadHeicUnsupported:
      return "Dieses Foto liegt im HEIC-Format vor und konnte nicht umgewandelt werden. Wähle ein JPEG oder stelle die Kamera auf „Maximale Kompatibilität“.";
    case ProblemCode.uploadTooManyPages:
      return `Das PDF hat zu viele Seiten. Erlaubt sind ${UPLOAD_LIMITS.pdf.maxPages} Seiten.`;
    case ProblemCode.uploadTooManyFiles:
      return `Zu viele Dateien. Erlaubt sind höchstens ${UPLOAD_LIMITS.maxImagesPerUpload} Fotos oder ein PDF, nicht gemischt.`;
    case ProblemCode.uploadTooManyPixels:
      return `Das Foto hat zu viele Pixel (mehr als ${UPLOAD_LIMITS.image.maxPixels / 1_000_000} Megapixel). Verkleinere es oder fotografiere mit geringerer Auflösung.`;
    case ProblemCode.uploadUnreadable:
      return "Die Datei lässt sich nicht lesen. Ist sie beschädigt oder mit Passwort geschützt?";
    case ProblemCode.worksheetNotPhoto:
      return "Entzerren geht nur bei Fotos, nicht bei PDF-Dateien.";
    case ProblemCode.worksheetInUse:
      return "Dieses Arbeitsblatt wird noch von Dokumenten verwendet. Lösche zuerst diese Dokumente.";
    case ProblemCode.worksheetBusy:
      return "Das Arbeitsblatt wird gerade analysiert. Warte einen Moment und versuche es dann noch einmal.";
    default:
      return null;
  }
}
