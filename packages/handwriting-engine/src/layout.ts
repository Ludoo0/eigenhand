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
 * - Feld-Targets: `ast` wird ignoriert, jedes Feld mit `text` wird eigenständig geparst; Spans in
 *   Warnungen und `overflow` beziehen sich dann auf den Feldtext (Warntext nennt die Feld-ID).
 */
import {
  createRng,
  deriveSeed,
  type GlyphLibrary,
  type InkDocument,
  type Page,
  roundMm,
  type Stroke,
} from "@gng/ink-core";
import { type Block, type Document, parse } from "@gng/markup";
import { BlockState, LayoutContext, layoutBlock, type OutStroke } from "./layout/engine.ts";
import { getLookup } from "./layout/glyphs.ts";
import { deterministicUuid } from "./layout/ids.ts";
import {
  type Cursor,
  fieldRows,
  listCursor,
  MAX_PAGES,
  paperCursor,
  paperRows,
} from "./layout/rows.ts";
import {
  type EngineParams,
  type LayoutOptions,
  type LayoutResult,
  type LayoutTarget,
  resolveParams,
} from "./types.ts";
import { ENGINE_VERSION } from "./version.ts";

const MAX_POINTS = 5000;

function layoutBlocks(ctx: LayoutContext, cursor: Cursor, blocks: Block[], seed: number): void {
  for (let i = 0; i < blocks.length; i++) {
    if (ctx.stopped) {
      return;
    }
    const block = blocks[i] as Block;
    if (i > 0) {
      if (ctx.paragraphMm > 0) cursor.gap(ctx.paragraphMm);
      else cursor.gap();
    }
    const st = new BlockState(ctx, cursor, createRng(deriveSeed(seed, `b${i}`)));
    layoutBlock(st, block, 0, null);
  }
}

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
  let size = target.kind === "paper" ? target.size : target.pageSize;
  let background: Page["background"] =
    target.kind === "paper"
      ? { kind: "paper", paper: target.paper }
      : { kind: "paper", paper: { kind: "blank" } };

  if (target.kind === "paper") {
    size = target.size;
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
  } else {
    background = { kind: "paper", paper: { kind: "blank" } };
    const fields = [...target.fields].sort(
      (a, b) =>
        a.order - b.order || a.pageIndex - b.pageIndex || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    for (const f of fields) pageCount = Math.max(pageCount, f.pageIndex + 1);
    pageCount = Math.min(pageCount, MAX_PAGES);
    for (const f of fields) {
      if (!f.text || f.pageIndex >= MAX_PAGES) continue;
      const doc = parse(f.text);
      ctx.source = doc.source;
      ctx.sourceLen = doc.source.length;
      ctx.stopped = false;
      ctx.warnPrefix = `Feld ${f.id}: `;
      const rows = fieldRows(f, library, p);
      if (!rows) {
        ctx.overflowFrom(0);
        continue;
      }
      ctx.nominalXh = rows[0]?.xHeight ?? 3;
      layoutBlocks(ctx, listCursor(rows), doc.blocks, deriveSeed(seed, `f${f.id}`));
    }
    ctx.warnPrefix = "";
  }

  const pages: Page[] = [];
  for (let i = 0; i < pageCount; i++) {
    const strokes: Stroke[] = [];
    for (const s of ctx.pages[i] ?? []) emit(s, p.pen, strokes);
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
  return { doc, warnings: ctx.warnings, overflow: ctx.overflow };
}
