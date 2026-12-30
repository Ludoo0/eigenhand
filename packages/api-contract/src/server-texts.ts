/**
 * Englische Fassung der Meldungen, die Server, Worker und Handschrift-Engine auf Deutsch liefern und die teils
 * gespeichert sind (Export-Hinweise, Analysefehler, Fehlertitel). Übersetzt wird erst bei der Anzeige, damit
 * Engine und gespeicherte Daten unverändert bleiben (ADR-0027). `server-texts.test.ts` prüft, dass jede
 * deutsche Meldung im Code hier vorkommt.
 */
const EXACT: Record<string, string> = {
  // Handschrift-Engine und Export
  "Text passt nicht ins Feld": "The text does not fit into the field",
  "Text passt nicht mehr auf die verfügbaren Seiten/Felder":
    "The text no longer fits on the available pages or fields",
  "Formel ist breiter als die Zeile": "The formula is wider than the line",
  "Wort ist länger als die Zeile und wird umbrochen":
    "A word is longer than the line and gets split",
  "Rechnung ist länger als eine Seite": "The written arithmetic is longer than one page",
  "Rechnung ist breiter als die Zeile": "The written arithmetic is wider than the line",
  "Für ein Feld, das es nicht mehr gibt oder das abgelehnt wurde, steht noch Text.":
    "There is still text for a field that no longer exists or was rejected.",
  // Notation und Formeln
  "Schließende Klammer } ohne öffnende": "Closing brace } without an opening one",
  "Öffnende Klammer { wird nie geschlossen": "Opening brace { is never closed",
  "Unvollständiger TeX-Befehl am Ende": "Incomplete TeX command at the end",
  "Formel konnte nicht gesetzt werden (interner MathJax-Fehler)":
    "The formula could not be typeset (internal MathJax error)",
  "Mathe-Unterstützung ist nicht geladen": "Math support is not loaded",
  "„rechnen auto“ erwartet genau eine Zeile wie 345 + 128 = 473 (nur + und −, mit Ergebnis) – der Block wird als normaler Rechenblock gesetzt.":
    "“rechnen auto” expects exactly one line like 345 + 128 = 473 (only + and −, with the result) – the block is set as a normal arithmetic block.",
  "Im Rechenblock stehen Wörter oder unbekannte Zeichen; sie werden Zeichen für Zeichen ins Raster gesetzt.":
    "The arithmetic block contains words or unknown characters; they are placed in the grid one by one.",
  // Analyse von Arbeitsblättern
  "Dieser Dateityp wird nicht unterstützt.": "This file type is not supported.",
  "HEIC wird nicht unterstützt. Bitte als JPEG hochladen.":
    "HEIC is not supported. Please upload a JPEG.",
  "Das PDF ist beschädigt und lässt sich nicht lesen.": "The PDF is damaged and cannot be read.",
  "Das PDF ist verschlüsselt oder passwortgeschützt.":
    "The PDF is encrypted or password-protected.",
  "Das Bild ist beschädigt und lässt sich nicht lesen.": "The image is damaged and cannot be read.",
  "Das Arbeitsblatt konnte nicht analysiert werden.": "The worksheet could not be analyzed.",
  "Das Arbeitsblatt wird noch analysiert.": "The worksheet is still being analyzed.",
  "Das Bild hat zu viele Pixel.": "The image has too many pixels.",
  "Die Analyse hat zu lange gedauert (Zeitlimit je Seite 60 Sekunden).":
    "The analysis took too long (limit: 60 seconds per page).",
  "Die Analyse wurde abgebrochen.": "The analysis was cancelled.",
  "Die Analyse ist fehlgeschlagen.": "The analysis failed.",
  // Fehlertitel der API
  "Anfrage zu groß.": "The request is too large.",
  "Arbeitsblatt nicht gefunden.": "Worksheet not found.",
  "Bibliothek nicht gefunden.": "Library not found.",
  "Bitte bestätige zuerst die aktuellen Nutzungsbedingungen und die Datenschutzerklärung.":
    "Please accept the current terms of use and the privacy policy in the app first.",
  "Bitte melde dich für diese Aktion erneut an.": "Please sign in again for this action.",
  "Das Arbeitsblatt hat keine Seiten.": "The worksheet has no pages.",
  "Das Arbeitsblatt ist nicht verfügbar oder nicht analysiert.":
    "The worksheet is not available or has not been analyzed.",
  "Das Arbeitsblatt wird gerade analysiert.": "The worksheet is being analyzed.",
  "Das Arbeitsblatt wird noch von Dokumenten verwendet.":
    "The worksheet is still used by documents.",
  "Das Dokument wurde inzwischen geändert.": "The document has been changed in the meantime.",
  "Das Profil hat noch keine Glyphenbibliothek.": "The profile has no recorded handwriting yet.",
  "Der Datenexport ist noch nicht fertig.": "The data export is not ready yet.",
  "Der Download-Link ist abgelaufen.": "The download link has expired.",
  "Der Export ist abgelaufen.": "The export has expired.",
  "Der Export ist noch nicht fertig.": "The export is not ready yet.",
  "Die Anmeldung ist nur mit Einladung möglich.": "Signing in is only possible with an invitation.",
  "Die Arbeitsblatt-Seite gibt es nicht.": "This worksheet page does not exist.",
  "Die E-Mail-Adresse stimmt nicht.": "The email address is not correct.",
  "Die Löschung ist bereits beantragt.": "The deletion has already been requested.",
  "Die Seite gibt es nicht.": "This page does not exist.",
  "Die Sitzung enthält noch keine Striche.": "Nothing has been written in this session yet.",
  "Die Sitzung ist nicht mehr offen.": "The session is no longer open.",
  "Die Sitzung wurde abgebrochen.": "The session was cancelled.",
  "Die letzte Seite kann nicht entfernt werden.": "The last page cannot be removed.",
  "Diese Aktion ist für den eigenen Zugang nicht möglich.":
    "This action is not possible for your own account.",
  "Diese Anfrage ist ungültig oder abgelaufen. Starte die Anmeldung im Assistenten neu.":
    "This request is invalid or has expired. Start the sign-in again in your assistant.",
  "Diese Person hat schon ein Konto.": "This person already has an account.",
  "Diese Person hat schon einen Zugang.": "This person already has an account.",
  "Diese Version ist nicht mehr aktuell. Bitte lade die Seite neu.":
    "This version is outdated. Please reload the page.",
  "Dieser Zugang ist gesperrt.": "This account is suspended.",
  "Dieses Konto ist deaktiviert.": "This account is disabled.",
  "Dokument nicht gefunden.": "Document not found.",
  "Ein Datenexport läuft bereits.": "A data export is already running.",
  "Ein Profil ist nötig.": "A profile is required.",
  "Einladung ungültig oder abgelaufen.": "The invitation is invalid or has expired.",
  "Entspricht nicht deiner E-Mail-Adresse.": "Does not match your email address.",
  "Entspricht nicht der E-Mail-Adresse des Nutzers.": "Does not match the user’s email address.",
  "Entweder ein PDF oder mehrere Fotos, nicht gemischt.":
    "Either one PDF or several photos, not mixed.",
  "Entzerren geht nur bei Foto-Arbeitsblättern.":
    "Straightening is only possible for photo worksheets.",
  "Erwartet multipart/form-data mit dem Feld „file“.":
    "Expected multipart/form-data with the field “file”.",
  "Es gibt noch keinen Datenexport.": "There is no data export yet.",
  "Export nicht gefunden.": "Export not found.",
  "Feld nicht gefunden.": "Field not found.",
  "Feld nicht in der Vorlage.": "The field is not part of the template.",
  "Für dieses Profil fehlt die Einwilligung zur Speicherung der Handschriftproben.":
    "The consent to store handwriting samples is missing for this profile.",
  "HEIC/HEIF wird nicht unterstützt. Bitte als JPEG hochladen.":
    "HEIC/HEIF is not supported. Please upload a JPEG.",
  "Höchstens 200 Seiten je Dokument.": "At most 200 pages per document.",
  "Interner Fehler.": "Internal error.",
  "Job nicht gefunden.": "Job not found.",
  "Kein Konto vorhanden.": "There is no account.",
  "Kein gültiges JSON.": "Not valid JSON.",
  "Keine Berechtigung.": "Not allowed.",
  "Keine abgeschlossene Probe.": "There is no finished sample.",
  "Keine gültigen Proben für eine Bibliothek.": "There are no valid samples for a library.",
  "Nicht angemeldet.": "Not signed in.",
  "Nicht gefunden.": "Not found.",
  "Noch keine Glyphenbibliothek.": "No handwriting has been recorded yet.",
  "Nur PDF, JPEG, PNG und WebP werden unterstützt.": "Only PDF, JPEG, PNG and WebP are supported.",
  "Nur Papierseiten haben einen Papiertyp.": "Only paper pages have a paper type.",
  "Nur für Instanz-Admins.": "Only for admins of this instance.",
  "Nutzungsbedingungen und Datenschutz lassen sich nur durch Löschen des Kontos widerrufen.":
    "The consent to terms and privacy can only be withdrawn by deleting the account.",
  "Profil nicht gefunden.": "Profile not found.",
  "Seite nicht gefunden.": "Page not found.",
  "Seitenbild nicht gefunden.": "Page image not found.",
  "Sitzung nicht gefunden.": "Session not found.",
  "Unbekanntes Vorlagen-Set.": "Unknown template set.",
  "Ungültige Anfrage.": "Invalid request.",
  "Ungültiger Cursor.": "Invalid cursor.",
  "Variante nicht gefunden.": "Variant not found.",
  "Verbindung nicht gefunden.": "Connection not found.",
  "Version nicht gefunden.": "Version not found.",
  "Zu viele Anfragen. Bitte warte kurz.": "Too many requests. Please wait a moment.",
};

