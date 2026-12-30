/**
 * Vorlagen-Sets für den Proben-Recorder (Spec 02 §2). Reine Daten, browser- und servertauglich.
 * Abweichung von Spec 02 §2: Die Sets liegen als TS-Daten hier statt als JSON in `ink-core`
 * (eine Quelle, typgeprüft, von Recorder und Backend gleichermaßen importierbar).
 * Feldmaße und Hilfslinien in mm ab Feld-Oberkante, Werte [U] (am iPad zu prüfen).
 */
import type {
  FieldGuides,
  GuideKind,
  PromptKind,
  SampleGuide,
  TemplateField,
  TemplateSet,
  TemplateSetKey,
} from "./sample-types.ts";

/** Kleinbuchstaben ohne Ober-/Unterlänge: Grundlage der gemessenen x-Höhe (Spec 02 §4 Schritt 4). */
export const X_HEIGHT_CHARS: readonly string[] = [..."acemnorsuvwxz"];

/** Einzelzeichen-Feld: 24 × 24 mm, x-Höhe 4 mm (REQ-SMP-005). */
const GLYPH_FIELD = { widthMm: 24, heightMm: 24 } as const;
const GLYPH_GUIDES: FieldGuides = { ascenderY: 8, xHeightY: 12, baselineY: 16, descenderY: 20 };
/** Bigramm-/Trigramm-Feld: breiter, gleiche Hilfslinien. */
const BIGRAM_FIELD = { widthMm: 40, heightMm: 24 } as const;
/** Satz-Feld: eine Zeile, x-Höhe 3 mm (näher an der Schreibgröße im Heft). */
const SENTENCE_FIELD = { widthMm: 180, heightMm: 20 } as const;
const SENTENCE_GUIDES: FieldGuides = { ascenderY: 7, xHeightY: 10, baselineY: 13, descenderY: 16 };

const LOWER = [..."abcdefghijklmnopqrstuvwxyz"];
const UPPER = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const UMLAUTS = [..."äöüßÄÖÜ"];
const DIGITS = [..."0123456789"];
const PUNCTUATION = [".", ",", ";", ":", "!", "?", "-", "–", "(", ")", '"', "„", "“", "'", "/"];

/** ca. 40 häufige deutsche Bigramme/Trigramme (Spec 02 §2). */
const BIGRAMS = [
  "en",
  "er",
  "ch",
  "de",
  "ei",
  "ie",
  "in",
  "te",
  "nd",
  "ge",
  "st",
  "un",
  "sch",
  "ck",
  "es",
  "be",
  "an",
  "ng",
  "re",
  "au",
  "ne",
  "ic",
  "ri",
  "he",
  "di",
  "it",
  "el",
  "ns",
  "se",
  "ss",
  "ll",
  "tt",
  "nn",
  "mm",
  "ar",
  "ra",
  "ur",
  "or",
  "al",
  "ung",
];

/**
 * Mathe-Symbole (Phase 2). `( ) :` und das Komma stehen schon im Basis-Set und werden dort
 * auch für Mathe verwendet; `─` ist das Bruchstrich-Muster.
 */
const MATH = [
  "+",
  "−",
  "·",
  "×",
  "÷",
  "=",
  "≠",
  "<",
  ">",
  "≤",
  "≥",
  "≈",
  "%",
  "€",
  "°",
  "[",
  "]",
  "{",
  "}",
  "√",
  "π",
  "∞",
  "∠",
  "⊥",
  "∥",
  "→",
  "⇒",
  "─",
];

/**
 * Zusätzliche Ziffern-Varianten fürs Rechnen im Karo (REQ-RMP-020). Sie haben `glyphKind: "char"`
 * und landen in der Bibliothek bei denselben Glyphen wie die Basis-Ziffern (mehr Varianten).
 * Hochgestellte Ziffern (`² ³`) werden aus diesen Ziffern abgeleitet, nicht eigens geschrieben.
 */
const MATH_DIGITS = DIGITS;

