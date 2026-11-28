/**
 * Render-Engine: Block-AST → InkDocument (Spec 04 §3). Isomorph, deterministisch (ADR-0008).
 *
 * Verträge:
 * - Alles in mm, Ursprung oben links, y nach unten. Papier-Geometrie nur aus `@gng/paper`.
 * - Zufall: blockRng = createRng(deriveSeed(seed, `b${i}`)) → fork(`line${n}`) → fork(`w${k}`)
 *   → fork(`g${j}`). Variantenwahl und Ringpuffer starten pro Block neu. Damit hängt der Zufall
 *   eines Blocks nur von seed, Blockindex und Blockinhalt ab; seine Lage nur von den Blöcken davor.
 * - `warnings` enthält NUR Warnungen der Engine (missing_glyph, word_too_long, overflow,
 *   unsupported_tex, unknown). `ast.warnings` des Parsers werden nicht kopiert – die UI hat sie schon.
 * - `provenance.generatedAt` ist fest "1970-01-01T00:00:00.000Z"; der Aufrufer überschreibt.
 * - Feld-Targets (Spec 04 §7.1): `ast` wird ignoriert, jedes Feld mit `text` wird eigenständig
 *   geparst (Seed `deriveSeed(seed, "f" + id)`); Spans in Warnungen und `overflow` beziehen sich auf
 *   den Feldtext. Warnungen tragen `fieldId`/`pageIndex`, `fieldOverflows` fasst den Überlauf je Feld.
 *   Seitenhintergründe kommen aus `target.pages` (Arbeitsblatt oder Papier), sonst leeres Papier.
 */
import {
  type GlyphLibrary,
  type InkDocument,
  type Page,
  type PageSize,
  roundMm,
  type Stroke,
} from "@gng/ink-core";
import type { Document } from "@gng/markup";
import { LayoutContext, type OutStroke } from "./layout/engine.ts";
import { dryRunField, layoutBlocks, overflowChars, runField } from "./layout/fields.ts";
import { getLookup } from "./layout/glyphs.ts";
import { deterministicUuid } from "./layout/ids.ts";
import { MAX_PAGES, MIN_FIELD_X_HEIGHT_MM, paperCursor, paperRows } from "./layout/rows.ts";
import {
  type EngineParams,
  type FieldLayoutInfo,
  type FieldLayoutOverflow,
  type FieldsTarget,
  type LayoutOptions,
  type LayoutResult,
  type LayoutTarget,
  resolveParams,
} from "./types.ts";
import { ENGINE_VERSION } from "./version.ts";

const MAX_POINTS = 5000;

/** OutStroke → Stroke(s): gerundet, t ab 0, max. 5000 Punkte je Strich. */
function emit(s: OutStroke, pen: EngineParams["pen"], out: Stroke[]): void {
  const n = s.xs.length;
  if (n === 0) return;
  for (let from = 0; from < n; from += MAX_POINTS - 1) {
    const to = Math.min(n, from + MAX_POINTS);
    const t0 = s.ts[from] as number;
    const points: Stroke["points"] = [];
    for (let i = from; i < to; i++) {
      const t = roundMm((s.ts[i] as number) - t0);
      const pt: Stroke["points"][number] = {
        x: roundMm(s.xs[i] as number),
        y: roundMm(s.ys[i] as number),
        t: t > 0 ? t : 0,
      };
      if (s.ps) pt.p = roundMm(s.ps[i] as number);
      points.push(pt);
    }
    out.push({ points, widthMm: pen.widthMm, color: pen.color });
    if (to === n) break;
  }
}

