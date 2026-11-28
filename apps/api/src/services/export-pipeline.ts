/**
 * Export-Pipeline (Spec 06 §2, ADR-0006/0008): Engine rendert neu (gleicher Seed, gleiche Bibliothek),
 * Hintergründe als PDF, `.goodnotes` schreiben und validieren, sonst PDF-Fallback mit `fallback_reason`.
 * Reine Funktion ohne DB/S3, dadurch ohne Docker testbar. Der Worker ruft sie auf.
 */
import { createHash } from "node:crypto";
import type { DocumentLayout, ExportWarning } from "@gng/api-contract";
import {
  exportFilename,
  inkDocumentToGoodnotes,
  pageBackgrounds,
  resolveBackgrounds,
  SCHEMA_VERSION,
} from "@gng/goodnotes";
import {
  type EngineParams,
  type LayoutFieldPath,
  type LayoutResult,
  layout,
  loadMathSupport,
  type ProfileMetrics,
  profileMetricsToParams,
  resolveLayoutOptions,
} from "@gng/handwriting-engine";
import type { GlyphLibrary, InkDocument, PageBackground, PageSize } from "@gng/ink-core";
import { parse } from "@gng/markup";
import { renderInkPdf } from "@gng/pdf-export";
import { ENGINE_VERSION } from "./engine.ts";

export const PEN_WIDTH_MM = { fine: 0.35, medium: 0.5, bold: 0.8 } as const;

export interface ExportPageInput {
  format: PageSize;
  background: PageBackground;
}

export interface ExportInput {
  title: string;
  source: string;
  seed: number;
  pen: { color: string; width: keyof typeof PEN_WIDTH_MM };
  renderParams: {
    neatness: number;
    sizeScale: number;
    slantDeg: number;
    spacingScale: number;
    fatigue: number;
  };
  /** Layout des Dokuments (Snapshot); leer = Profil-/Engine-Standard */
  layout?: DocumentLayout;
  pages: ExportPageInput[];
  library: GlyphLibrary;
  requestedFormat: "goodnotes" | "pdf";
  /** Kill-Switch GOODNOTES_EXPORT_ENABLED (REQ-EXP-051) */
  goodnotesEnabled: boolean;
}

export interface ExportOutput {
  bytes: Uint8Array;
  format: "goodnotes" | "pdf";
  fallbackReason: string | null;
  writerProfile: string;
  contentType: string;
  extension: "goodnotes" | "pdf";
  filename: string;
  /** Layout-Warnungen (missing_glyph, overflow …) und nicht passende Quellbereiche */
  warnings: LayoutResult["warnings"];
  /** Dieselben Warnungen im Vertragsformat (`unsupported_tex` → `math_unsupported`) */
  exportWarnings: ExportWarning[];
  overflow: LayoutResult["overflow"];
  layoutNotes: { ignored: LayoutFieldPath[]; adjusted: LayoutFieldPath[] };
}