const GREEK = [..."αβγδλμσφΔΣΩ∫∑"];

/** Alle Zeichen, die das Mathe-Layout aus den Sets `basis`, `mathe` und `griechisch` nutzt. */
export const MATH_CHARS: readonly string[] = [
  ...DIGITS,
  ...MATH,
  ...GREEK,
  "(",
  ")",
  ":",
  ",",
  ".",
  "/",
];

/** Zeichen, die weder im Basis- noch im Mathe-Set stehen, in englischen Texten aber üblich sind (ADR-0027). */
const EXTRA_CHARS = ["$", "£", "&", "@", "#"];

/** 8 englische Kontrollsätze (ADR-0027), gleicher Zweck und gleiche Maße wie `SENTENCES`. */
const SENTENCES_EN = [
  "The quick brown fox jumps over the lazy dog.",
  "Pack my box with five dozen jugs of juice.",
  "How quickly daft jumping zebras vex!",
  "We are writing a test about fractions today.",
  "My homework has to be finished by Friday.",
  "In science we learn how plants grow.",
  "My book is on the table next to the lamp.",
  "At the weekend we ride our bikes to the lake!",
];

/** 8 Kontrollsätze (Pangramme und Schulsätze), je eine Zeile. */
const SENTENCES = [
  "Franz jagt im Taxi quer durch Bayern.",
  "Zwölf Boxkämpfer jagen Viktor quer über den Deich.",
  "Falsches Üben von Xylophonmusik quält jeden Zwerg.",
  "Heute schreiben wir eine Arbeit über Brüche.",
  "Die Hausaufgaben sind bis Freitag fertig.",
  "Im Sachunterricht lernen wir, wie Pflanzen wachsen.",
  "Mein Buch liegt auf dem Tisch neben der Lampe.",
  "Am Wochenende fahren wir mit dem Rad zum See!",
];

function field(
  set: TemplateSetKey,
  kind: PromptKind,
  text: string,
  variants: number,
  opts: {
    key?: string;
    glyphKind: TemplateField["glyphKind"];
    size: { widthMm: number; heightMm: number };
    guides: FieldGuides;
    guide: GuideKind;
  },
): TemplateField {
  return {
    key: opts.key ?? `${set}.${text}`,
    set,
    kind,
    text,
    glyphKind: opts.glyphKind,
    variants,
    minVariants: Math.min(3, variants),
    widthMm: opts.size.widthMm,
    heightMm: opts.size.heightMm,
    guide: opts.guide,
    guides: { ...opts.guides },
  };
}

const glyphField = (
  set: TemplateSetKey,
  ch: string,
  variants: number,
  kind: "char" | "math_symbol",
) =>
  field(set, "glyph", ch, variants, {
    glyphKind: kind,
    size: GLYPH_FIELD,
    guides: GLYPH_GUIDES,
    guide: kind === "math_symbol" ? "karo" : "lineatur",
  });