/** Feld-Target: setzt alle Felder in Lesereihenfolge, liefert Überlauf und Feld-Infos. */
function layoutFields(
  ctx: LayoutContext,
  target: FieldsTarget,
  library: GlyphLibrary,
  p: EngineParams,
  seed: number,
): { pageCount: number; fieldOverflows: FieldLayoutOverflow[]; fields: FieldLayoutInfo[] } {
  const sorted = [...target.fields].sort(
    (a, b) =>
      a.order - b.order || a.pageIndex - b.pageIndex || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  let pageCount = Math.max(1, target.pages?.length ?? 0);
  for (const f of sorted) pageCount = Math.max(pageCount, f.pageIndex + 1);
  pageCount = Math.min(pageCount, MAX_PAGES);
  const fieldOverflows: FieldLayoutOverflow[] = [];
  const fields: FieldLayoutInfo[] = [];
  for (const f of sorted) {
    if (!f.text || f.pageIndex >= MAX_PAGES) continue;
    const run = runField(ctx, f, library, p, seed);
    const xh = run.rows?.[0]?.xHeight ?? null;
    fields.push({
      fieldId: f.id,
      pageIndex: f.pageIndex,
      xHeightMm: xh,
      rows: run.rows?.length ?? 0,
    });
    if (run.spans.length === 0) continue;
    // „kleiner schreiben“ möglich? Probelauf mit 2,2 mm (nur für überlaufende Felder)
    const canShrink =
      (xh === null || xh > MIN_FIELD_X_HEIGHT_MM + 1e-9) &&
      dryRunField({ ...f, xHeightMm: MIN_FIELD_X_HEIGHT_MM }, library, p, seed).spans.length === 0;
    fieldOverflows.push({
      fieldId: f.id,
      pageIndex: f.pageIndex,
      spans: run.spans,
      overflowChars: overflowChars(ctx.source, run.spans),
      canShrink,
    });
  }
  return { pageCount, fieldOverflows, fields };
}

/**
 * Setzt `ast` auf `target` mit den Glyphen aus `library`.
 * @param options.trace optionaler Debug-Hook pro gesetzter Glyphe (Tests, Benchmarks)
 */
export function layout(
  ast: Document,
  target: LayoutTarget,
  library: GlyphLibrary,
  params: Partial<EngineParams>,
  seed: number,
  options: LayoutOptions = {},
): LayoutResult {
  const p = resolveParams(params);
  const ctx = new LayoutContext(p, getLookup(library), seed, options.trace);
  let pageCount = 1;
  let fieldOverflows: FieldLayoutOverflow[] = [];
  let fields: FieldLayoutInfo[] = [];
  let pageOf: (i: number) => { size: PageSize; background: Page["background"] };

  if (target.kind === "paper") {
    const { rows, snapMm } = paperRows(
      target.paper,
      target.size,
      target.marginsMm,
      library,
      p,
      target.rows,
    );
    if (rows[0]) ctx.nominalXh = rows[0].xHeight;
    const cursor = paperCursor(rows, snapMm);
    ctx.firstLineIndentMm = Math.min(50, Math.max(0, target.firstLineIndentMm ?? 0)) || 0;
    ctx.paragraphMm = Math.min(30, Math.max(0, target.paragraphMm ?? 0)) || 0;
    ctx.source = ast.source;
    ctx.sourceLen = ast.source.length;
    layoutBlocks(ctx, cursor, ast.blocks, seed);
    pageCount = Math.max(1, cursor.maxPage() + 1);
    const background: Page["background"] = { kind: "paper", paper: target.paper };
    pageOf = () => ({ size: target.size, background });
  } else {
    ({ pageCount, fieldOverflows, fields } = layoutFields(ctx, target, library, p, seed));
    pageOf = (i) => {
      const pg = target.pages?.[i];
      return {
        size: pg?.size ?? target.pageSize,
        background: pg?.background ?? { kind: "paper", paper: { kind: "blank" } },
      };
    };
  }

  const pages: Page[] = [];
  for (let i = 0; i < pageCount; i++) {
    const strokes: Stroke[] = [];
    for (const s of ctx.pages[i] ?? []) emit(s, p.pen, strokes);
    const { size, background } = pageOf(i);
    pages.push({
      id: deterministicUuid(seed, `page:${i}`),
      widthMm: size.widthMm,
      heightMm: size.heightMm,
      background,
      strokes,
    });
  }

  const doc: InkDocument = {
    formatVersion: 1,
    id: deterministicUuid(seed, "document"),
    title: "",
    pages,
    pen: { color: p.pen.color, widthMm: p.pen.widthMm },
    provenance: {
      engineVersion: ENGINE_VERSION,
      libraryId: library.id,
      seed,
      generatedAt: "1970-01-01T00:00:00.000Z",
    },
  };
  return { doc, warnings: ctx.warnings, overflow: ctx.overflow, fieldOverflows, fields };
}
