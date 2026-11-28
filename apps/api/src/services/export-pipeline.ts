/**
 * Export-Pipeline (Spec 06 §2, ADR-0006/0008): Engine rendert neu (gleicher Seed, gleiche Bibliothek),
 * Hintergründe als PDF, `.goodnotes` schreiben und validieren, sonst PDF-Fallback mit `fallback_reason`.
 * Reine Funktion ohne DB/S3, dadurch ohne Docker testbar. Der Worker ruft sie auf.
 */
import { createHash } from "node:crypto";
import type {
  DocumentLayout,
  ExportWarning,
  FieldOptionsMap,
  FieldOverflow,
} from "@gng/api-contract";
import {
  exportFilename,
  inkDocumentToGoodnotes,
  pageBackgrounds,
  resolveBackgrounds,
  SCHEMA_VERSION,
} from "@gng/goodnotes";
import {
  type EngineParams,
  type FieldBox,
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
  /** Arbeitsblatt-Modus: Feld-Boxen (`pageIndex` = Position im Dokument), Texte und Optionen je Feld-ID */
  fields?: FieldBox[];
  fieldTexts?: Record<string, string>;
  fieldOptions?: FieldOptionsMap | Record<string, { xHeightMm?: number }>;
  /** Lädt das normalisierte Arbeitsblatt-PDF (entschlüsselt); Pflicht bei Arbeitsblatt-Seiten */
  loadWorksheet?: (worksheetId: string) => Promise<{ pdf: Uint8Array; pageCount: number }>;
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
  /** Überlauf je Arbeitsblatt-Feld (leer bei Papier-Dokumenten) */
  fieldOverflows: FieldOverflow[];
  layoutNotes: { ignored: LayoutFieldPath[]; adjusted: LayoutFieldPath[] };
}

