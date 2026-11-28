/**
 * Eine Stelle für die Engine-Parameter von Vorschau (Web) und Export (API/Worker):
 * mischt in fester Reihenfolge **Engine-Default → Profil-Metriken → Profil-Stil → Dokument-Layout**
 * und liefert alles, was `layout()` braucht (Params + Papier-Ziel mit Rändern/Zeilenraster).
 * Rein, isomorph, deterministisch. Ohne Dokument-Layout ist das Ergebnis identisch zur bisherigen
 * Abbildung `toEngineParams` (Web) bzw. `buildEngineParams` (API) – damit bleibt die Ausgabe bitgleich.
 *
 * Die Typen sind strukturgleich zu `RenderParams` (Profil-Stil) und `DocumentLayout` aus
 * `@gng/api-contract`; die Engine hängt bewusst nicht vom API-Vertrag ab.
 */
import type { GlyphLibrary, PageSize, PaperSpec, ProfileMetrics } from "@gng/ink-core";
import { defaultMarginsMm } from "@gng/paper/geometry";
import { profileMetricsToParams } from "./metrics.ts";
import type { EngineParams, PaperRowOptions, PaperTarget } from "./types.ts";

/** Stil-Regler des Profils (= `RenderParams` in `@gng/api-contract`). */
export interface ProfileStyle {
  neatness: number;
  sizeScale: number;
  slantDeg: number;
  spacingScale: number;
  fatigue: number;
}

/** Schrift & Layout pro Dokument (= `DocumentLayout` in `@gng/api-contract`), alles optional. */
export interface DocumentLayoutInput {
  text?: { xHeightMm?: number; lineSpacing?: number; karoCells?: 1 | 2; lineStep?: 1 | 2 };
  spacing?: { wordScale?: number; letterMm?: number; paragraphMm?: number };
  margins?: {
    topMm?: number;
    bottomMm?: number;
    leftMm?: number;
    rightMm?: number;
    firstLineIndentMm?: number;
  };
  style?: { neatness?: number; slantDeg?: number; connected?: boolean };
}

/** Pfad eines Layout-Felds, z. B. `"text.karoCells"` (für Hinweise/Ausgrauen in der UI). */
export type LayoutFieldPath =
  | "text.xHeightMm"
  | "text.lineSpacing"
  | "text.karoCells"
  | "text.lineStep"
  | "spacing.wordScale"
  | "spacing.letterMm"
  | "spacing.paragraphMm"
  | "margins.topMm"
  | "margins.bottomMm"
  | "margins.leftMm"
  | "margins.rightMm"
  | "margins.firstLineIndentMm"
  | "style.neatness"
  | "style.slantDeg"
  | "style.connected";

export const LAYOUT_FIELD_PATHS: readonly LayoutFieldPath[] = [
  "text.xHeightMm",
  "text.lineSpacing",
  "text.karoCells",
  "text.lineStep",
  "spacing.wordScale",
  "spacing.letterMm",
  "spacing.paragraphMm",
  "margins.topMm",
  "margins.bottomMm",
  "margins.leftMm",
  "margins.rightMm",
  "margins.firstLineIndentMm",
  "style.neatness",
  "style.slantDeg",
  "style.connected",
];

/** Felder, die je Papiertyp NICHT gelten (alle übrigen wirken auf jedem Papier). */
const NOT_APPLICABLE: Record<PaperSpec["kind"], readonly LayoutFieldPath[]> = {
  blank: ["text.karoCells", "text.lineStep"],
  dotted: ["text.karoCells", "text.lineStep"],
  squared: ["text.xHeightMm", "text.lineSpacing"],
  ruled: ["text.xHeightMm", "text.lineSpacing", "text.karoCells"],
};

/** true, wenn das Layout-Feld auf diesem Papiertyp wirkt (UI: sonst ausgrauen). */
export function layoutFieldApplies(paperKind: PaperSpec["kind"], field: LayoutFieldPath): boolean {
  return !NOT_APPLICABLE[paperKind].includes(field);
}

