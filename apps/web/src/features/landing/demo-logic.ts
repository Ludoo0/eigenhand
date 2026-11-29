/**
 * Logik der Demo (ADR-0025): Text + Papier -> eine A5-Seite mit der synthetischen Demo-Bibliothek.
 * Reine Funktionen, DOM-frei und mit Bun testbar. Wird erst mit dem Demo-Chunk geladen.
 */
import type { InkDocument, Page, PaperSpec } from "@gng/ink-core";
import { getDemoLibrary, renderPreview } from "@/features/editor/engine";
import {
  DEMO_DEFAULT_MAX_CHARS,
  DEMO_MAX_CHARS_LIMIT,
  DEMO_MIN_CHARS,
  parseMaxChars,
} from "./limits";

export type DemoPaperId = "blank" | "lined" | "grid";

export const DEMO_PAPERS: { id: DemoPaperId; label: string; spec: PaperSpec }[] = [
  { id: "blank", label: "Blanko", spec: { kind: "blank" } },
  { id: "lined", label: "Liniert", spec: { kind: "ruled", lineatur: "adult", marginMm: 0 } },
  { id: "grid", label: "Kariert", spec: { kind: "squared", cellMm: 5, marginMm: 0 } },
];

/** Fester Seed: gleiche Eingabe, gleiche Schrift (ADR-0008). */
export const DEMO_SEED = 1;
export const DEMO_PAGE = { widthMm: 148, heightMm: 210 } as const;
export const DEMO_PEN = { color: "#2443c9", widthMm: 0.5 } as const;
export const DEMO_START_TEXT =
  "Liebe Oma,\ndanke für das schöne Geschenk!\nBis Sonntag, deine Lena";
export const DEMO_FILENAME = "eigenhand-demo.pdf";

export const clampText = (text: string, max: number): string => text.slice(0, max);

export const paperSpec = (id: DemoPaperId): PaperSpec =>
  (DEMO_PAPERS.find((p) => p.id === id) ?? DEMO_PAPERS[1]!).spec;

export interface DemoResult {
  /** Genau eine Seite (Überlauf wird abgeschnitten) */
  ink: InkDocument;
  page: Page;
  overflow: boolean;
}

let library: ReturnType<typeof getDemoLibrary> | undefined;

export function renderDemo(text: string, paper: DemoPaperId): DemoResult {
  library ??= getDemoLibrary(DEMO_SEED);
  const out = renderPreview({
    source: text,
    library,
    paper: paperSpec(paper),
    size: DEMO_PAGE,
    seed: DEMO_SEED,
    pen: DEMO_PEN,
  });
  const first = out.ink.pages[0];
  if (!first) throw new Error("Demo: die Engine lieferte keine Seite");
  const ink: InkDocument = { ...out.ink, pages: [first] };
  return { ink, page: first, overflow: out.overflow || out.ink.pages.length > 1 };
}

export { DEMO_DEFAULT_MAX_CHARS, DEMO_MAX_CHARS_LIMIT, DEMO_MIN_CHARS, parseMaxChars };
