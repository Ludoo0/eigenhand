/**
 * Texte der öffentlichen Startseite mit Demo (ADR-0025). Bewusst nicht im Wörterbuch `tx`: Die Sprache hängt hier an
 * der Adresse (`/` deutsch, `/en` englisch), nicht an der Einstellung, und die Texte bleiben aus dem Haupt-Bundle heraus.
 */
export const landing = {
  /** Adressen dieser Sprachfassung */
  path: "/",
  privacyPath: "/privacy",
  /** Verweis auf die andere Sprachfassung */
  otherLang: "en",
  otherLabel: "English",
  otherPath: "/en",
  otherPrivacyPath: "/en/privacy",

  idHow: "so-gehts",
  idPrinciples: "grundsaetze",

  skip: "Zum Inhalt springen",
  toTop: "Eigenhand – zum Seitenanfang",
  toHome: "Eigenhand – zur Startseite",
  mainNav: "Hauptnavigation",
  legalNav: "Rechtliches",
  home: "Startseite",
  signIn: "Anmelden",
  privacy: "Datenschutz",
  imprint: "Impressum",
  tagline: "Eigenhand · getippter Text in eigener Handschrift",
  unofficial: "Inoffizielles Projekt, nicht mit Goodnotes verbunden.",

  aboutProject: "Über das Projekt",
  aboutProjectUrl: "https://ludoo.dev/projects/eigenhand",

  how: "So funktioniert's",
  demo: "Demo",

  badge: "Für Familie und Freunde · auf Einladung",
  h1a: "Getippter Text.",
  h1b: "In deiner Handschrift.",
  intro:
    "Eigenhand setzt Text in deine eigene Schrift um – als Goodnotes-Datei mit echten, editierbaren Strichen. Für Notizen, Arbeitsblätter und Mathe auf dem iPad mit Apple Pencil.",
  tryDemo: "Demo ausprobieren",
  /** Feste Beschriftung des Kontakt-Knopfs; `null` = die des Betreibers (`LANDING_CONTACT_LABEL`) */
  contact: null as string | null,
  inviteOnly: "Ein Zugang ist nur mit Einladung möglich.",
  heroCaption: "Beispiel · Striche bleiben in Goodnotes bearbeitbar",

  step1: "Schrift aufnehmen",
  step1Text:
    "Einmal ein Probenblatt mit dem Apple Pencil schreiben. Daraus entsteht deine persönliche Zeichenbibliothek – aus echten Strichen, ohne KI.",
  step2: "Text tippen oder einfügen",
  step2Text:
    "Auf blankem, liniertem oder kariertem Papier – oder direkt in ein fotografiertes Arbeitsblatt. Brüche und Formeln gehen auch.",
  step3: "In Goodnotes öffnen",
  step3Text:
    "Export als .goodnotes-Datei mit echten Kugelschreiber-Strichen, die du weiter bearbeiten kannst. Als Rückfall gibt es immer eine PDF.",

  demoTitle: "Probier es aus",
  demoIntro:
    "Tippe einen Text und sieh zu, wie er handschriftlich gesetzt wird. Die Demo nutzt eine synthetische Beispielschrift, nicht die Handschrift einer Person.",

  principles: "Deine Handschrift gehört dir",
  noAi: "Keine KI",
  noAiText:
    "Keine Cloud-KI, kein Training mit deiner Schrift. Gesetzt wird aus deinen echten Strichen.",
  encrypted: "Verschlüsselt",
  encryptedText: "Proben und Dateien liegen verschlüsselt, mit einem eigenen Schlüssel pro Zugang.",
  deletable: "Jederzeit löschbar",
  deletableText:
    "Alle Daten exportieren oder den Zugang löschen – mit einem Klick in den Einstellungen.",
  circle: "Kleiner Kreis",
  circleText: "Privat betrieben für Familie und Freunde. Zugang nur per Einladung.",

  placeholder:
    "Die Demo setzt deinen Text mit einer synthetischen Beispielschrift auf eine A5-Seite und lässt sich als PDF herunterladen. Dein Text verlässt deinen Browser nicht.",
  needsJs: "Die Demo braucht JavaScript. Rechts siehst du eine Beispielseite.",
  previewNote:
    "Vorschau DIN A5 · synthetische Beispielschrift, nicht die Handschrift einer Person.",
  yourText: "Dein Text",
  count: (n: number, max: number) => `${n} / ${max} Zeichen`,
  paper: "Papier",
  blank: "Blanko",
  lined: "Liniert",
  grid: "Kariert",
  download: "Als PDF herunterladen",
  downloading: "Erzeuge PDF …",
  pdfError: "Die PDF konnte nicht erzeugt werden. Bitte versuche es noch einmal.",
  local: "Dein Text verlässt deinen Browser nicht. Es wird nichts gespeichert.",
  previewLabel: "Vorschau der Seite in synthetischer Beispielschrift",
  overflow: "Der Rest deines Textes passt nicht mehr auf die Seite und wird abgeschnitten.",

  heroSample:
    "Einkauf für Samstag:\n\nÄpfel und Birnen\n\nBrot vom Bäcker\n\nGeschenk für Oma\n\nMathe: 12 + 7 = 19",
  heroSampleLabel: "Beispielseite: Einkaufszettel in synthetischer Handschrift",
  demoSample: "Liebe Oma,\ndanke für das schöne Geschenk!\nBis Sonntag, deine Lena",
  demoSampleLabel: "Beispielseite: Brief an Oma in synthetischer Handschrift",
};

export type LandingTexts = typeof landing;
