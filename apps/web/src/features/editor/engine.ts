/**
 * Engine-Adapter des Editors: kapselt parse + layout (isomorph, im Browser) und die Demo-Bibliothek.
 * Reine Funktionen, DOM-frei und mit Bun testbar.
 */
import type { RenderParams } from "@gng/api-contract";
import type { EngineParams, ProfileMetrics } from "@gng/handwriting-engine";
import * as engineModule from "@gng/handwriting-engine";
import {
  createRng,
  type GlyphLibrary,
  type GlyphVariant,
  type InkDocument,
  type PageSize,
  type PaperSpec,
} from "@gng/ink-core";
import {
  type Block,
  findMathRegions,
  type Inline,
  type Document as MarkupAst,
  parse,
} from "@gng/markup";

export interface RenderInput {
  source: string;
  library: GlyphLibrary;
  paper: PaperSpec;
  size: PageSize;
  seed: number;
  pen: { color: string; widthMm: number };
  /** Stil-Regler des Profils; ohne Angabe gelten die Engine-Defaults (wie im Export, `renderInk`) */
  renderParams?: Pick<
    RenderParams,
    "neatness" | "slantDeg" | "fatigue" | "sizeScale" | "spacingScale"
  >;
}

/**
 * Gleiche Abbildung wie im Export (`buildEngineParams` in `apps/api/src/services/export-pipeline.ts`), damit
 * Vorschau und Datei übereinstimmen. Gemessene Profil-Metriken (`library.metrics.profile`, falls vorhanden)
 * dienen als Basis, die Stil-Regler des Profils haben Vorrang. Wortabstand-Regler: skaliert den gemessenen
 * bzw. den Standard-Abstand (1,1 · x-Höhe).
 */
export function toEngineParams(
  input: Pick<RenderInput, "library" | "pen" | "renderParams">,
): Partial<EngineParams> {
  const p = input.renderParams;
  const profile = (input.library.metrics as { profile?: ProfileMetrics }).profile;
  const measured = profile ? engineModule.profileMetricsToParams(profile) : {};
  // Strichbreite: Der Stift „mittel“ (0,5 mm) steht für die gemessene Breite des Profils.
  const penWidth =
    profile && input.pen.widthMm === 0.5 ? profile.meanStrokeWidthMm : input.pen.widthMm;
  const pen = { color: input.pen.color, widthMm: penWidth };
  if (!p) return profile ? { ...measured, pen } : { pen: input.pen };
  const xHeightMm = input.library.metrics.xHeightMm * p.sizeScale;
  const out: Partial<EngineParams> = {
    ...measured,
    neatness: p.neatness,
    slantDeg: p.slantDeg,
    fatigue: p.fatigue,
    xHeightMm,
    pen,
  };
  if (p.spacingScale !== 1 || measured.wordSpacingMm) {
    const base = measured.wordSpacingMm ?? { mean: 1.1 * xHeightMm, sigma: 0.2 * xHeightMm };
    out.wordSpacingMm = { mean: base.mean * p.spacingScale, sigma: base.sigma * p.spacingScale };
  }
  return out;
}

export interface RenderOutput {
  ink: InkDocument;
  /** Zeichen im Text ohne Glyphe in der Bibliothek (Reihenfolge des ersten Auftretens) */
  missing: string[];
  /** Hinweise zu nicht unterstützten LaTeX-Befehlen (REQ-MKP-012); die Stelle wird als Text gesetzt */
  texWarnings: string[];
  overflow: boolean;
  /** Gesamtzeit parse + layout in ms */
  renderMs: number;
  /** Zeit je Seite in ms */
  msPerPage: number;
}

// ---------------------------------------------------------------------------
// Fehlende Glyphen / Überlauf
// ---------------------------------------------------------------------------

function inlineText(inlines: Inline[]): string {
  let s = "";
  for (const i of inlines) {
    if (i.type === "text") s += i.text;
    else if (i.type === "break") s += "\n";
  }
  return s;
}

