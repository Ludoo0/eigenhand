import { TEMPLATE_SETS } from "@gng/handwriting-engine";

/** Reihenfolge, in der ein Zeichen einem Set zugeordnet wird, wenn es in mehreren vorkommt (z. B. Ziffern in Basis und Mathe). */
const SET_PRIORITY = ["basis", "mathe", "griechisch", "zeichen"] as const;

function setOfChar(ch: string): string | null {
  for (const key of SET_PRIORITY) {
    const set = TEMPLATE_SETS.find((s) => s.key === key);
    if (set?.fields.some((f) => f.kind === "glyph" && f.text === ch)) return key;
  }
  return null;
}

/**
 * Ziel im Recorder für fehlende Zeichen: das Set des ersten Zeichens mit allen Zeichen dieses Sets.
 * Zeichen aus anderen Sets bleiben fehlend und werden nach der Rückkehr erneut angeboten.
 */
export function recordTargetFor(chars: string[]): { set: string; chars: string } {
  const first = chars.map(setOfChar).find((s) => s !== null) ?? "basis";
  const same = chars.filter((c) => (setOfChar(c) ?? "basis") === first);
  return { set: first, chars: same.join("") };
}
