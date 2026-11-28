import type { FieldKind, RectMm } from "@gng/api-contract";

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
  line: "Eine Zeile",
  gap: "Lücke im Text",
  box: "Kasten (mehrzeilig)",
  free: "Freie Fläche",
  grid_area: "Kästchenraster",
};

/** Kurzerklärung je Art (Menü der Auswahl). */
export const KIND_HINT: Record<FieldKind, string> = {
  line: "Der Text steht in einer Zeile.",
  gap: "Kurze Lücke mitten in einem Satz, eine Zeile.",
  box: "Der Text darf über mehrere Zeilen laufen.",
  free: "Wie ein Kasten, für größere freie Flächen.",
  grid_area: "Der Text folgt den Karo- oder Linienmustern des Blatts.",
};

export const KIND_ORDER: readonly FieldKind[] = ["line", "gap", "box", "free", "grid_area"];

/** Einzeilige Felder: Enter springt zum nächsten Feld statt einen Zeilenumbruch einzufügen. */
export const isSingleLineKind = (kind: FieldKind): boolean => kind === "line" || kind === "gap";