const PATTERNS: readonly [RegExp, (...m: string[]) => string][] = [
  [
    /^(.*) – Formel wird als Text gesetzt$/s,
    (m) => `${serverTextEn(m)} – the formula is written as plain text`,
  ],
  [
    /^Keine Glyphe für „(.+)“ im Profil – Ersatz durch Groß-\/Kleinbuchstaben$/su,
    (c) => `“${c}” is not recorded in this profile – the other letter case is used instead`,
  ],
  [
    /^Keine Glyphe für „(.+)“ im Profil – Platzhalter \(im Export leer\)$/su,
    (c) => `“${c}” is not recorded in this profile – placeholder (empty in the export)`,
  ],
  [
    /^Keine Glyphe für „(.+)“ im Profil – konstruiertes Zeichen \(im Recorder nachtragen\)$/su,
    (c) =>
      `“${c}” is not recorded in this profile – a constructed character is used (record it to replace it)`,
  ],
  [
    /^Der Text passt nicht ins Feld \((\d+) Zeichen zu viel\)\.$/,
    (n) =>
      `The text does not fit into the field (${n} ${n === "1" ? "character" : "characters"} too many).`,
  ],
  [
    /^Steuerzeichen (U\+[0-9A-F]+) in der Formel \(Backslash verloren\?\)$/,
    (u) => `Control character ${u} in the formula (lost a backslash?)`,
  ],
  [/^Der TeX-Befehl (.+) wird nicht unterstützt$/s, (c) => `The TeX command ${c} is not supported`],
  [
    /^Nach (\S+) fehlt ein gültiges Begrenzungszeichen (.+)$/s,
    (c, d) => `${c} must be followed by a valid delimiter ${d}`,
  ],
  [/^Der Upload ist zu groß\.$/, () => "The upload is too large."],
  [/^Das PDF ist zu groß\.$/, () => "The PDF is too large."],
  [/^Das Foto ist zu groß\.$/, () => "The photo is too large."],
  [/^Höchstens (\d+) Fotos je Upload\.$/, (n) => `At most ${n} photos per upload.`],
  [
    /^Das Formularfeld „(.+)“ mit mindestens einer Datei fehlt\.$/,
    (n) => `The form field “${n}” with at least one file is missing.`,
  ],
  [/^Das PDF hat mehr als (\d+) Seiten\.$/, (n) => `The PDF has more than ${n} pages.`],
];

/** Englische Fassung einer Servermeldung oder `null`, wenn sie unbekannt ist. */
export function findServerTextEn(message: string): string | null {
  const exact = Object.hasOwn(EXACT, message) ? EXACT[message] : undefined;
  if (exact !== undefined) return exact;
  for (const [re, fn] of PATTERNS) {
    const m = re.exec(message);
    if (m) return fn(...m.slice(1));
  }
  return null;
}

/** Wie `findServerTextEn`; Unbekanntes (z. B. die ohnehin englischen MathJax-Meldungen) bleibt stehen. */
export function serverTextEn(message: string): string {
  return findServerTextEn(message) ?? message;
}
