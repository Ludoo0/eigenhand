/**
 * Block-AST (Spec 03 §5). Reiner Datenvertrag zwischen `markup` und `handwriting-engine`.
 * Jedes Element trägt einen `span` (REQ-MKP-014): Zeichenbereich im normalisierten Quelltext.
 */

/** Halboffener Zeichenbereich [start, end) im (normalisierten) Quelltext. */
export interface SourceSpan {
  start: number;
  end: number;
}

export type InlineMark = "underline" | "strike";

export type Inline =
  | { type: "text"; text: string; marks?: InlineMark[]; span: SourceSpan }
  /**
   * Inline-Mathe als TeX (einfache Notation wird vor dem Parsing nach TeX übersetzt).
   * `notation`: "tex" = `$…$` im Quelltext, "simple" = automatisch erkannte Alltagsnotation
   * (Spec 03 §4.1); fehlt das Feld, gilt "tex".
   */
  | { type: "math"; tex: string; span: SourceSpan; notation?: MathNotation }
  /** harter Zeilenumbruch innerhalb eines Absatzes */
  | { type: "break"; span: SourceSpan };

export type MathNotation = "tex" | "simple";

/**
 * Eine Zeile des schriftlichen Rechnens (Spec 03 §4.3), 1 Zelle = 1 Kästchen (5 mm).
 * Spalte 0 = am weitesten links stehendes Zeichen des Blocks (gemeinsamer Einzug entfernt).
 */
export type ArithRow =
  | {
      kind: "digits";
      /**
       * Zeichen je Spalte, `null` = leeres Kästchen. Enthält ALLE sichtbaren Zeichen der Zeile,
       * auch Operatoren (`+`, `−`, `·`, `:`, `=`) an ihrer Spalte. Die Übertrags-Markierung `ü`
       * selbst ist nicht enthalten (ihre Spalte ist `null`).
       */
      cells: (string | null)[];
      /** Operator am Zeilenanfang (nur Information, steht auch in `cells`) */
      op?: "+" | "-" | "·" | ":";
      /** Übertragszeile (kleine Schrift, ×0,6) */
      small?: boolean;
      span?: SourceSpan;
    }
  /** Strich über die Spalten [from, to] (inklusive) */
  | { kind: "line"; from: number; to: number; double?: boolean; span?: SourceSpan };

export type ListItem = { marker: string; inlines: Inline[]; span: SourceSpan };

export type Block =
  | { type: "paragraph"; inlines: Inline[]; span: SourceSpan }
  | { type: "heading"; level: 1 | 2; inlines: Inline[]; span: SourceSpan }
  | { type: "list"; ordered: boolean; items: ListItem[]; span: SourceSpan }
  /** Aufgabennummer, z. B. `a)`; Inhalt hängend eingerückt */
  | { type: "task"; label: string; blocks: Block[]; span: SourceSpan }
  /** Display-Mathe `$$ … $$` */
  | { type: "math"; display: true; tex: string; span: SourceSpan }
  /** Block ```rechnen; `auto` = nur Layout, Ergebnis wird übernommen (REQ-MKP-013) */
  | { type: "arithmetic"; rows: ArithRow[]; auto?: boolean; span: SourceSpan }
  | { type: "rule"; span: SourceSpan }
  | { type: "newpage"; span: SourceSpan };

export type WarningCode =
  | "unsupported_tex"
  | "missing_glyph"
  | "word_too_long"
  | "overflow"
  | "unknown";

export interface Warning {
  code: WarningCode;
  message: string;
  span?: SourceSpan;
  /** Arbeitsblatt-Feld, auf dessen Text sich `span` bezieht (nur Feld-Layout, Spec 04 §7.1) */
  fieldId?: string;
  /** 0-basierte Seite des Feldes (nur Feld-Layout) */
  pageIndex?: number;
}

/** Optionen für `parse()`. */
export interface ParseOptions {
  /** Malzeichen für `x` zwischen Ziffern und `*` in der Alltagsnotation (Spec 03 §4.1), Default "·" */
  timesSign?: "·" | "×";
}

/**
 * Erkannter Mathe-Bereich für die Editor-Hervorhebung (`findMathRegions`).
 * Offsets in UTF-16-Einheiten des (normalisierten) Quelltexts, `end` exklusiv.
 * kind: "latex" = `$…$`, "display" = `$$…$$`, "rechnen" = ```rechnen-Block, "auto" = Alltagsnotation.
 */
export interface MathRegion {
  start: number;
  end: number;
  kind: "latex" | "display" | "rechnen" | "auto";
  /** Offsets der Doppelpunkte, die als „geteilt“ gelesen werden (Kontextregel) */
  colons: number[];
}

/**
 * Gängiges Markdown, das wir nicht setzen und still in Text umwandeln (Spec 03 §3.1):
 * bold `**x**`, italic `*x*`/`_x_`, link `[x](url)`, image `![alt](src)`, code `` `x` ``,
 * code_block (```lang, außer `rechnen`), quote `> x`, table `| a | b |` (+ Trennzeile), html `<tag>`.
 */
export type MarkdownConversionKind =
  | "bold"
  | "italic"
  | "link"
  | "image"
  | "code"
  | "code_block"
  | "quote"
  | "table"
  | "html";

/** Eine Umwandlung mit Quellbereich (ganzes Konstrukt inkl. Markern, bei `quote` nur der Marker). */
export interface MarkdownConversion {
  kind: MarkdownConversionKind;
  span: SourceSpan;
}

/** Ergebnis von `parse()` (Spec 03 §5 `ParseResult`, hier `Document`). */
export interface Document {
  blocks: Block[];
  warnings: Warning[];
  /** normalisierter Quelltext, auf den sich alle `span`s beziehen */
  source: string;
  /**
   * Markdown-Umwandlungen, nach `span.start` sortiert (für einen Hinweis im Editor).
   * `parse()` setzt das Feld immer; optional nur für handgebaute Dokumente.
   */
  conversions?: MarkdownConversion[];
}