/** Alle Zeichen, die später als Handschrift erscheinen (ohne Mathe-TeX und reine Markup-Zeichen). */
export function visibleText(blocks: Block[]): string {
  let out = "";
  for (const b of blocks) {
    switch (b.type) {
      case "paragraph":
      case "heading":
        out += `${inlineText(b.inlines)}\n`;
        break;
      case "list":
        for (const it of b.items) out += `${b.ordered ? it.marker : ""}${inlineText(it.inlines)}\n`;
        break;
      case "task":
        out += `${b.label}\n${visibleText(b.blocks)}`;
        break;
      case "arithmetic":
        for (const r of b.rows) if (r.kind === "digits") out += r.cells.filter(Boolean).join("");
        out += "\n";
        break;
      default:
        break;
    }
  }
  return out;
}

/** Zeichen des Textes, für die die Bibliothek keine Glyphe hat. */
export function findMissingChars(ast: Pick<MarkupAst, "blocks">, library: GlyphLibrary): string[] {
  const keys = new Set(library.glyphs.map((g) => g.key));
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const ch of visibleText(ast.blocks)) {
    if (/\s/u.test(ch) || /\p{Cc}/u.test(ch) || seen.has(ch)) continue;
    seen.add(ch);
    if (!keys.has(ch)) missing.push(ch);
  }
  return missing;
}

