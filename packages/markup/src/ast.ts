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
  /** Inline-Mathe als TeX (einfache Notation wird vor dem Parsing nach TeX übersetzt). */
  | { type: "math"; tex: string; span: SourceSpan }
  /** harter Zeilenumbruch innerhalb eines Absatzes */
  | { type: "break"; span: SourceSpan };

/** Eine Zeile des schriftlichen Rechnens (Spec 03 §4.3), 1 Zelle = 1 Kästchen (5 mm). */
export type ArithRow =
  | {
      kind: "digits";
      /** Zeichen je Spalte, `null` = leeres Kästchen */
      cells: (string | null)[];
      op?: "+" | "-" | "·" | ":";
      /** Übertragszeile (kleine Schrift, ×0,6) */
      small?: boolean;
    }
  /** Strich über die Spalten [from, to] (inklusive) */
  | { kind: "line"; from: number; to: number; double?: boolean };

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
}

/** Ergebnis von `parse()` (Spec 03 §5 `ParseResult`, hier `Document`). */
export interface Document {
  blocks: Block[];
  warnings: Warning[];
  /** normalisierter Quelltext, auf den sich alle `span`s beziehen */
  source: string;
}
