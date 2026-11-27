/**
 * Glyphenbibliothek aus normalisierten Proben und Abdeckungsbericht (Spec 02 §4.6–7, §5, §6).
 */
import { type Glyph, type GlyphVariant, hashString, type Stroke } from "@gng/ink-core";
import { estimateStrokeWidthMm } from "./metrics.ts";
import { medianOf } from "./normalize.ts";
import type {
  BuildLibraryInput,
  BuildLibraryResult,
  CoverageItem,
  CoverageReport,
  CoverageStatus,
  NormalizedSample,
  SetCoverage,
  VariantIssue,
} from "./sample-types.ts";
import { TEMPLATE_SETS, X_HEIGHT_CHARS } from "./templates.ts";
import { ENGINE_VERSION } from "./version.ts";

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const ASCENDER_KEYS = new Set([..."bdfhklt", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]);
const DESCENDER_KEYS = new Set([..."gjpqy"]);
const X_SET = new Set(X_HEIGHT_CHARS);

function scaleVariant(v: GlyphVariant, f: number): GlyphVariant {
  const strokes: Stroke[] = v.strokes.map((s) => ({
    ...s,
    points: s.points.map((p) => ({ ...p, x: r4(p.x * f), y: r4(p.y * f) })),
  }));
  return {
    ...v,
    strokes,
    advance: r4(v.advance * f),
    entry: v.entry && { x: r4(v.entry.x * f), y: r4(v.entry.y * f) },
    exit: v.exit && { x: r4(v.exit.x * f), y: r4(v.exit.y * f) },
    bbox: { x: r4(v.bbox.x * f), y: r4(v.bbox.y * f), w: r4(v.bbox.w * f), h: r4(v.bbox.h * f) },
  };
}

function contentHash(payload: unknown): string {
  const json = JSON.stringify(payload);
  let hex = "";
  for (let i = 0; i < 4; i++) hex += hashString(`${i}#${json}`).toString(16).padStart(8, "0");
  return hex;
}

interface Group {
  key: string;
  kind: Glyph["kind"];
  items: { fieldKey: string; v: GlyphVariant }[];
}