/** Deterministische UUID aus Seed und Index (für angehängte leere Seiten). */
function seededUuid(seed: number, n: number): string {
  const h = createHash("sha1").update(`gng:${seed}:${n}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const WARNING_CODE: Record<string, ExportWarning["code"]> = {
  unsupported_tex: "math_unsupported",
  math_unsupported: "math_unsupported",
  missing_glyph: "missing_glyph",
  overflow: "overflow",
  word_too_long: "overflow",
  fallback_font: "fallback_font",
  field_overflow: "field_overflow",
  unknown_field: "unknown_field",
};
const FIELD_PREFIX = /^Feld ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):/i;

/**
 * Layout-Warnungen auf die Codes des Export-Vertrags abbilden (andere Layout-Codes entfallen, höchstens 50).
 * Warnungen mit Feld-Präfix („Feld <id>: …“) bekommen `fieldId` und, wenn bekannt, `pageIndex` des Feldes.
 */
export function toExportWarnings(
  warnings: readonly { code: string; message: string; fieldId?: string; pageIndex?: number }[],
  fieldPage: ReadonlyMap<string, number> = new Map(),
): ExportWarning[] {
  const out: ExportWarning[] = [];
  for (const w of warnings) {
    const code = WARNING_CODE[w.code];
    if (!code) continue;
    const fieldId = w.fieldId ?? FIELD_PREFIX.exec(w.message)?.[1] ?? null;
    const pageIndex = w.pageIndex ?? (fieldId ? (fieldPage.get(fieldId) ?? null) : null);
    out.push({
      code,
      message: w.message.slice(0, 300),
      pageIndex,
      ...(fieldId && { fieldId }),
    });
    if (out.length >= 50) break;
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

type PaperSpecLike = Parameters<typeof resolveLayoutOptions>[0]["paper"];

type Rendered = {
  ink: InkDocument;
  warnings: LayoutResult["warnings"];
  /** Layout-Felder ohne Wirkung auf dem Papier bzw. angepasste Felder (nur Job-Ausgabe, kein Vertrag) */
  layoutNotes: { ignored: LayoutFieldPath[]; adjusted: LayoutFieldPath[] };
  overflow: LayoutResult["overflow"];
  fieldOverflows: FieldOverflow[];
  /** Zusätzliche Hinweise der Pipeline (z. B. Text für unbekannte Felder) */
  extraWarnings: ExportWarning[];
};

/** Überlauf je Feld aus dem Layout-Ergebnis (strukturiert, falls die Engine es liefert; sonst aus den Warnungen). */
function fieldOverflowsOf(
  result: LayoutResult,
  fieldPage: ReadonlyMap<string, number>,
): FieldOverflow[] {
  const structured = (result as unknown as { fieldOverflows?: FieldOverflow[] }).fieldOverflows;
  if (structured)
    return structured.map((o) => ({
      fieldId: o.fieldId,
      pageIndex: o.pageIndex,
      overflowChars: o.overflowChars,
      canShrink: o.canShrink,
    }));
  const out: FieldOverflow[] = [];
  const seen = new Set<string>();
  for (const w of result.warnings) {
    if (w.code !== "overflow") continue;
    const id = FIELD_PREFIX.exec(w.message)?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ fieldId: id, pageIndex: fieldPage.get(id) ?? 0, overflowChars: 1, canShrink: true });
  }
  return out;
}

/** Schritt 1: Engine rendert das Dokument neu und legt die Seiten des Dokuments darüber. */
export async function renderInk(input: ExportInput): Promise<Rendered> {
  const first = input.pages[0];
  if (!first) throw new Error("Dokument ohne Seiten");
  const isWs = (p: ExportPageInput) => p.background.kind === "worksheet";
  const hasWorksheet = input.pages.some(isWs);
  const firstPaperPage = input.pages.find((p) => !isWs(p));
  const firstPaperBg = firstPaperPage?.background;
  const paper: PaperSpecLike =
    firstPaperBg?.kind === "paper" ? firstPaperBg.paper : { kind: "blank" };

  // Wie die Vorschau: Mathe-Unterstützung (MathJax) vor dem Layout laden, sonst wird TeX als Text gesetzt.
  await loadMathSupport();
  const resolveFor = (size: PageSize, p: PaperSpecLike) =>
    resolveLayoutOptions({
      library: input.library,
      profileStyle: input.renderParams,
      documentLayout: input.layout,
      paper: p,
      size,
      pen: { color: input.pen.color, widthMm: PEN_WIDTH_MM[input.pen.width] },
    });

  const extraWarnings: ExportWarning[] = [];
  let fieldOverflows: FieldOverflow[] = [];
  const warnings: LayoutResult["warnings"] = [];
  const overflow: LayoutResult["overflow"] = [];
  const fieldStrokes = new Map<number, InkDocument["pages"][number]["strokes"]>();
  let paperInk: InkDocument | null = null;
  let layoutNotes: Rendered["layoutNotes"] = { ignored: [], adjusted: [] };

  if (hasWorksheet) {
    const fieldTexts = input.fieldTexts ?? {};
    const options = input.fieldOptions ?? {};
    const fields = input.fields ?? [];
    const known = new Set(fields.map((f) => f.id));
    const fieldPage = new Map(fields.map((f) => [f.id, f.pageIndex] as const));
    for (const id of Object.keys(fieldTexts))
      if (fieldTexts[id]?.trim() && !known.has(id))
        extraWarnings.push({
          code: "unknown_field",
          message:
            "Für ein Feld, das es nicht mehr gibt oder das abgelehnt wurde, steht noch Text.",
          pageIndex: null,
          fieldId: id,
        });
    const wsFirst = input.pages.find(isWs) ?? first;
    const boxes: FieldBox[] = fields.map((f) => {
      const x = options[f.id]?.xHeightMm;
      return {
        ...f,
        text: fieldTexts[f.id] ?? "",
        ...(x !== undefined && { xHeightMm: x }),
      } as FieldBox;
    });
    const resolved = resolveFor(wsFirst.format, { kind: "blank" });
    layoutNotes = { ignored: resolved.ignored, adjusted: resolved.adjusted };
    const res = layout(
      parse(""),
      {
        kind: "fields",
        fields: boxes,
        pageSize: wsFirst.format,
        pages: input.pages.map((p) => ({
          background: p.background,
          size: { widthMm: p.format.widthMm, heightMm: p.format.heightMm },
        })),
      },
      input.library,
      resolved.params,
      input.seed,
    );
    warnings.push(...res.warnings);
    overflow.push(...res.overflow);
    fieldOverflows = fieldOverflowsOf(res, fieldPage);
    res.doc.pages.forEach((pg, i) => {
      fieldStrokes.set(i, pg.strokes);
    });

    // Freier Text (`source`) läuft über die Zusatzseiten mit Papier.
    if (firstPaperPage && input.source.trim() !== "") {
      const r2 = resolveFor(firstPaperPage.format, paper);
      const out = layout(parse(input.source), r2.target, input.library, r2.params, input.seed);
      paperInk = out.doc;
      warnings.push(...out.warnings);
      overflow.push(...out.overflow);
    }
  } else {
    const resolved = resolveFor(first.format, paper);
    const result = layout(
      parse(input.source),
      resolved.target,
      input.library,
      resolved.params,
      input.seed,
    );
    paperInk = result.doc;
    warnings.push(...result.warnings);
    overflow.push(...result.overflow);
    layoutNotes = { ignored: resolved.ignored, adjusted: resolved.adjusted };
  }

  // Seiten des Dokuments (Format + Hintergrund) gewinnen; Striche stammen aus dem Layout.
  const paperPageCount = input.pages.filter((p) => !isWs(p)).length;
  const paperLaid = paperInk?.pages ?? [];
  const lastSpec = input.pages[input.pages.length - 1] ?? first;
  const pages: InkDocument["pages"] = [];
  let paperIdx = 0;
  const total = input.pages.length + Math.max(0, paperLaid.length - paperPageCount);
  for (let i = 0; i < total; i++) {
    const spec = input.pages[i] ?? lastSpec;
    let strokes: InkDocument["pages"][number]["strokes"] = [];
    let laidId: string | undefined;
    if (isWs(spec)) strokes = fieldStrokes.get(i) ?? [];
    else {
      const laid = paperLaid[paperIdx++];
      strokes = laid?.strokes ?? [];
      laidId = laid?.id;
    }
    pages.push({
      id: laidId ?? seededUuid(input.seed, i),
      widthMm: spec.format.widthMm,
      heightMm: spec.format.heightMm,
      background: spec.background,
      strokes,
    });
  }
  const base: InkDocument = paperInk ?? {
    formatVersion: 1,
    id: seededUuid(input.seed, -1),
    title: "",
    pen: { color: input.pen.color, widthMm: PEN_WIDTH_MM[input.pen.width] },
    provenance: {
      engineVersion: ENGINE_VERSION,
      libraryId: input.library.id,
      seed: input.seed,
      generatedAt: "1970-01-01T00:00:00.000Z",
    },
    pages: [],
  };
  return {
    ink: { ...base, title: input.title, pages },
    warnings,
    overflow,
    fieldOverflows,
    extraWarnings,
    layoutNotes,
  };
}

/** Pipeline inkl. Fallback-Entscheidung (Spec 06, REQ-EXP-051/063), nutzt den Adapter aus @gng/goodnotes. */
export async function runExport(input: ExportInput & { exportId: string }): Promise<ExportOutput> {
  const { ink, warnings, overflow, layoutNotes, fieldOverflows, extraWarnings } =
    await renderInk(input);
  const fieldPage = new Map((input.fields ?? []).map((f) => [f.id, f.pageIndex] as const));
  const exportWarnings = [
    // Pro überlaufendem Feld genau eine Warnung `field_overflow` (die allgemeine `overflow`-Meldung entfällt)
    ...toExportWarnings(warnings, fieldPage).filter(
      (w) =>
        !(
          w.code === "overflow" &&
          w.fieldId &&
          fieldOverflows.some((o) => o.fieldId === w.fieldId)
        ),
    ),
    ...extraWarnings,
    // Strukturierter Überlauf: je Feld genau eine Warnung `field_overflow` mit fieldId/pageIndex
    ...fieldOverflows.map(
      (o): ExportWarning => ({
        code: "field_overflow",
        message: `Der Text passt nicht ins Feld (${o.overflowChars} Zeichen zu viel).`,
        pageIndex: o.pageIndex,
        fieldId: o.fieldId,
      }),
    ),
  ].slice(0, 50);
  const writerProfile = `engine:${ENGINE_VERSION};gn-schema:${SCHEMA_VERSION}`;
  const backgrounds = await resolveBackgrounds(ink, { loadWorksheet: input.loadWorksheet });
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
        fieldOverflows,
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
    fieldOverflows,
    layoutNotes,
  };
}
