/**
 * Mathe-Bereiche für die Hervorhebung im Textfeld (Spec 03 §4, REQ-MKP-010). Die Erkennung selbst
 * liefert `findMathRegions` aus `@gng/markup` (gleiche Regeln wie der Parser, Offsets im Originaltext);
 * hier liegt nur die Aufteilung in Anzeige-Segmente.
 */
import { findMathRegions, type MathRegion } from "@gng/markup";

export { findMathRegions, type MathRegion };
export type MathRegionKind = MathRegion["kind"];

export interface HighlightSegment {
  text: string;
  /** null = normaler Text */
  kind: MathRegionKind | "colon" | null;
}

/** Zerlegt den Text in Segmente (Text, Mathe, Doppelpunkt-als-geteilt) für die Hervorhebungsschicht. */
export function highlightSegments(text: string, regions: MathRegion[]): HighlightSegment[] {
  const out: HighlightSegment[] = [];
  let pos = 0;
  for (const r of regions) {
    if (r.start < pos || r.end > text.length) continue;
    if (r.start > pos) out.push({ text: text.slice(pos, r.start), kind: null });
    let p = r.start;
    for (const c of [...r.colons].sort((a, b) => a - b)) {
      if (c < p || c >= r.end) continue;
      if (c > p) out.push({ text: text.slice(p, c), kind: r.kind });
      out.push({ text: text[c] ?? ":", kind: "colon" });
      p = c + 1;
    }
    if (p < r.end) out.push({ text: text.slice(p, r.end), kind: r.kind });
    pos = r.end;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), kind: null });
  return out;
}
