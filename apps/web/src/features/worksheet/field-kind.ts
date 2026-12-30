import type { FieldKind, RectMm } from "@gng/api-contract";
import { tx } from "@/i18n";

/** Art für ein neu aufgezogenes Rechteck: flach und breit = Linie, klein = Kasten, sonst Freifläche. */
export function guessKind(r: Pick<RectMm, "w" | "h">): FieldKind {
  if (r.h <= 12) return r.w >= 2.5 * r.h ? "line" : "box";
  return "free";
}

/**
 * Verständliche Namen der Feldarten. Was sie bewirken (Engine, `fieldRows`):
 * `line`/`gap` = genau eine Zeile auf der Unterkante; `box`/`free` = mehrere Zeilen, passt nur eine hinein,
 * steht sie mittig (Kästchen); `grid_area` = Zeilen auf dem erkannten Raster des Blatts.
 */
export const KIND_LABEL: Record<FieldKind, string> = {
  line: tx.worksheet.kindLine,
  gap: tx.worksheet.kindGap,
  box: tx.worksheet.kindBox,
  free: tx.worksheet.kindFree,
  grid_area: tx.worksheet.kindGrid,
};

/** Kurzerklärung je Art (Menü der Auswahl). */
export const KIND_HINT: Record<FieldKind, string> = {
  line: tx.worksheet.kindLineHint,
  gap: tx.worksheet.kindGapHint,
  box: tx.worksheet.kindBoxHint,
  free: tx.worksheet.kindFreeHint,
  grid_area: tx.worksheet.kindGridHint,
};

export const KIND_ORDER: readonly FieldKind[] = ["line", "gap", "box", "free", "grid_area"];

/** Einzeilige Felder: Enter springt zum nächsten Feld statt einen Zeilenumbruch einzufügen. */
export const isSingleLineKind = (kind: FieldKind): boolean => kind === "line" || kind === "gap";