/** Text läuft über die Seite: Parser-/Engine-Warnung oder Striche außerhalb der Seite. */
export function detectOverflow(ast: Pick<MarkupAst, "warnings">, ink: InkDocument): boolean {
  if (ast.warnings.some((w) => w.code === "overflow")) return true;
  for (const page of ink.pages) {
    for (const s of page.strokes) {
      for (const p of s.points) {
        if (p.y > page.heightMm + 0.5 || p.x > page.widthMm + 0.5) return true;
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Rendern
// ---------------------------------------------------------------------------

/**
 * Lädt die Mathe-Unterstützung der Engine (MathJax, eigener Chunk), sobald der Text Formeln enthält.
 * Vor `renderPreview` aufrufen; sonst setzt `layout()` Formeln als Text (Warnung `unsupported_tex`).
 * `$…$`, `$$…$$` und Alltagsnotation brauchen sie, `rechnen`-Blöcke nicht. Ladefehler werden verschluckt:
 * die Vorschau läuft dann mit dem Text-Rückfall der Engine und zeigt dessen Warnung.
 */
export async function ensureMathSupport(source: string): Promise<void> {
  if (engineModule.isMathSupportLoaded()) return;
  if (!findMathRegions(source).some((r) => r.kind !== "rechnen")) return;
  try {
    await engineModule.loadMathSupport();
  } catch (e) {
    // Der Text-Rückfall der Engine greift; Ursache in der Konsole festhalten (z. B. Chunk nicht erreichbar).
    console.warn("Mathe-Unterstützung konnte nicht geladen werden", e);
  }
}

export function renderPreview(input: RenderInput): RenderOutput {
  const t0 = performance.now();
  const ast = parse(input.source);
  const result = engineModule.layout(
    ast,
    { kind: "paper", paper: input.paper, size: input.size },
    input.library,
    toEngineParams(input),
    input.seed,
  );
  const renderMs = performance.now() - t0;
  // layout() liefert ein LayoutResult { doc, warnings, overflow }; ältere Stubs lieferten direkt das InkDocument.
  const ink: InkDocument = "doc" in result ? result.doc : (result as unknown as InkDocument);
  const engineOverflow = "overflow" in result && result.overflow.length > 0;
  const warnings = "warnings" in result ? result.warnings : [];
  // Mathe-Zeichen (Bruchstrich, √, Operatoren …) kennt nur das Layout: dessen Warnungen ergänzen die Textprüfung.
  const missing = findMissingChars(ast, input.library);
  for (const w of warnings) {
    if (w.code !== "missing_glyph" || !w.span) continue;
    const ch = ast.source.slice(w.span.start, w.span.end).trim();
    if ([...ch].length === 1 && !missing.includes(ch)) missing.push(ch);
  }
  return {
    ink,
    missing,
    texWarnings: [
      ...new Set([
        ...ast.warnings.filter((w) => w.code === "unsupported_tex").map((w) => w.message),
        ...warnings.filter((w) => w.code === "unsupported_tex").map((w) => w.message),
      ]),
    ],
    overflow: engineOverflow || detectOverflow(ast, ink),
    renderMs,
    msPerPage: renderMs / Math.max(1, ink.pages.length),
  };
}

// ---------------------------------------------------------------------------
// Demo-Bibliothek
// ---------------------------------------------------------------------------

const DEMO_CHARS =
  "abcdefghijklmnopqrstuvwxyzäöüßABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜ0123456789.,:;!?-+=()/·%'\"„“*<>#";
const ASCENDERS = new Set([..."bdfhklt0123456789"]);
const DESCENDERS = new Set([..."gjpqy"]);

/** Deterministische UUID-förmige ID (Demo). */
function demoUuid(seed: number, n: number): string {
  const rng = createRng((seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0);
  const hex = (len: number) => Array.from({ length: len }, () => rng.int(16).toString(16)).join("");
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
}

function demoVariant(ch: string, seed: number, idx: number): GlyphVariant {
  const rng = createRng((seed + ch.codePointAt(0)! * 7919 + idx * 104729) >>> 0);
  const upper = ch !== ch.toLowerCase() || /\d/.test(ch);
  const top = ASCENDERS.has(ch) || upper ? -1.9 : -1;
  const bottom = DESCENDERS.has(ch) ? 0.8 : 0;
  const pts: { x: number; y: number; t: number }[] = [];
  const push = (x: number, y: number) => pts.push({ x, y, t: pts.length * 8 });
  let advance = 0.9;
  if (/[.,:;'"„“]/.test(ch)) {
    advance = 0.4;
    const y = ch === "," ? -0.1 : ch === ":" || ch === ";" ? -0.4 : ch === "." ? -0.05 : -1.6;
    push(0.15, y);
    push(0.18 + rng.range(0, 0.05), y + 0.15);
  } else if (/[-+=*<>/%·#()!?]/.test(ch)) {
    advance = 0.7;
    push(0.05, -0.5 + rng.range(-0.05, 0.05));
    push(0.6, -0.5 + rng.range(-0.05, 0.05));
    if ("+=*".includes(ch)) {
      push(0.33, -0.15);
      push(0.33, -0.85);
    }
  } else {
    // Buchstabe/Ziffer: Oval plus (optional) Stamm
    const cx = 0.4;
    const cy = top / 2 + (bottom > 0 ? 0 : 0);
    const rx = 0.3 + rng.range(0, 0.06);
    const ry = Math.abs(top) / 2.6;
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * Math.PI * 2 + Math.PI * 0.3;
      push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry + (k === 0 ? 0 : rng.range(-0.02, 0.02)));
    }
    if (ASCENDERS.has(ch) || DESCENDERS.has(ch) || upper) {
      push(cx + rx, top);
      push(cx + rx, bottom);
    }
  }
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    id: demoUuid(seed, (ch.codePointAt(0) ?? 0) * 8 + idx),
    strokes: [{ points: pts }],
    advance,
    entry: null,
    exit: null,
    bbox: { x: minX, y: minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY },
  };
}

/** Lokale Demo-Bibliothek (synthetische Linienzüge, KEINE echte Handschrift). Deterministisch je Seed. */
export function createLocalDemoLibrary(seed = 1): GlyphLibrary {
  return {
    id: demoUuid(seed, 99999),
    profileId: demoUuid(seed, 99998),
    version: 1,
    engineVersion: "demo",
    contentHash: `demo-${seed}`,
    metrics: {
      xHeightMm: 4,
      ascenderRatio: 1.9,
      descenderRatio: 0.8,
      meanSlantDeg: 0,
      meanStrokeWidthMm: 0.5,
    },
    glyphs: [...DEMO_CHARS].map((ch) => ({
      key: ch,
      kind: "char" as const,
      variants: [demoVariant(ch, seed, 0), demoVariant(ch, seed, 1)],
    })),
  };
}

/** Bevorzugt `createDemoLibrary` der Engine (sobald vorhanden), sonst die lokale Demo. */
export function getDemoLibrary(seed = 1): GlyphLibrary {
  const fn = (engineModule as unknown as Record<string, unknown>).createDemoLibrary;
  if (typeof fn === "function") {
    try {
      const lib = (fn as (s: number) => GlyphLibrary)(seed);
      if (lib?.glyphs?.length) return lib;
    } catch (e) {
      // Fallback unten
    }
  }
  return createLocalDemoLibrary(seed);
}
