/**
 * Vorschau der Feldtexte (REQ-PAP-031/034): `layout({kind:"fields"})` der Engine (ab 0.3.0) im Browser.
 * `FieldBox.xHeightMm` kommt aus `fieldOptions`; Überlauf je Feld liefert `fieldOverflows`, die Vorschläge
 * „kleiner schreiben“ und „Feld vergrößern“ kommen aus `fitFieldXHeight` / `estimateFieldSize`.
 */
import type {
  DocumentLayout,
  Field,
  FieldOptionsMap,
  RectMm,
  RenderParams,
} from "@gng/api-contract";
import type { EngineParams, FieldBox, FieldLayoutOverflow } from "@gng/handwriting-engine";
import * as engineModule from "@gng/handwriting-engine";
import type { GlyphLibrary, InkDocument, PageSize } from "@gng/ink-core";
import { parse } from "@gng/markup";
import { findMissingChars } from "../editor/engine.ts";
import { clamp } from "./rect-util.ts";

export interface FieldRenderInput {
  /** Sichtbare Felder in Lesereihenfolge */
  fields: readonly Field[];
  texts: Readonly<Record<string, string>>;
  options: FieldOptionsMap;
  library: GlyphLibrary;
  pageSize: PageSize;
  seed: number;
  pen: { color: string; widthMm: number };
  layout?: DocumentLayout;
  renderParams?: Pick<
    RenderParams,
    "neatness" | "slantDeg" | "fatigue" | "sizeScale" | "spacingScale"
  >;
}

export interface FieldRenderOutput {
  ink: InkDocument;
  /** Feld-ID → Überlauf (nur Felder, bei denen der Text nicht passt) */
  overflows: Record<
    string,
    { overflowChars: number; canShrink: boolean; spans: { start: number; end: number }[] }
  >;
  missing: string[];
  renderMs: number;
}

const toBox = (f: Field, order: number, text: string, options: FieldOptionsMap): FieldBox => {
  const xh = options[f.id]?.xHeightMm;
  return {
    id: f.id,
    pageIndex: f.pageIndex,
    kind: f.kind,
    rect: f.rect,
    linePitchMm: f.linePitchMm,
    order,
    text,
    ...(xh !== undefined && { xHeightMm: xh }),
  };
};

function engineParams(input: FieldRenderInput): Partial<EngineParams> {
  return engineModule.resolveLayoutOptions({
    library: input.library,
    profileStyle: input.renderParams ?? null,
    documentLayout: input.layout ?? null,
    paper: { kind: "blank" },
    size: input.pageSize,
    pen: input.pen,
  }).params;
}

/** Überlauf je Feld aus `fieldOverflows` des Engine-Ergebnisses. */
export function overflowMap(
  list: readonly (Pick<FieldLayoutOverflow, "fieldId" | "overflowChars" | "canShrink"> & {
    spans?: readonly { start: number; end: number }[];
  })[],
): FieldRenderOutput["overflows"] {
  const out: FieldRenderOutput["overflows"] = {};
  for (const o of list)
    out[o.fieldId] = {
      overflowChars: o.overflowChars,
      canShrink: o.canShrink,
      spans: (o.spans ?? []).map((s) => ({ start: s.start, end: s.end })),
    };
  return out;
}

export function renderFields(input: FieldRenderInput): FieldRenderOutput {
  const t0 = performance.now();
  const boxes = input.fields.map((f, i) => toBox(f, i, input.texts[f.id] ?? "", input.options));
  const result = engineModule.layout(
    parse(""),
    { kind: "fields", fields: boxes, pageSize: input.pageSize },
    input.library,
    engineParams(input),
    input.seed,
  );
  const all = input.fields.map((f) => input.texts[f.id] ?? "").join("\n");
  return {
    ink: result.doc,
    overflows: overflowMap(result.fieldOverflows ?? []),
    missing: findMissingChars(parse(all), input.library),
    renderMs: performance.now() - t0,
  };
}

/** „Kleiner schreiben“: größte passende x-Höhe (≥ 2,2 mm) oder `null`. */
export function suggestShrink(input: FieldRenderInput, field: Field): number | null {
  const box = toBox(field, 0, input.texts[field.id] ?? "", input.options);
  if (!box.text) return null;
  return engineModule.fitFieldXHeight(box, input.library, engineParams(input), input.seed);
}

/** „Feld vergrößern“: Rechteck, in dem der Text bei gleicher x-Höhe passt (auf die Seite begrenzt). */
export function suggestEnlarged(
  input: FieldRenderInput,
  field: Field,
  pageW: number,
  pageH: number,
): { rect: RectMm; fits: boolean } | null {
  const box = toBox(field, 0, input.texts[field.id] ?? "", input.options);
  const est = engineModule.estimateFieldSize(box, input.library, engineParams(input), input.seed);
  if (!est) return null;
  const r = field.rect;
  const w = clamp(Math.max(est.widthMm, r.w), r.w, pageW - r.x);
  const h = clamp(Math.max(est.heightMm, r.h), r.h, pageH - r.y);
  return {
    rect: { x: r.x, y: r.y, w, h },
    fits: est.fits && w >= est.widthMm && h >= est.heightMm,
  };
}