/** Deterministische UUID aus Seed und Index (für angehängte leere Seiten). */
function seededUuid(seed: number, n: number): string {
  const h = createHash("sha1").update(`gng:${seed}:${n}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Layout-Warnungen auf die Codes des Export-Vertrags abbilden (andere Layout-Codes entfallen). */
export function toExportWarnings(warnings: LayoutResult["warnings"]): ExportWarning[] {
  const map: Record<string, ExportWarning["code"]> = {
    unsupported_tex: "math_unsupported",
    missing_glyph: "missing_glyph",
    overflow: "overflow",
  };
  const out: ExportWarning[] = [];
  for (const w of warnings) {
    const code = map[w.code];
    if (code) out.push({ code, message: w.message.slice(0, 300), pageIndex: null });
  }
  return out;
}

/** Profil-Metriken der Bibliothek (Kontrollsätze), falls vorhanden; Bestandsbibliotheken haben keine. */
export function profileMetricsOf(library: GlyphLibrary): ProfileMetrics | undefined {
  return (library.metrics as { profile?: ProfileMetrics }).profile;
}

/**
 * Engine-Parameter aus Profil-Reglern und gemessenen Metriken. Gleiche Abbildung wie die Vorschau
 * (`apps/web/src/features/editor/engine.ts`). Regler des Profils haben Vorrang vor Metriken; der
 * Wortabstand-Regler (`spacingScale`) skaliert den gemessenen bzw. den Standard-Abstand (1,1 · x-Höhe).
 */
export function buildEngineParams(
  input: Pick<ExportInput, "library" | "pen" | "renderParams">,
): Partial<EngineParams> {
  const p = input.renderParams;
  const profile = profileMetricsOf(input.library);
  const measured = profile ? profileMetricsToParams(profile) : {};
  const xHeightMm = input.library.metrics.xHeightMm * p.sizeScale;
  let penWidth: number = PEN_WIDTH_MM[input.pen.width];
  // „mittel“ entspricht der gemessenen Strichbreite des Profils, wenn vorhanden
  if (input.pen.width === "medium" && profile) penWidth = profile.meanStrokeWidthMm;
  const out: Partial<EngineParams> = {
    ...measured,
    neatness: p.neatness,
    slantDeg: p.slantDeg,
    fatigue: p.fatigue,
    xHeightMm,
    pen: { color: input.pen.color, widthMm: penWidth },
  };
  if (p.spacingScale !== 1 || measured.wordSpacingMm) {
    const base = measured.wordSpacingMm ?? { mean: 1.1 * xHeightMm, sigma: 0.2 * xHeightMm };
    out.wordSpacingMm = { mean: base.mean * p.spacingScale, sigma: base.sigma * p.spacingScale };
  }
  return out;
}

/** Schritt 1: Engine rendert das Dokument neu und legt die Seiten des Dokuments darüber. */
export async function renderInk(input: ExportInput): Promise<{
  ink: InkDocument;
  warnings: LayoutResult["warnings"];
  /** Layout-Felder ohne Wirkung auf dem Papier bzw. angepasste Felder (nur Job-Ausgabe, kein Vertrag) */
  layoutNotes: { ignored: LayoutFieldPath[]; adjusted: LayoutFieldPath[] };
  overflow: LayoutResult["overflow"];
}> {
  const first = input.pages[0];
  if (!first) throw new Error("Dokument ohne Seiten");
  for (const p of input.pages)
    if (p.background.kind !== "paper")
      throw new Error("Arbeitsblatt-Hintergründe werden erst ab Phase 2 exportiert");
  const firstBg = first.background;
  const paper = firstBg.kind === "paper" ? firstBg.paper : { kind: "blank" as const };

  // Wie die Vorschau: Mathe-Unterstützung (MathJax) vor dem Layout laden, sonst wird TeX als Text gesetzt.
  await loadMathSupport();
  const resolved = resolveLayoutOptions({
    library: input.library,
    profileStyle: input.renderParams,
    documentLayout: input.layout,
    paper,
    size: first.format,
    pen: { color: input.pen.color, widthMm: PEN_WIDTH_MM[input.pen.width] },
  });
  const result = layout(
    parse(input.source),
    resolved.target,
    input.library,
    resolved.params,
    input.seed,
  );
  const ink = result.doc;

  // Seiten des Dokuments (Format + Hintergrund) gewinnen; Striche stammen aus dem Layout.
  const count = Math.max(ink.pages.length, input.pages.length);
  const pages: InkDocument["pages"] = [];
  for (let i = 0; i < count; i++) {
    const spec = input.pages[i] ?? input.pages[input.pages.length - 1] ?? first;
    const laid = ink.pages[i];
    pages.push({
      id: laid?.id ?? seededUuid(input.seed, i),
      widthMm: spec.format.widthMm,
      heightMm: spec.format.heightMm,
      background: spec.background,
      strokes: laid?.strokes ?? [],
    });
  }
  return {
    ink: { ...ink, title: input.title, pages },
    warnings: result.warnings,
    overflow: result.overflow,
    layoutNotes: { ignored: resolved.ignored, adjusted: resolved.adjusted },
  };
}

/** Pipeline inkl. Fallback-Entscheidung (Spec 06, REQ-EXP-051/063), nutzt den Adapter aus @gng/goodnotes. */
export async function runExport(input: ExportInput & { exportId: string }): Promise<ExportOutput> {
  const { ink, warnings, overflow, layoutNotes } = await renderInk(input);
  const exportWarnings = toExportWarnings(warnings);
  const writerProfile = `engine:${ENGINE_VERSION};gn-schema:${SCHEMA_VERSION}`;
  const backgrounds = await resolveBackgrounds(ink);
  const date = new Date();
  let reason: string | null = null;
  let filename = exportFilename(ink.title, date, "pdf");

  if (input.requestedFormat === "goodnotes") {
    const r = inkDocumentToGoodnotes(ink, backgrounds, {
      enabled: input.goodnotesEnabled,
      exportId: input.exportId,
      // engine.generatedAt ist deterministisch (1970) und für das ZIP-Datum ungültig: echte Zeit nehmen.
      now: date.getTime(),
      date,
    });
    if (r.ok)
      return {
        bytes: r.bytes,
        format: "goodnotes",
        fallbackReason: null,
        writerProfile,
        contentType: "application/octet-stream",
        extension: "goodnotes",
        filename: r.filename,
        warnings,
        exportWarnings,
        overflow,
        layoutNotes,
      };
    reason = r.fallbackReason;
    filename = r.filename;
  }

  const bytes = await renderInkPdf(ink, { backgrounds: pageBackgrounds(ink, backgrounds) });
  return {
    bytes,
    format: "pdf",
    fallbackReason: reason,
    writerProfile,
    contentType: "application/pdf",
    extension: "pdf",
    filename,
    warnings,
    exportWarnings,
    overflow,
    layoutNotes,
  };
}
