/**
 * Blöcke setzen und Feld-Läufe (Spec 04 §7.1). Gemeinsam genutzt von `layout()` und den
 * Feld-Hilfen in `src/fields.ts` (Probeläufe für „kleiner schreiben“/„Feld vergrößern“).
 */
import { createRng, deriveSeed, type GlyphLibrary } from "@gng/ink-core";
import { type Block, parse, type SourceSpan } from "@gng/markup";
import type { EngineParams, FieldBox } from "../types.ts";
import { BlockState, LayoutContext, layoutBlock } from "./engine.ts";
import { getLookup } from "./glyphs.ts";
import { type Cursor, fieldRows, listCursor, type Row } from "./rows.ts";

export function layoutBlocks(
  ctx: LayoutContext,
  cursor: Cursor,
  blocks: Block[],
  seed: number,
): void {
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

export interface FieldRun {
  /** Schreibzeilen des Feldes; null = zu klein */
  rows: Row[] | null;
  /** Überlauf-Spans dieses Feldes (Feldtext) */
  spans: SourceSpan[];
  /** letzte benutzte Schreibzeile (null = keine) */
  lastRow: Row | null;
}

/**
 * Setzt den Text eines Feldes in `ctx` (Seed `deriveSeed(seed, "f" + id)`, wie bisher).
 * `ctx.source`, `ctx.stopped` und `ctx.field` werden für das Feld gesetzt und danach zurückgesetzt.
 */
export function runField(
  ctx: LayoutContext,
  field: FieldBox,
  library: GlyphLibrary,
  p: EngineParams,
  seed: number,
): FieldRun {
  const doc = parse(field.text ?? "");
  ctx.source = doc.source;
  ctx.sourceLen = doc.source.length;
  ctx.stopped = false;
  ctx.field = { id: field.id, pageIndex: field.pageIndex };
  const before = ctx.overflow.length;
  const rows = fieldRows(field, library, p);
  let lastRow: Row | null = null;
  if (!rows) {
    ctx.overflowFrom(0);
  } else {
    ctx.nominalXh = rows[0]?.xHeight ?? 3;
    const inner = listCursor(rows);
    const cursor: Cursor = {
      ...inner,
      next() {
        const r = inner.next();
        if (r) lastRow = r;
        return r;
      },
    };
    layoutBlocks(ctx, cursor, doc.blocks, deriveSeed(seed, `f${field.id}`));
  }
  ctx.field = null;
  ctx.stopped = false;
  return { rows, spans: ctx.overflow.slice(before), lastRow };
}

/** Probelauf eines einzelnen Feldes in einem eigenen Kontext (Ausgabe wird verworfen). */
export function dryRunField(
  field: FieldBox,
  library: GlyphLibrary,
  p: EngineParams,
  seed: number,
): FieldRun & { ctx: LayoutContext } {
  const ctx = new LayoutContext(p, getLookup(library), seed, undefined);
  return { ...runField(ctx, field, library, p, seed), ctx };
}

/** Anzahl nicht untergebrachter Zeichen (ohne Leerraum, mindestens 1). */
export function overflowChars(source: string, spans: SourceSpan[]): number {
  let n = 0;
  for (const s of spans) n += source.slice(s.start, s.end).replace(/\s+/g, "").length;
  return Math.max(1, n);
}
