/** Vorlagen-Sets des Recorders. Schlüssel = `TemplateSetKey`; die Texte der API sind nur der Rückfall. */
export const sets = {
  basis: {
    title: "Basis",
    description: "Klein- und Großbuchstaben, Umlaute, Ziffern und Satzzeichen",
  },
  verbindungen: {
    title: "Verbindungen",
    description: "Häufige Buchstabenverbindungen (empfohlen, Pflicht bei Schreibschrift)",
  },
  saetze: {
    title: "Kontrollsätze",
    description: "Sätze für Wortabstand, Neigung, Zeilen-Drift und Schreibtempo",
  },
  saetze_en: {
    title: "Englische Kontrollsätze",
    description:
      "Englische Sätze für Wortabstand, Neigung, Zeilen-Drift und Schreibtempo (optional)",
  },
  zeichen: {
    title: "Weitere Zeichen",
    description: "Dollar, Pfund, Und-Zeichen, At-Zeichen und Raute (optional)",
  },
  mathe: {
    title: "Mathe",
    description: "Ziffern im Karo, Rechenzeichen, Relationen und Symbole (optional)",
  },
  griechisch: {
    title: "Griechisch & Extra",
    description: "Griechische Buchstaben, Integral und Summe (optional)",
  },
};
