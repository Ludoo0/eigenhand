/**
 * Hilfen für Arbeitsblatt-Felder (Spec 04 §7.1, Spec 05 REQ-PAP-034): „kleiner schreiben“ und
 * „Feld vergrößern“. Alle Funktionen sind rein und deterministisch; sie setzen das Feld probeweise
 * mit denselben Regeln und demselben Seed wie `layout()` (Feld-Seed `deriveSeed(seed, "f" + id)`).
 */
import type { GlyphLibrary } from "@gng/ink-core";
import { dryRunField } from "./layout/fields.ts";
import {
  fieldNaturalPitch,
  fieldRows,
  fieldTargetXHeight,
  MIN_FIELD_X_HEIGHT_MM,
  metricsRatios,
} from "./layout/rows.ts";
import { type EngineParams, type FieldBox, resolveParams } from "./types.ts";

export { MIN_FIELD_X_HEIGHT_MM };

/** Obergrenze der Schätzung (mm): darüber gilt der Text als „passt nicht“. */
const MAX_ESTIMATE_MM = 1000;
const MAX_VERIFY_STEPS = 8;
const ceilTo = (v: number, step: number): number => Math.ceil(v / step - 1e-9) * step;

/**
 * Tatsächliche x-Höhe des Feldes in mm (nach Override, Dokument/Profil und Feldhöhe);
 * null = Feld zu klein (< 2,2 mm).
 */
export function fieldXHeightMm(
  field: FieldBox,
  library: GlyphLibrary,
  params: Partial<EngineParams>,
): number | null {
  return fieldRows(field, library, resolveParams(params))?.[0]?.xHeight ?? null;
}

/** true, wenn der ganze Feldtext ins Feld passt (leerer Text passt immer). */
export function fieldFits(
  field: FieldBox,
  library: GlyphLibrary,
  params: Partial<EngineParams>,
  seed: number,
): boolean {
  if (!field.text) return true;
  return dryRunField(field, library, resolveParams(params), seed).spans.length === 0;
}

/**
 * „Kleiner schreiben“: größte x-Höhe (Raster 0,1 mm) zwischen 2,2 mm und der jetzigen x-Höhe, bei der
 * der Text passt. Passt er schon, kommt die jetzige x-Höhe zurück; null = passt auch mit 2,2 mm nicht.
 * Ergebnis gehört nach `fieldOptions[fieldId].xHeightMm` bzw. `FieldBox.xHeightMm`.
 */
export function fitFieldXHeight(
  field: FieldBox,
  library: GlyphLibrary,
  params: Partial<EngineParams>,
  seed: number,
): number | null {
  const p = resolveParams(params);
  const fits = (xh: number) =>
    dryRunField({ ...field, xHeightMm: xh }, library, p, seed).spans.length === 0;
  const current = fieldRows(field, library, p)?.[0]?.xHeight ?? null;
  if (!field.text) return current;
  if (current !== null && dryRunField(field, library, p, seed).spans.length === 0) return current;
  if (!fits(MIN_FIELD_X_HEIGHT_MM)) return null;
  // Binärsuche in 0,1-mm-Schritten über (2,2; current)
  const hiMm = current ?? fieldTargetXHeight(field, library, p);
  let lo = Math.round(MIN_FIELD_X_HEIGHT_MM * 10);
  let hi = Math.floor(hiMm * 10 - 1e-6);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid / 10)) lo = mid;
    else hi = mid - 1;
  }
  return lo / 10;
}

/** Ergebnis von `estimateFieldSize`. */
export interface FieldSizeEstimate {
  /** benötigte Breite (mm); bei `box`/`free`/`grid_area` die jetzige Breite */
  widthMm: number;
  /** benötigte Höhe (mm); bei `line`/`gap` die jetzige Höhe (mind. 5,5 mm für 2,2 mm x-Höhe) */
  heightMm: number;
  /** x-Höhe, mit der geschätzt wurde (mm) */
  xHeightMm: number;
  /**
   * true: Mit `widthMm` × `heightMm` passt der Text (nachgeprüft). false: passt auch dann nicht,
   * z. B. mehrere Absätze in einem `line`-Feld oder mehr als 1 m Text.
   */
  fits: boolean;
}

/**
 * „Feld vergrößern“: schätzt die nötige Größe, damit der Feldtext bei gleicher x-Höhe passt
 * (x-Höhe = Feld-Override, sonst Dokument/Profil). `line`/`gap` wachsen in die Breite (eine Zeile),
 * alle anderen Arten in die Höhe (Breite bleibt; Raster-Felder auf ganze Rasterzeilen).
 * Die Schätzung wird mit `layout()`-Regeln nachgeprüft und notfalls schrittweise erhöht.
 * null = Feld ohne Text.
 */
export function estimateFieldSize(
  field: FieldBox,
  library: GlyphLibrary,
  params: Partial<EngineParams>,
  seed: number,
): FieldSizeEstimate | null {
  if (!field.text) return null;
  const p = resolveParams(params);
  const { x, y, w, h } = field.rect;
  const t = fieldTargetXHeight(field, library, p);
  const fitsWith = (rect: FieldBox["rect"]) =>
    dryRunField({ ...field, rect }, library, p, seed).spans.length === 0;

  if (field.kind === "line" || field.kind === "gap") {
    // Höhe nur so weit anheben, dass die x-Höhe ≥ 2,2 mm wird
    const minH = MIN_FIELD_X_HEIGHT_MM / 0.4;
    const height = Math.max(h, minH);
    const wide = { x, y, w: MAX_ESTIMATE_MM, h: height };
    const run = dryRunField({ ...field, rect: wide }, library, p, seed);
    const xh = run.rows?.[0]?.xHeight ?? t;
    let maxX = x;
    for (const page of run.ctx.pages)
      for (const s of page ?? []) for (const v of s.xs) if (v > maxX) maxX = v;
    let width = Math.max(w, ceilTo(maxX - x + 2 + p.pen.widthMm, 0.5));
    let fits = run.spans.length === 0;
    if (fits) {
      for (let i = 0; i < MAX_VERIFY_STEPS && !fitsWith({ x, y, w: width, h: height }); i++)
        width = ceilTo(width * 1.05 + 1, 0.5);
      fits = fitsWith({ x, y, w: width, h: height });
    }
    return { widthMm: width, heightMm: height, xHeightMm: xh, fits };
  }

  const tall = { x, y, w, h: MAX_ESTIMATE_MM };
  const run = dryRunField({ ...field, rect: tall }, library, p, seed);
  const rows = run.rows;
  const xh = rows?.[0]?.xHeight ?? t;
  const lp = field.linePitchMm && field.linePitchMm > 0 ? field.linePitchMm : null;
  const step = lp !== null ? (rows?.[0]?.pitch ?? lp) : fieldNaturalPitch(xh);
  if (!rows || run.spans.length > 0)
    return { widthMm: w, heightMm: MAX_ESTIMATE_MM, xHeightMm: xh, fits: false };
  const last = run.lastRow ?? rows[0];
  const { desc } = metricsRatios(library);
  let height =
    last === undefined
      ? h
      : lp !== null
        ? ceilTo(last.baselineY - y, lp)
        : ceilTo(last.baselineY - y + desc * xh + 0.2, 0.5);
  height = Math.max(h, height);
  for (let i = 0; i < MAX_VERIFY_STEPS && !fitsWith({ x, y, w, h: height }); i++)
    height = lp !== null ? height + lp : ceilTo(height + step / 2, 0.5);
  return { widthMm: w, heightMm: height, xHeightMm: xh, fits: fitsWith({ x, y, w, h: height }) };
}
