/**
 * Mathe-Bereiche für die Hervorhebung im Textfeld (Spec 03 §4, REQ-MKP-010). Die Erkennung selbst
 * liefert `findMathRegions` aus `@gng/markup` (gleiche Regeln wie der Parser, Offsets im Originaltext);
 * hier liegt nur die Aufteilung in Anzeige-Segmente.
 */
import { findMathRegions, type MathRegion } from "@gng/markup";

export { findMathRegions, type MathRegion };
export type MathRegionKind = MathRegion["kind"];

/** Bereich der Hervorhebungsschicht: Mathe oder umgewandeltes Markdown. */
export interface HighlightRegion {
  start: number;
  end: number;
  kind: MathRegionKind | "markdown" | "overflow";
  colons: number[];
}

/** Mathe-Bereiche plus Markdown-Stellen; Markdown, das Mathe oder eine frühere Stelle überlappt, entfällt. */
export function withMarkdownRegions(
  math: readonly MathRegion[],
  md: readonly { start: number; end: number }[],
): HighlightRegion[] {
  const out: HighlightRegion[] = math.map((r) => ({ ...r, colons: [...r.colons] }));
  for (const m of md) {
    if (out.some((r) => m.start < r.end && m.end > r.start)) continue;
    out.push({ start: m.start, end: m.end, kind: "markdown", colons: [] });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Überlauf (Arbeitsblatt-Feld): nicht untergebrachte Textbereiche rot. Sie haben Vorrang; überlappende Mathe-/
 * Markdown-Bereiche entfallen, damit die Schicht eindeutig bleibt.
 */
export function withOverflowRegions(
  regions: readonly HighlightRegion[],
  spans: readonly { start: number; end: number }[],
): HighlightRegion[] {
  if (spans.length === 0) return [...regions];
  const kept = regions.filter((r) => !spans.some((s) => r.start < s.end && r.end > s.start));
  const merged = [...spans]
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start)
    .reduce<{ start: number; end: number }[]>((acc, s) => {
      const last = acc[acc.length - 1];
      if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
      else acc.push({ start: s.start, end: s.end });
      return acc;
    }, []);
  return [
    ...kept,
    ...merged.map((s) => ({ start: s.start, end: s.end, kind: "overflow" as const, colons: [] })),
  ].sort((a, b) => a.start - b.start);
}

export interface HighlightSegment {
  text: string;
  /** null = normaler Text */
  kind: MathRegionKind | "markdown" | "overflow" | "colon" | null;
}

/** Zerlegt den Text in Segmente (Text, Mathe, Doppelpunkt-als-geteilt) für die Hervorhebungsschicht. */
export function highlightSegments(
  text: string,
  regions: readonly HighlightRegion[],
): HighlightSegment[] {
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