export function buildLibrary(input: BuildLibraryInput): BuildLibraryResult {
  // Stabile Reihenfolge unabhängig von der Eingabe
  const usable = input.samples
    .filter(
      (s): s is NormalizedSample & { variant: GlyphVariant; glyphKind: Glyph["kind"] } =>
        s.valid && s.variant !== null && s.glyphKind !== null,
    )
    .sort((a, b) => cmp(a.fieldKey, b.fieldKey) || cmp(a.variant.id, b.variant.id));

  // Gemessene x-Höhe
  const xSamples = usable.filter((s) => s.glyphKind === "char" && X_SET.has(s.key));
  const measured =
    xSamples.length > 0
      ? medianOf(xSamples.map((s) => s.stats.topAboveBaselineMm))
      : usable.length > 0
        ? medianOf(usable.map((s) => s.unitMm))
        : 4;
  const xHeightMm = r4(measured > 0 ? measured : 4);

  // Umskalieren (neue Objekte) und gruppieren
  const groups = new Map<string, Group>();
  for (const s of usable) {
    const v = scaleVariant(s.variant, s.unitMm / xHeightMm);
    const gk = `${s.glyphKind}\u0000${s.key}`;
    let g = groups.get(gk);
    if (!g) groups.set(gk, (g = { key: s.key, kind: s.glyphKind, items: [] }));
    g.items.push({ fieldKey: s.fieldKey, v });
  }
  const sortedGroups = [...groups.values()].sort(
    (a, b) => cmp(a.kind, b.kind) || cmp(a.key, b.key),
  );
  for (const g of sortedGroups) {
    g.items.sort((a, b) => cmp(a.fieldKey, b.fieldKey) || cmp(a.v.id, b.v.id));
  }
  const glyphs: Glyph[] = sortedGroups.map((g) => ({
    key: g.key,
    kind: g.kind,
    variants: g.items.map((i) => i.v),
  }));

  // Metriken
  const ratio = (keys: Set<string>, pick: (v: GlyphVariant) => number, fallback: number) => {
    const vals = glyphs
      .filter((g) => g.kind === "char" && keys.has(g.key))
      .flatMap((g) => g.variants.map(pick));
    return vals.length ? r4(medianOf(vals)) : fallback;
  };
  const slants = input.samples.filter((s) => s.valid).map((s) => s.stats.slantDeg);
  const metrics = {
    xHeightMm,
    ascenderRatio: ratio(ASCENDER_KEYS, (v) => -v.bbox.y, 1.8),
    descenderRatio: ratio(DESCENDER_KEYS, (v) => v.bbox.y + v.bbox.h, 0.8),
    meanSlantDeg: slants.length ? r4(medianOf(slants)) : 0,
    meanStrokeWidthMm: estimateStrokeWidthMm(
      glyphs.flatMap((g) => g.variants.flatMap((v) => v.strokes)),
    ),
  };

  // Profilweite Prüfungen
  const issues: VariantIssue[] = [];
  /**
   * REQ-SMP-014: Ausreißer relativ zu den übrigen Varianten desselben Schlüssels (leave-one-out).
   * Abweichung von „2,5 σ vom Mittel“: Mit dem Mittel inklusive Kandidat kann der z-Wert bei
   * wenigen Varianten (n < 8) 2,5 nie erreichen. σ hat eine Untergrenze gegen Rauschen.
   */
  for (const g of sortedGroups) {
    if (g.items.length < 3) continue;
    g.items.forEach((item, i) => {
      const others = g.items.filter((_, j) => j !== i).map((o) => o.v);
      const off = (pick: (x: GlyphVariant) => number) => {
        const vals = others.map(pick);
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
        return Math.abs(pick(item.v) - mean) > 2.5 * Math.max(sd, 0.03 * Math.abs(mean), 0.01);
      };
      if (off((x) => x.bbox.h) || off((x) => x.bbox.w)) {
        issues.push({
          fieldKey: item.fieldKey,
          variantId: item.v.id,
          issue: {
            code: "size_outlier",
            reqId: "REQ-SMP-014",
            severity: "warning",
            message: "Größe weicht stark von den anderen Varianten ab: neu schreiben.",
          },
        });
      }
    });
  }
  // REQ-SMP-015
  const medianTop = xSamples.length ? medianOf(xSamples.map((s) => s.stats.topAboveBaselineMm)) : 0;
  for (const s of xSamples) {
    if (medianTop > 0 && Math.abs(s.stats.topAboveBaselineMm - medianTop) / medianTop > 0.4) {
      issues.push({
        fieldKey: s.fieldKey,
        variantId: s.variant.id,
        issue: {
          code: "xheight_deviation",
          reqId: "REQ-SMP-015",
          severity: "warning",
          message: "Die x-Höhe weicht stark vom restlichen Profil ab: neu schreiben.",
        },
      });
    }
  }

  return {
    library: {
      id: input.id,
      profileId: input.profileId,
      version: input.version,
      engineVersion: ENGINE_VERSION,
      contentHash: contentHash({ glyphs, metrics }),
      metrics,
      glyphs,
    },
    issues,
  };
}

export function computeCoverage(
  samples: Pick<NormalizedSample, "fieldKey" | "valid">[],
  phase: 1 | 2 = 1,
): CoverageReport {
  const counts = new Map<string, number>();
  for (const s of samples) if (s.valid) counts.set(s.fieldKey, (counts.get(s.fieldKey) ?? 0) + 1);

  const sets: SetCoverage[] = [];
  const missing: string[] = [];
  const sparse: CoverageItem[] = [];
  let reqHave = 0;
  let reqWant = 0;
  let usable = true;
  for (const set of TEMPLATE_SETS.filter((s) => s.phase <= phase)) {
    let have = 0;
    let want = 0;
    const items: CoverageItem[] = set.fields.map((f) => {
      const variants = counts.get(f.key) ?? 0;
      const status: CoverageStatus =
        variants === 0 ? "missing" : variants < f.minVariants ? "partial" : "complete";
      have += Math.min(variants, f.variants);
      want += f.variants;
      if (set.key === "basis" && variants === 0) usable = false;
      const item: CoverageItem = {
        fieldKey: f.key,
        key: f.text,
        variants,
        wanted: f.variants,
        min: f.minVariants,
        status,
      };
      if (set.required) {
        if (status === "missing") missing.push(f.key);
        else if (status === "partial") sparse.push(item);
      }
      return item;
    });
    if (set.required) {
      reqHave += have;
      reqWant += want;
    }
    sets.push({ set: set.key, ratio: want ? have / want : 1, items });
  }
  return { sets, ratio: reqWant ? reqHave / reqWant : 1, usable, missing, sparse };
}
