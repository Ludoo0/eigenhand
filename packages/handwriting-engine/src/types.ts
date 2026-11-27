/**
 * Vertrag der Render-Engine (Spec 04 §1, §4, §7). Alles in mm, Ursprung oben links.
 */
import type { PageSize, PaperSpec } from "@gng/ink-core";

/** Eine Feld-Box auf einer Arbeitsblattseite (mm, Ursprung oben links der Seite). */
export interface FieldBox {
  id: string;
  pageIndex: number;
  kind: "line" | "box" | "gap" | "grid_area" | "free";
  rect: { x: number; y: number; w: number; h: number };
  /** erkannter Zeilenabstand (nur sinnvoll bei `box`/`grid_area`) */
  linePitchMm?: number | null;
  /** Lesereihenfolge */
  order: number;
  /** Text für dieses Feld (Quelle: documents.field_texts) */
  text?: string;
}

/** Ziel des Layouts: Papierseiten (Fließtext über Seiten) ODER Liste von Feld-Boxen. */
export type LayoutTarget =
  | {
      kind: "paper";
      paper: PaperSpec;
      size: PageSize;
      /** Seitenränder in mm */
      marginsMm?: { top: number; right: number; bottom: number; left: number };
    }
  | { kind: "fields"; fields: FieldBox[]; pageSize: PageSize };

/** Variationsparameter (Spec 04 §4). `resolveParams` füllt fehlende Werte mit Defaults. */
export interface EngineParams {
  /** Zielgröße x-Höhe in mm (undefined = aus Papier/Profil) */
  xHeightMm?: number;
  slantDeg: number;
  scaleJitter: number;
  rotJitterDeg: number;
  shearJitterDeg: number;
  baselineJitterMm: number;
  lineDriftMm: number;
  elasticAmpMm: number;
  letterSpacingMm?: number;
  wordSpacingMm?: { mean: number; sigma: number };
  fatigue: number;
  marginJitterMm: number;
  /** Ligaturen (Shaping) und Verbindungsstriche aktiv (Spec 04 §5); Druckschrift-Profile: aus */
  connections: boolean;
  /** Verbindung auch nach Großbuchstaben (Spec 04 §5: konfigurierbar, Default aus) */
  connectAfterUppercase: boolean;
  /** Zeichen, vor denen nie verbunden wird (Spec 04 §5, Druckschrift-typisch) */
  noConnectBefore: string;
  pressureJitter: number;
  /** Regler „Ordentlichkeit“ 0–1: skaliert alle Jitter */
  neatness: number;
  /** Kariert: freie Kästchen zwischen zwei Schreibzeilen (Spec 04 §7, 0–2) */
  squaredGapCells: number;
  /** Stift im InkDocument */
  pen: { color: string; widthMm: number };
}

export const DEFAULT_ENGINE_PARAMS: EngineParams = {
  slantDeg: 0,
  scaleJitter: 0.04,
  rotJitterDeg: 1.5,
  shearJitterDeg: 2,
  baselineJitterMm: 0.25,
  lineDriftMm: 0.8,
  elasticAmpMm: 0.12,
  fatigue: 0.15,
  marginJitterMm: 0.8,
  // Druckschrift ist der Normalfall (Spec 04 §5, REQ-ENG-006); Schreibschrift-Profile schalten an.
  connections: false,
  connectAfterUppercase: false,
  noConnectBefore: "xz",
  pressureJitter: 0.05,
  neatness: 0.5,
  squaredGapCells: 1,
  pen: { color: "#1E3A8A", widthMm: 0.5 },
};

/** Klemmt `v` auf [min, max]; nicht endliche Werte ergeben `fallback`. */
function clamp(v: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return v < min ? min : v > max ? max : v;
}

/**
 * Füllt fehlende Werte mit Defaults und klemmt alles auf die Bereiche aus Spec 04 §4
 * (Ersatz für die zod-Validierung REQ-ENG-003, die beim Aufrufer liegt).
 */
