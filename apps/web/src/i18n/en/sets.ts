import type { sets as De } from "../de/sets";

export const sets: typeof De = {
  basis: {
    title: "Basic",
    description: "Lowercase and uppercase letters, digits and punctuation, plus German letters",
  },
  verbindungen: {
    title: "Letter pairs",
    description: "Common German letter combinations (optional, useful for joined-up writing)",
  },
  saetze: {
    title: "German sentences",
    description: "German sentences for word spacing, slant, line drift and writing speed",
  },
  saetze_en: {
    title: "Sentences",
    description: "Sentences for word spacing, slant, line drift and writing speed",
  },
  zeichen: {
    title: "More characters",
    description: "Dollar, pound, ampersand, at sign and hash (optional)",
  },
  mathe: {
    title: "Math",
    description: "Digits on squared paper, operators, relations and symbols (optional)",
  },
  griechisch: {
    title: "Greek & extras",
    description: "Greek letters, integral and sum (optional)",
  },
};
