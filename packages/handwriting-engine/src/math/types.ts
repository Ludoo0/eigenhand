/**
 * Ergebnis des Mathe-Satzes (Spec 04 §6): Boxen in em der MathJax-TeX-Schrift, Grundlinie y = 0,
 * y nach unten. Rein datenförmig, damit die Engine nicht von MathJax-Typen abhängt.
 */

export interface MathInk {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Symbolklasse aus dem MathML-Token (Skalierungsregeln pro Klasse). */
export type MathClass = "mi" | "mn" | "mo" | "mtext" | "other";

export interface MathGlyphItem {
  kind: "glyph";
  /** normalisiertes Zeichen (Mathe-Kursiv → ASCII, Klammer-Teilstücke → Klammer) */
  ch: string;
  cls: MathClass;
  /** Ursprung (Grundlinienpunkt) der Glyphe */
  x: number;
  y: number;
  /** Schriftgröße relativ zur Grundgröße (Hoch-/Tiefstellung < 1) */
  s: number;
  /** Tinten-Box der MathJax-Glyphe */
  ink: MathInk;
  /** aus mehreren Teilstücken zusammengesetzt oder gestreckt (große Klammern) */
  assembled: boolean;
}

export type MathRuleRole = "frac" | "sqrt" | "over" | "under";

export interface MathRuleItem {
  kind: "rule";
  role: MathRuleRole;
  x0: number;
  x1: number;
  /** Mittellinie des Strichs */
  y: number;
  /** Item-Bereich [from, to): Zähler (frac) / Radikand (sqrt) / Basis (over, under) */
  a: [number, number];
  /** Nenner (nur frac) */
  b: [number, number] | null;
  /** Index des Wurzelzeichens (nur sqrt) */
  surd: number;
}

export type MathItem = MathGlyphItem | MathRuleItem;

export interface MathBox {
  items: MathItem[];
  width: number;
  ascent: number;
  descent: number;
}

/** TeX → Boxen; wirft bei TeX-Fehlern. */
export type MathConverter = (tex: string, display: boolean) => MathBox;