export const TEMPLATE_SETS: readonly TemplateSet[] = [
  {
    key: "basis",
    version: 1,
    title: "Basis",
    description: "Klein- und Großbuchstaben, Umlaute, Ziffern und Satzzeichen",
    required: true,
    phase: 1,
    fields: [
      ...[...LOWER, ...UPPER, ...UMLAUTS].map((c) => glyphField("basis", c, 4, "char")),
      ...DIGITS.map((c) => glyphField("basis", c, 5, "char")),
      ...PUNCTUATION.map((c) => glyphField("basis", c, 4, "char")),
    ],
  },
  {
    key: "verbindungen",
    version: 1,
    title: "Verbindungen",
    description: "Häufige Buchstabenverbindungen (empfohlen, Pflicht bei Schreibschrift)",
    required: false,
    phase: 1,
    fields: BIGRAMS.map((b) =>
      field("verbindungen", "bigram", b, 3, {
        glyphKind: "ligature",
        size: BIGRAM_FIELD,
        guides: GLYPH_GUIDES,
        guide: "lineatur",
      }),
    ),
  },
  {
    key: "saetze",
    version: 1,
    title: "Kontrollsätze",
    description: "Sätze für Wortabstand, Neigung, Zeilen-Drift und Schreibtempo",
    required: true,
    phase: 1,
    fields: SENTENCES.map((s, i) =>
      field("saetze", "sentence", s, 1, {
        key: `saetze.${String(i + 1).padStart(2, "0")}`,
        glyphKind: null,
        size: SENTENCE_FIELD,
        guides: SENTENCE_GUIDES,
        guide: "lineatur",
      }),
    ),
  },
  {
    key: "saetze_en",
    version: 1,
    title: "Englische Kontrollsätze",
    description:
      "Englische Sätze für Wortabstand, Neigung, Zeilen-Drift und Schreibtempo (optional)",
    // Ersetzt für englische Nutzer das Set `saetze`; optional, damit die Quote bestehender Profile gleich bleibt.
    required: false,
    phase: 1,
    fields: SENTENCES_EN.map((s, i) =>
      field("saetze_en", "sentence", s, 1, {
        key: `saetze_en.${String(i + 1).padStart(2, "0")}`,
        glyphKind: null,
        size: SENTENCE_FIELD,
        guides: SENTENCE_GUIDES,
        guide: "lineatur",
      }),
    ),
  },
  {
    key: "mathe",
    version: 2,
    title: "Mathe",
    description: "Ziffern im Karo, Rechenzeichen, Relationen und Symbole (optional)",
    // Entscheidung Hypervisor (Phase 2): optional, zählt nicht in die Pflicht-Abdeckung, damit die
    // Quote bestehender Profile gleich bleibt. Fehlende Zeichen konstruiert die Engine (Warnung).
    required: false,
    phase: 2,
    fields: [
      ...MATH_DIGITS.map((c) =>
        field("mathe", "glyph", c, 3, {
          glyphKind: "char",
          size: GLYPH_FIELD,
          guides: GLYPH_GUIDES,
          guide: "karo",
        }),
      ),
      ...MATH.map((c) => glyphField("mathe", c, 3, "math_symbol")),
    ],
  },
  {
    key: "griechisch",
    version: 1,
    title: "Griechisch & Extra",
    description: "Griechische Buchstaben, Integral und Summe (optional)",
    required: false,
    phase: 2,
    fields: GREEK.map((c) => glyphField("griechisch", c, 2, "math_symbol")),
  },
  {
    key: "zeichen",
    version: 1,
    title: "Weitere Zeichen",
    description: "Dollar, Pfund, Und-Zeichen, At-Zeichen und Raute (optional)",
    required: false,
    phase: 2,
    fields: EXTRA_CHARS.map((c) => glyphField("zeichen", c, 4, "char")),
  },
];

const BY_KEY = new Map<string, TemplateField>(
  TEMPLATE_SETS.flatMap((s) => s.fields.map((f) => [f.key, f] as const)),
);

export function getTemplateSet(key: TemplateSetKey): TemplateSet {
  const set = TEMPLATE_SETS.find((s) => s.key === key);
  if (!set) throw new Error(`Unbekanntes Vorlagen-Set: ${key}`);
  return set;
}

export function findTemplateField(fieldKey: string): TemplateField | undefined {
  return BY_KEY.get(fieldKey);
}

/** Alle Felder der Sets, die bis einschließlich `phase` angeboten werden. */
export function templateFieldsForPhase(phase: 1 | 2): TemplateField[] {
  return TEMPLATE_SETS.filter((s) => s.phase <= phase).flatMap((s) => s.fields);
}

/** Hilfslinien eines Felds im Format von `CellGuide` (api-contract). */
export function toSampleGuide(f: TemplateField): SampleGuide {
  return {
    widthMm: f.widthMm,
    heightMm: f.heightMm,
    baselineMm: f.guides.baselineY,
    xHeightMm: f.guides.baselineY - f.guides.xHeightY,
  };
}
