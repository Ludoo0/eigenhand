import type { Arg } from "../arg";
export const errors = {
  offlineShort: "Keine Verbindung zum Server.",
  offline: "Keine Verbindung zum Server. Prüfe dein Netzwerk.",
  signInAgain: "Bitte melde dich erneut an.",
  forbidden: "Dafür fehlt dir die Berechtigung.",
  notFound: "Das gibt es nicht (mehr).",
  conflict: "Zwischenzeitlich wurde etwas geändert. Lade neu und versuche es erneut.",
  tooMany: "Zu viele Anfragen. Warte kurz und versuche es erneut.",
  server: "Der Server hat ein Problem. Versuche es gleich noch einmal.",
  generic: "Etwas ist schiefgelaufen.",
  inSeconds: (a: Arg) => `in ${a} Sekunden`,
  inMinutes: (a: Arg) => `in ${a} Minuten`,
  inHours: (a: Arg) => `in ${a} Stunden`,
  quotaReached: "Das Limit deines Kontos ist erreicht.",
  quotaReachedFor: (a: Arg, b: Arg, c: Arg) =>
    `Limit erreicht: ${a} (${b} von ${c}). Lösche etwas, das du nicht mehr brauchst.`,
  tooManyRetry: (a: Arg) => `Zu viele Anfragen. Versuche es ${a} noch einmal.`,
  reauth: "Bitte bestätige zuerst noch einmal, dass du es bist.",
  consentMissing: "Dafür fehlt noch eine Einwilligung. Du findest sie unter Einstellungen.",
  invitationInvalid: "Diese Einladung ist ungültig oder abgelaufen. Bitte frage nach einer neuen.",
  alreadyMember: "Für diese Adresse gibt es schon einen Zugang oder eine offene Einladung.",
  codeInvalidNew: "Der Code stimmt nicht oder ist abgelaufen. Fordere einen neuen an.",
  emailMismatch: "Diese Einladung gilt für eine andere Adresse.",
  exportInProgress: "Ein Datenexport läuft bereits. Warte, bis er fertig ist.",
  deletionPending: "Für dieses Konto läuft bereits ein Löschantrag.",
  downloadExpired: "Der Download ist abgelaufen. Starte einen neuen Export.",
  fileTooLarge: (a: Arg, b: Arg) =>
    `Die Datei ist zu groß. Erlaubt sind ${a} MB für ein PDF und ${b} MB pro Foto.`,
  fileType: "Dieser Dateityp wird nicht unterstützt. Nimm ein PDF oder ein Foto (JPEG, PNG, WebP).",
  heic: "Dieses Foto liegt im HEIC-Format vor und konnte nicht umgewandelt werden. Wähle ein JPEG oder stelle die Kamera auf „Maximale Kompatibilität“.",
  tooManyPages: (a: Arg) => `Das PDF hat zu viele Seiten. Erlaubt sind ${a} Seiten.`,
  tooManyFiles: (a: Arg) =>
    `Zu viele Dateien. Erlaubt sind höchstens ${a} Fotos oder ein PDF, nicht gemischt.`,
  tooManyPixels: (a: Arg) =>
    `Das Foto hat zu viele Pixel (mehr als ${a} Megapixel). Verkleinere es oder fotografiere mit geringerer Auflösung.`,
  unreadable: "Die Datei lässt sich nicht lesen. Ist sie beschädigt oder mit Passwort geschützt?",
  notPhoto: "Entzerren geht nur bei Fotos, nicht bei PDF-Dateien.",
  worksheetInUse:
    "Dieses Arbeitsblatt wird noch von Dokumenten verwendet. Lösche zuerst diese Dokumente.",
  worksheetBusy:
    "Das Arbeitsblatt wird gerade analysiert. Warte einen Moment und versuche es dann noch einmal.",
  reauthCancelled: "Bestätigung abgebrochen.",
};
