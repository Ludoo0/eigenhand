/**
 * Export-Pipeline (Spec 06 §2, ADR-0006/0008): Engine rendert neu (gleicher Seed, gleiche Bibliothek),
 * Hintergründe als PDF, `.goodnotes` schreiben und validieren, sonst PDF-Fallback mit `fallback_reason`.
 * Reine Funktion ohne DB/S3, dadurch ohne Docker testbar. Der Worker ruft sie auf.
 */
import { createHash } from "node:crypto";
import {
  exportFilename,
  inkDocumentToGoodnotes,
  pageBackgrounds,
  resolveBackgrounds,
  SCHEMA_VERSION,
} from "@gng/goodnotes";
import { type LayoutResult, layout } from "@gng/handwriting-engine";
import type { GlyphLibrary, InkDocument, PageBackground, PageSize } from "@gng/ink-core";
import { parse } from "@gng/markup";
import { renderInkPdf } from "@gng/pdf-export";
import { ENGINE_VERSION } from "./engine.ts";

export const PEN_WIDTH_MM = { fine: 0.3, medium: 0.5, bold: 0.8 } as const;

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
  overflow: LayoutResult["overflow"];
}

/** Deterministische UUID aus Seed und Index (für angehängte leere Seiten). */
function seededUuid(seed: number, n: number): string {
  const h = createHash("sha1").update(`gng:${seed}:${n}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Schritt 1: Engine rendert das Dokument neu und legt die Seiten des Dokuments darüber. */
export function renderInk(input: ExportInput): {
  ink: InkDocument;
  warnings: LayoutResult["warnings"];
  overflow: LayoutResult["overflow"];
} {
  const first = input.pages[0];
  if (!first) throw new Error("Dokument ohne Seiten");
  for (const p of input.pages)
    if (p.background.kind !== "paper")
      throw new Error("Arbeitsblatt-Hintergründe werden erst ab Phase 2 exportiert");
  const firstBg = first.background;
  const paper = firstBg.kind === "paper" ? firstBg.paper : { kind: "blank" as const };

  const p = input.renderParams;
  const result = layout(
    parse(input.source),
    { kind: "paper", paper, size: first.format },
    input.library,
    {
      neatness: p.neatness,
      slantDeg: p.slantDeg,
      fatigue: p.fatigue,
      xHeightMm: input.library.metrics.xHeightMm * p.sizeScale,
      pen: { color: input.pen.color, widthMm: PEN_WIDTH_MM[input.pen.width] },
    },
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
  };
}

/** Pipeline inkl. Fallback-Entscheidung (Spec 06, REQ-EXP-051/063), nutzt den Adapter aus @gng/goodnotes. */
export async function runExport(input: ExportInput & { exportId: string }): Promise<ExportOutput> {
  const { ink, warnings, overflow } = renderInk(input);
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
        overflow,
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
    overflow,
  };
}