export interface ResolveLayoutInput {
  /** Glyphenbibliothek des Profils (x-Höhe; gemessene Metriken in `metrics.profile`) */
  library: GlyphLibrary;
  /** Stil-Regler des Profils; fehlend = Engine-Defaults (Editor ohne Profil) */
  profileStyle?: ProfileStyle | null;
  /** Gemessene Profil-Metriken; fehlend = `library.metrics.profile` */
  profileMetrics?: ProfileMetrics | null;
  /** Schrift & Layout des Dokuments; fehlend/leer = nur Profil */
  documentLayout?: DocumentLayoutInput | null;
  paper: PaperSpec;
  size: PageSize;
  /**
   * Stift in mm. 0,5 mm („mittel“) steht für die gemessene Strichbreite des Profils, wenn
   * Metriken vorliegen (wie bisher in Vorschau und Export).
   */
  pen: { color: string; widthMm: number };
}

export interface ResolvedLayout {
  /** Für `layout(ast, target, library, params, seed)` */
  params: Partial<EngineParams>;
  target: PaperTarget;
  /** Gesetzte Felder, die auf diesem Papiertyp nicht wirken (sortiert wie `LAYOUT_FIELD_PATHS`) */
  ignored: LayoutFieldPath[];
  /** Gesetzte Felder, die angepasst wurden (Ränder zu groß für die Seite → anteilig verkleinert) */
  adjusted: LayoutFieldPath[];
}

/** Mindest-Satzbreite und -höhe in mm, die Ränder übrig lassen müssen. */
export const MIN_TEXT_AREA_MM = { width: 30, height: 40 } as const;

const PEN_MEDIUM_MM = 0.5;
const PROFILE_SLANT_LIMIT = 10;

const clampN = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

function setFields(d: DocumentLayoutInput | null | undefined): LayoutFieldPath[] {
  if (!d) return [];
  const out: LayoutFieldPath[] = [];
  for (const path of LAYOUT_FIELD_PATHS) {
    const [g, k] = path.split(".") as [keyof DocumentLayoutInput, string];
    const group = d[g] as Record<string, unknown> | undefined;
    if (group && group[k] !== undefined) out.push(path);
  }
  return out;
}

/**
 * Engine-Default → Profil-Metriken → Profil-Stil → Dokument-Layout.
 * Ohne `documentLayout` (oder leer) entspricht `params` exakt der bisherigen App-Abbildung.
 */