export function resolveParams(partial: Partial<EngineParams> = {}): EngineParams {
  const d = DEFAULT_ENGINE_PARAMS;
  const m = { ...d, ...partial };
  const out: EngineParams = {
    slantDeg: clamp(m.slantDeg, -10, 10, d.slantDeg),
    scaleJitter: clamp(m.scaleJitter, 0, 0.1, d.scaleJitter),
    rotJitterDeg: clamp(m.rotJitterDeg, 0, 4, d.rotJitterDeg),
    shearJitterDeg: clamp(m.shearJitterDeg, 0, 5, d.shearJitterDeg),
    baselineJitterMm: clamp(m.baselineJitterMm, 0, 0.8, d.baselineJitterMm),
    lineDriftMm: clamp(m.lineDriftMm, 0, 2, d.lineDriftMm),
    elasticAmpMm: clamp(m.elasticAmpMm, 0, 0.4, d.elasticAmpMm),
    fatigue: clamp(m.fatigue, 0, 0.5, d.fatigue),
    marginJitterMm: clamp(m.marginJitterMm, 0, 3, d.marginJitterMm),
    connections: typeof m.connections === "boolean" ? m.connections : d.connections,
    connectAfterUppercase:
      typeof m.connectAfterUppercase === "boolean"
        ? m.connectAfterUppercase
        : d.connectAfterUppercase,
    noConnectBefore: typeof m.noConnectBefore === "string" ? m.noConnectBefore : d.noConnectBefore,
    pressureJitter: clamp(m.pressureJitter, 0, 0.5, d.pressureJitter),
    neatness: clamp(m.neatness, 0, 1, d.neatness),
    squaredGapCells: Math.round(clamp(m.squaredGapCells, 0, 2, d.squaredGapCells)),
    pen: {
      color:
        typeof m.pen?.color === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(m.pen.color)
          ? m.pen.color
          : d.pen.color,
      widthMm: clamp(m.pen?.widthMm, 0.05, 5, d.pen.widthMm),
    },
  };
  if (m.xHeightMm !== undefined) out.xHeightMm = clamp(m.xHeightMm, 2, 8, 3);
  if (m.letterSpacingMm !== undefined) out.letterSpacingMm = clamp(m.letterSpacingMm, -0.5, 1.5, 0);
  if (m.wordSpacingMm !== undefined) {
    const mean = clamp(m.wordSpacingMm.mean, 1.5, 6, 3.2);
    out.wordSpacingMm = { mean, sigma: clamp(m.wordSpacingMm.sigma, 0, mean / 2, 0) };
  }
  return out;
}

/** Optionen für `layout()` (Debug/Tests). */
export interface LayoutOptions {
  /** Wird pro gesetzter Glyphe aufgerufen (Seite, Ursprung x, tatsächliche Grundlinie y in mm). */
  trace?: (e: LayoutTraceEvent) => void;
}

export interface LayoutTraceEvent {
  /** Glyph-Schlüssel ("" = Platzhalter für fehlende Glyphe) */
  key: string;
  /** gewählte Varianten-ID ("" = Platzhalter) */
  variantId: string;
  page: number;
  x: number;
  /** Grundlinie am Glyph-Ursprung inkl. Drift und Jitter */
  baselineY: number;
  /** Grundlinie der Schreibzeile (Papierlinie/Raster) vor Drift und Jitter */
  rowBaselineY: number;
  /** Herkunft: Fließtext, Formel oder schriftliches Rechnen */
  source?: "text" | "math" | "arithmetic";
  /** Tinten-Box der gesetzten Glyphe (mm, Seitenkoordinaten) */
  ink?: { x0: number; y0: number; x1: number; y1: number };
  /** Kästchen der Ziffer (nur schriftliches Rechnen) */
  cell?: { x: number; y: number; w: number; h: number };
}

/** Ergebnis von `layout()` (Spec 04 §1 `RenderOutput`). */
export interface LayoutResult {
  doc: import("@gng/ink-core").InkDocument;
  /** missing_glyph, word_too_long, overflow, unsupported_tex … mit Quell-Span */
  warnings: import("@gng/markup").Warning[];
  /** Quellbereiche, die nicht mehr aufs Ziel passten (nur Feld-Targets) */
  overflow: import("@gng/markup").SourceSpan[];
}