export function resolveLayoutOptions(input: ResolveLayoutInput): ResolvedLayout {
  const { library, paper, size } = input;
  const style = input.profileStyle ?? null;
  const metrics =
    input.profileMetrics ?? (library.metrics as { profile?: ProfileMetrics }).profile ?? null;
  const doc = input.documentLayout ?? null;
  const set = setFields(doc);
  const ignored = set.filter((f) => !layoutFieldApplies(paper.kind, f));
  const active = (f: LayoutFieldPath): boolean => set.includes(f) && !ignored.includes(f);

  // 1–2) Engine-Default (in resolveParams) + Profil-Metriken
  const measured = metrics ? profileMetricsToParams(metrics) : {};
  const penWidth =
    metrics && input.pen.widthMm === PEN_MEDIUM_MM ? metrics.meanStrokeWidthMm : input.pen.widthMm;
  const pen = { color: input.pen.color, widthMm: penWidth };
  let params: Partial<EngineParams>;

  // 3) Profil-Stil (bisherige Abbildung aus toEngineParams/buildEngineParams)
  const docX = active("text.xHeightMm") ? (doc?.text?.xHeightMm as number) : undefined;
  const docWord = active("spacing.wordScale") ? (doc?.spacing?.wordScale as number) : undefined;
  if (!style) {
    params = metrics ? { ...measured, pen } : { pen };
    if (docWord !== undefined) params.wordSpacingScale = docWord;
  } else {
    const xHeightMm = library.metrics.xHeightMm * style.sizeScale;
    params = {
      ...measured,
      neatness: style.neatness,
      slantDeg: clampN(style.slantDeg, -PROFILE_SLANT_LIMIT, PROFILE_SLANT_LIMIT),
      fatigue: style.fatigue,
      xHeightMm,
      pen,
    };
    if (docWord === undefined && docX === undefined) {
      if (style.spacingScale !== 1 || measured.wordSpacingMm) {
        const base = measured.wordSpacingMm ?? { mean: 1.1 * xHeightMm, sigma: 0.2 * xHeightMm };
        params.wordSpacingMm = {
          mean: base.mean * style.spacingScale,
          sigma: base.sigma * style.spacingScale,
        };
      }
    } else {
      // Dokument ändert Größe oder Wortabstand: Faktor wirkt in measure() auf die Zeilen-x-Höhe
      const scale = docWord ?? style.spacingScale;
      if (scale !== 1) params.wordSpacingScale = scale;
    }
  }

  // 4) Dokument-Layout
  const target: PaperTarget = { kind: "paper", paper, size };
  const adjusted: LayoutFieldPath[] = [];
  if (doc) {
    if (docX !== undefined) params.xHeightMm = docX;
    if (active("spacing.letterMm")) params.letterSpacingExtraMm = doc.spacing?.letterMm as number;
    if (active("style.neatness")) params.neatness = doc.style?.neatness as number;
    if (active("style.slantDeg")) params.slantDeg = doc.style?.slantDeg as number;
    if (active("style.connected")) params.connections = doc.style?.connected as boolean;

    const rows: PaperRowOptions = {};
    if (docX !== undefined) rows.xHeightMm = docX;
    if (active("text.lineSpacing")) rows.lineSpacing = doc.text?.lineSpacing as number;
    if (active("text.karoCells")) rows.karoCells = doc.text?.karoCells as 1 | 2;
    if (active("text.lineStep")) rows.lineStep = doc.text?.lineStep as 1 | 2;
    if (Object.keys(rows).length > 0) target.rows = rows;
    const para = doc.spacing?.paragraphMm;
    if (para !== undefined && para > 0) target.paragraphMm = para;
    const indent = doc.margins?.firstLineIndentMm;
    if (indent !== undefined && indent > 0) target.firstLineIndentMm = indent;

    const m = doc.margins;
    if (
      m &&
      (m.topMm !== undefined ||
        m.bottomMm !== undefined ||
        m.leftMm !== undefined ||
        m.rightMm !== undefined)
    ) {
      const def = defaultMarginsMm(size);
      const mm = {
        top: m.topMm ?? def.top,
        right: m.rightMm ?? def.right,
        bottom: m.bottomMm ?? def.bottom,
        left: m.leftMm ?? def.left,
      };
      const fit = (a: "left" | "top", b: "right" | "bottom", avail: number) => {
        const sum = mm[a] + mm[b];
        if (sum <= avail || sum <= 0) return;
        const f = Math.max(0, avail) / sum;
        mm[a] = r3(mm[a] * f);
        mm[b] = r3(mm[b] * f);
        const pa = a === "left" ? "margins.leftMm" : "margins.topMm";
        const pb = b === "right" ? "margins.rightMm" : "margins.bottomMm";
        if (set.includes(pa)) adjusted.push(pa);
        if (set.includes(pb)) adjusted.push(pb);
      };
      fit("top", "bottom", size.heightMm - MIN_TEXT_AREA_MM.height);
      fit("left", "right", size.widthMm - MIN_TEXT_AREA_MM.width);
      target.marginsMm = mm;
    }
  }
  adjusted.sort((a, b) => LAYOUT_FIELD_PATHS.indexOf(a) - LAYOUT_FIELD_PATHS.indexOf(b));
  return { params, target, ignored, adjusted };
}
