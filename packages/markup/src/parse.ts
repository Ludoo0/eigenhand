import { type ArithLine, buildArithmetic } from "./arithmetic.ts";
import type {
  Block,
  Document,
  Inline,
  InlineMark,
  ListItem,
  MarkdownConversion,
  ParseOptions,
  SourceSpan,
  Warning,
} from "./ast.ts";
import {
  type InlineMd,
  isTableSeparator,
  MD_START,
  matchInlineMarkdown,
  pipeCount,
  quotePrefixLength,
  tableCells,
} from "./markdown.ts";
import { findAutoMath, simpleToTex, validateTex } from "./math.ts";

/**
 * Normalisierung nach REQ-MKP-001 (NFC, Zeilenenden, Tabs, geschützte Leerzeichen)
 * und REQ-MKP-002 (Typografie). `…` und `–` bleiben bewusst unverändert:
 * Den Glyphen-Fallback kennt nur die Engine (sie kennt die Bibliothek).
 */
export function normalize(text: string): string {
  return (
    text
      .normalize("NFC")
      .replace(/\r\n?/g, "\n")
      .replace(/\t/g, "    ")
      // U+00A0 (NBSP) und U+202F (schmales NBSP) -> normales Leerzeichen
      .replace(/[  ]/g, " ")
      // Zero-width (U+200B, U+FEFF) und Soft-Hyphen (U+00AD) entfernen
      .replace(/[​﻿­]/g, "")
      .replace(/”/g, "“")
      .replace(/[‚‘’]/g, "'")
      // gerades " : nach Zeilenanfang/Leerzeichen/Klammer öffnend, sonst schließend
      .replace(/"/g, (_m, off: number, s: string) =>
        off === 0 || /[\s([{]/.test(s.charAt(off - 1)) ? "„" : "“",
      )
  );
}

// ---------------------------------------------------------------------------
// Inline-Parser
// ---------------------------------------------------------------------------

/**
 * Mit `\` maskierbare Zeichen (Spec 03 §3): Markup-Zeichen sowie die Rechenzeichen der
 * Alltagsnotation (§4.1) – `12 \: 3` bleibt Text, der maskierte Doppelpunkt ist kein „geteilt“.
 */
const ESCAPABLE = "$_#\\~*-:/^=+<>·×÷√[]`|!";
const BIT_UNDERLINE = 1;
const BIT_STRIKE = 2;

function marksOf(bits: number): InlineMark[] | undefined {
  if (bits === 0) return undefined;
  const marks: InlineMark[] = [];
  if (bits & BIT_UNDERLINE) marks.push("underline");
  if (bits & BIT_STRIKE) marks.push("strike");
  return marks;
}

function sameMarks(a: InlineMark[] | undefined, b: InlineMark[] | undefined): boolean {
  return (a?.join() ?? "") === (b?.join() ?? "");
}

function pushText(out: Inline[], text: string, start: number, end: number, bits: number): void {
  if (text === "") return;
  const marks = marksOf(bits);
  const last = out[out.length - 1];
  if (last?.type === "text" && sameMarks(last.marks, marks)) {
    last.text += text;
    last.span.end = end;
    return;
  }
  out.push(
    marks
      ? { type: "text", text, marks, span: { start, end } }
      : { type: "text", text, span: { start, end } },
  );
}

/** Sucht den schließenden Marker (`__`/`~~`), überspringt Escapes und Inline-Mathe. */
function findClose(src: string, from: number, to: number, marker: string): number {
  let j = from;
  while (j < to) {
    const c = src[j];
    if (c === "\\") {
      j += 2;
    } else if (c === "$" && src[j + 1] !== "$") {
      const e = findMathEnd(src, j + 1, to);
      j = e < 0 ? j + 1 : e + 1;
    } else if (c === marker[0] && src[j + 1] === marker[1]) {
      return j;
    } else {
      j++;
    }
  }
  return -1;
}

function findMathEnd(src: string, from: number, to: number): number {
  for (let j = from; j < to; j++) {
    const c = src[j];
    if (c === "\\") j++;
    else if (c === "$") return j;
  }
  return -1;
}

interface Ctx {
  warnings: Warning[];
  options: ParseOptions;
  conversions: MarkdownConversion[];
}

/** Marker gehören zum Span der ersten/letzten neuen Text-Inline; math-Spans bleiben exakt. */
function widenSpans(out: Inline[], before: number, start: number, end: number): void {
  const firstNew = out[before];
  if (firstNew?.type === "text") firstNew.span.start = Math.min(firstNew.span.start, start);
  const last = out[out.length - 1];
  if (out.length > before && last?.type === "text") last.span.end = Math.max(last.span.end, end);
}

/** Setzt ein erkanntes Markdown-Konstrukt um (Spec 03 §3.1) und liefert die Position danach. */
function applyInlineMarkdown(
  ctx: Ctx,
  src: string,
  i: number,
  md: InlineMd,
  out: Inline[],
  bits: number,
): number {
  ctx.conversions.push({ kind: md.kind, span: { start: i, end: md.end } });
  const before = out.length;
  if (md.kind === "code") {
    pushText(out, src.slice(md.innerStart, md.innerEnd), i, md.end, bits);
  } else if (md.kind === "html") {
    if (md.br) out.push({ type: "break", span: { start: i, end: md.end } });
    else if (md.mark && md.innerStart !== undefined && md.innerEnd !== undefined) {
      const bit = md.mark === "underline" ? BIT_UNDERLINE : BIT_STRIKE;
      parseInlineRange(ctx, src, md.innerStart, md.innerEnd, out, bits | bit);
      widenSpans(out, before, i, md.end);
    }
  } else {
    parseInlineRange(ctx, src, md.innerStart, md.innerEnd, out, bits);
    widenSpans(out, before, i, md.end);
  }
  return md.end;
}

/** Warnung je nicht unterstützter TeX-Stelle; `texStart` = Offset von `tex` im Quelltext. */
function warnTex(ctx: Ctx, tex: string, texStart: number): void {
  for (const issue of validateTex(tex)) {
    ctx.warnings.push({
      code: "unsupported_tex",
      message: issue.message,
      span: { start: texStart + issue.offset, end: texStart + issue.offset + issue.length },
    });
  }
}

/** Gewöhnlicher Textlauf: erkennt Alltagsnotation (Spec 03 §4.1) und trennt sie als math ab. */
function pushPlain(
  ctx: Ctx,
  out: Inline[],
  src: string,
  from: number,
  to: number,
  bits: number,
): void {
  const s = src.slice(from, to);
  let pos = 0;
  for (const c of findAutoMath(s)) {
    pushText(out, s.slice(pos, c.start), from + pos, from + c.start, bits);
    out.push({
      type: "math",
      tex: simpleToTex(s.slice(c.start, c.end), ctx.options),
      span: { start: from + c.start, end: from + c.end },
      notation: "simple",
    });
    pos = c.end;
  }
  pushText(out, s.slice(pos), from + pos, to, bits);
}

/** Parst eine einzelne Zeile (Bereich [from,to) im Quelltext) in Inlines und hängt sie an `out`. */
function parseInlineRange(
  ctx: Ctx,
  src: string,
  from: number,
  to: number,
  out: Inline[],
  bits: number,
): void {
  let i = from;
  while (i < to) {
    const c = src[i] as string;
    if (c === "\\" && i + 1 < to && ESCAPABLE.includes(src[i + 1] as string)) {
      pushText(out, src[i + 1] as string, i, i + 2, bits);
      i += 2;
      continue;
    }
    if ((c === "_" || c === "~") && src[i + 1] === c && i + 1 < to) {
      const marker = c + c;
      const close = findClose(src, i + 2, to, marker);
      if (close > i + 2) {
        const before = out.length;
        parseInlineRange(
          ctx,
          src,
          i + 2,
          close,
          out,
          bits | (c === "_" ? BIT_UNDERLINE : BIT_STRIKE),
        );
        // Marker gehören zum Span von Text-Inlines; math-Spans bleiben exakt
        const firstNew = out[before];
        if (firstNew?.type === "text") firstNew.span.start = i;
        const last = out[out.length - 1];
        if (last?.type === "text") last.span.end = close + 2;
        i = close + 2;
      } else {
        pushText(out, marker, i, i + 2, bits);
        i += 2;
      }
      continue;
    }
    if (c === "$") {
      if (src[i + 1] === "$") {
        pushText(out, "$$", i, i + 2, bits);
        i += 2;
        continue;
      }
      const end = findMathEnd(src, i + 1, to);
      if (end > i + 1) {
        const tex = src.slice(i + 1, end);
        out.push({ type: "math", tex, span: { start: i, end: end + 1 } });
        warnTex(ctx, tex, i + 1);
        i = end + 1;
      } else {
        pushText(out, "$", i, i + 1, bits);
        i++;
      }
      continue;
    }
    if (MD_START.has(c)) {
      const md = matchInlineMarkdown(src, i, to, 0);
      if (md) {
        i = applyInlineMarkdown(ctx, src, i, md, out, bits);
        continue;
      }
    }
    // Lauf aus gewöhnlichen Zeichen am Stück übernehmen
    let j = i + 1;
    while (j < to) {
      const d = src[j] as string;
      if (d === "\\" || d === "$" || ((d === "_" || d === "~") && src[j + 1] === d)) break;
      if (MD_START.has(d) && matchInlineMarkdown(src, j, to, 0)) break;
      j++;
    }
    pushPlain(ctx, out, src, i, j, bits);
    i = j;
  }
}

// ---------------------------------------------------------------------------
// Block-Parser
// ---------------------------------------------------------------------------

interface Line {
  /** Beginn der Zeile (roh) */
  start: number;
  /** Position des Zeilenendes (`\n` oder Textende) */
  end: number;
  /** getrimmter Bereich [ts, te) */
  ts: number;
  te: number;
  /** getrimmter Text */
  t: string;
  /** Bezug für die Einrückung: Zeilenbeginn bzw. Ende des Zitat-Präfixes `> ` */
  base: number;
}

const indentOf = (l: Line): number => l.ts - l.base;

/**
 * Zitat-Präfixe (`> `) entfernen (Spec 03 §3.1): `ts`/`t` beginnen danach hinter dem Präfix.
 * In Code-Blöcken nur, wenn der Block selbst im Zitat begann. `>>` (Seitenumbruch) bleibt.
 */
function stripQuotes(lines: Line[], conversions: MarkdownConversion[]): void {
  let fence: { quoted: boolean } | null = null;
  for (const l of lines) {
    const q = quotePrefixLength(l.t);
    const strip: boolean = q > 0 && (fence === null || fence.quoted);
    if (strip) {
      conversions.push({ kind: "quote", span: { start: l.ts, end: l.ts + q } });
      // Präfix samt folgender Leerzeichen; Einrückung im Zitat zählt ab hier (also 0)
      l.ts += q;
      l.base = l.ts;
      l.t = l.t.slice(q);
    }
    if (fence === null) {
      if (l.t.startsWith("```")) fence = { quoted: strip };
    } else if (l.t === "```") fence = null;
  }
}

type Kind = "blank" | "fence" | "math" | "newpage" | "rule" | "heading" | "list" | "task" | "text";

const RE_RULE = /^([-*_])\1{2,}$/;
const RE_HEADING = /^(#{1,6})[ ]+(\S.*)$/;
const RE_ITEM = /^([-*]|\d{1,9}[.)])[ ]+(\S.*)$/;
const RE_TASK = /^([A-Za-z]\))[ ]+(\S.*)$/;

function splitLines(src: string): Line[] {
  const lines: Line[] = [];
  let pos = 0;
  while (pos <= src.length) {
    let end = src.indexOf("\n", pos);
    if (end < 0) end = src.length;
    let ts = pos;
    while (ts < end && src.charCodeAt(ts) === 32) ts++;
    let te = end;
    while (te > ts && src.charCodeAt(te - 1) === 32) te--;
    lines.push({ start: pos, end, ts, te, t: src.slice(ts, te), base: pos });
    pos = end + 1;
  }
  return lines;
}

const RE_RECHNEN = /^rechnen(?:[ ]|$)/;

export function parse(text: string, options: ParseOptions = {}): Document {
  const source = normalize(text);
  const lines = splitLines(source);
  const n = lines.length;
  const blocks: Block[] = [];
  const warnings: Warning[] = [];
  const conversions: MarkdownConversion[] = [];
  const ctx: Ctx = { warnings, options, conversions };
  stripQuotes(lines, conversions);

  const mathCache = new Map<number, { endLine: number; tex: string } | null>();
  function matchMath(i: number): { endLine: number; tex: string } | null {
    const cached = mathCache.get(i);
    if (cached !== undefined) return cached;
    let res: { endLine: number; tex: string } | null = null;
    const l = lines[i] as Line;
    if (l.t.startsWith("$$")) {
      if (l.t.length >= 4 && l.t.endsWith("$$")) {
        const tex = l.t.slice(2, -2).trim();
        if (tex !== "") res = { endLine: i, tex };
      } else {
        for (let k = i + 1; k < n; k++) {
          const lk = lines[k] as Line;
          if (lk.t === "") break;
          if (lk.t.endsWith("$$")) {
            const tex = source.slice(l.ts + 2, lk.te - 2).trim();
            if (tex !== "") res = { endLine: k, tex };
            break;
          }
        }
      }
    }
    mathCache.set(i, res);
    return res;
  }

  function classify(i: number): Kind {
    const l = lines[i] as Line;
    const t = l.t;
    if (t === "") return "blank";
    if (t.startsWith("```")) return "fence";
    if (t.startsWith("$$") && matchMath(i)) return "math";
    if (t === ">>") return "newpage";
    if (RE_RULE.test(t)) return "rule";
    const indent = indentOf(l);
    if (indent <= 3 && RE_HEADING.test(t)) return "heading";
    if (RE_ITEM.test(t)) return "list";
    if (indent <= 1 && RE_TASK.test(t)) return "task";
    return "text";
  }

  /** Inlines für Zeilen [a,b], erste Zeile ab `firstFrom` (Marker übersprungen). */
  function inlinesOf(a: number, b: number, firstFrom: number): Inline[] {
    const out: Inline[] = [];
    // Zeilen, die durch den Markdown-Aufräumer leer werden (z. B. nur `<div>`), entfallen samt Umbruch
    let prevEnd = -1;
    for (let k = a; k <= b; k++) {
      const l = lines[k] as Line;
      const tmp: Inline[] = [];
      parseInlineRange(ctx, source, k === a ? firstFrom : l.ts, l.te, tmp, 0);
      if (tmp.length === 0) continue;
      if (prevEnd >= 0) out.push({ type: "break", span: { start: prevEnd, end: prevEnd + 1 } });
      out.push(...tmp);
      prevEnd = l.end;
    }
    return out;
  }

  /** GFM-Tabelle ab Zeile `i` (Kopf + Trennzeile)? Liefert die letzte Tabellenzeile oder -1. */
  function tableEnd(i: number): number {
    const l = lines[i] as Line;
    const sep = lines[i + 1];
    if (!sep || pipeCount(source, l.ts, l.te) === 0 || !isTableSeparator(sep.t)) return -1;
    let last = i + 1;
    while (last + 1 < n) {
      const ln = lines[last + 1] as Line;
      if (ln.t === "" || pipeCount(source, ln.ts, ln.te) === 0) break;
      const k = classify(last + 1);
      if (k === "fence" || k === "math" || k === "newpage") break;
      last++;
    }
    return last;
  }

  /** Tabelle → ein Absatz, je Zeile die Zellen mit Abstand; Trennzeile entfällt. */
  function tableBlock(i: number, last: number): void {
    const out: Inline[] = [];
    let prevEnd = -1;
    for (let k = i; k <= last; k++) {
      if (k === i + 1) continue;
      const l = lines[k] as Line;
      const row: Inline[] = [];
      for (const c of tableCells(source, l.ts, l.te)) {
        const tmp: Inline[] = [];
        parseInlineRange(ctx, source, c.start, c.end, tmp, 0);
        if (tmp.length === 0) continue;
        if (row.length > 0) pushText(row, "   ", c.start - 1, c.start, 0);
        row.push(...tmp);
      }
      if (row.length === 0) continue;
      if (prevEnd >= 0) out.push({ type: "break", span: { start: prevEnd, end: prevEnd + 1 } });
      out.push(...row);
      prevEnd = l.end;
    }
    const span = { start: (lines[i] as Line).ts, end: (lines[last] as Line).te };
    conversions.push({ kind: "table", span: { ...span } });
    if (out.length > 0) blocks.push({ type: "paragraph", inlines: out, span });
  }

  function contentStart(l: Line, group: string): number {
    return l.te - group.length;
  }

  let i = 0;
  while (i < n) {
    const l = lines[i] as Line;
    const kind = classify(i);
    switch (kind) {
      case "blank":
        i++;
        break;
      case "fence": {
        const info = l.t.slice(3).trim();
        let k = i + 1;
        while (k < n && (lines[k] as Line).t !== "```") k++;
        const closed = k < n;
        const lastContent = closed ? k - 1 : n - 1;
        const out: Inline[] = [];
        const arith: ArithLine[] = [];
        const isRechnen = RE_RECHNEN.test(info);
        for (let c = i + 1; c <= lastContent; c++) {
          const lc = lines[c] as Line;
          let e = lc.end;
          while (e > lc.start && source.charCodeAt(e - 1) === 32) e--;
          if (isRechnen) {
            if (lc.te > lc.ts)
              arith.push({ text: source.slice(lc.base, e), span: { start: lc.ts, end: lc.te } });
            continue;
          }
          if (e > lc.base) pushText(out, source.slice(lc.base, e), lc.base, e, 0);
          if (c < lastContent)
            out.push({ type: "break", span: { start: lc.end, end: lc.end + 1 } });
        }
        const endPos = closed ? (lines[k] as Line).te : (lines[n - 1] as Line).te;
        const span: SourceSpan = { start: l.ts, end: Math.max(endPos, l.te) };
        if (isRechnen) {
          if (arith.length > 0) {
            const wantAuto = info.split(/\s+/).includes("auto");
            const res = buildArithmetic(arith, wantAuto, span);
            blocks.push({
              type: "arithmetic",
              rows: res.rows,
              ...(res.auto ? { auto: true } : {}),
              span,
            });
            warnings.push(...res.warnings);
          }
        } else if (out.length > 0) {
          blocks.push({ type: "paragraph", inlines: out, span });
        }
        if (!isRechnen) {
          // Code-Block (```lang) → Inhalt als Text (Spec 03 §3.1)
          conversions.push({ kind: "code_block", span: { ...span } });
        }
        i = closed ? k + 1 : n;
        break;
      }
      case "math": {
        const m = matchMath(i) as { endLine: number; tex: string };
        const endPos = (lines[m.endLine] as Line).te;
        warnTex(ctx, m.tex, Math.max(source.indexOf(m.tex, l.ts + 2), l.ts + 2));
        blocks.push({
          type: "math",
          display: true,
          tex: m.tex,
          span: { start: l.ts, end: endPos },
        });
        i = m.endLine + 1;
        break;
      }
      case "newpage":
        blocks.push({ type: "newpage", span: { start: l.ts, end: l.te } });
        i++;
        break;
      case "rule":
        blocks.push({ type: "rule", span: { start: l.ts, end: l.te } });
        i++;
        break;
      case "heading": {
        const m = RE_HEADING.exec(l.t) as RegExpExecArray;
        blocks.push({
          type: "heading",
          level: (m[1] as string).length === 1 ? 1 : 2,
          inlines: inlinesOf(i, i, contentStart(l, m[2] as string)),
          span: { start: l.ts, end: l.te },
        });
        i++;
        break;
      }
      case "list": {
        const firstOrdered = /^\d/.test(l.t);
        const items: ListItem[] = [];
        let j = i;
        while (
          j < n &&
          classify(j) === "list" &&
          /^\d/.test((lines[j] as Line).t) === firstOrdered
        ) {
          const lj = lines[j] as Line;
          const m = RE_ITEM.exec(lj.t) as RegExpExecArray;
          let last = j;
          while (last + 1 < n) {
            const ln = lines[last + 1] as Line;
            const k = classify(last + 1);
            if (indentOf(ln) < 2) break;
            if (
              k === "blank" ||
              k === "list" ||
              k === "fence" ||
              k === "math" ||
              k === "newpage" ||
              k === "rule"
            )
              break;
            last++;
          }
          items.push({
            marker: m[1] as string,
            inlines: inlinesOf(j, last, contentStart(lj, m[2] as string)),
            span: { start: lj.ts, end: (lines[last] as Line).te },
          });
          j = last + 1;
        }
        const first = items[0] as ListItem;
        const lastItem = items[items.length - 1] as ListItem;
        blocks.push({
          type: "list",
          ordered: firstOrdered,
          items,
          span: { start: first.span.start, end: lastItem.span.end },
        });
        i = j;
        break;
      }
      case "task": {
        const m = RE_TASK.exec(l.t) as RegExpExecArray;
        let last = i;
        while (last + 1 < n && classify(last + 1) === "text") last++;
        const cs = contentStart(l, m[2] as string);
        const endPos = (lines[last] as Line).te;
        blocks.push({
          type: "task",
          label: m[1] as string,
          blocks: [
            {
              type: "paragraph",
              inlines: inlinesOf(i, last, cs),
              span: { start: cs, end: endPos },
            },
          ],
          span: { start: l.ts, end: endPos },
        });
        i = last + 1;
        break;
      }
      default: {
        const tEnd = tableEnd(i);
        if (tEnd >= 0) {
          tableBlock(i, tEnd);
          i = tEnd + 1;
          break;
        }
        let last = i;
        while (last + 1 < n && classify(last + 1) === "text" && tableEnd(last + 1) < 0) last++;
        const inlines = inlinesOf(i, last, l.ts);
        if (inlines.length > 0)
          blocks.push({
            type: "paragraph",
            inlines,
            span: { start: l.ts, end: (lines[last] as Line).te },
          });
        i = last + 1;
      }
    }
  }

  warnings.sort((a, b) => (a.span?.start ?? 0) - (b.span?.start ?? 0));
  conversions.sort((a, b) => a.span.start - b.span.start || a.span.end - b.span.end);
  return { blocks, warnings, source, conversions };
}

// ---------------------------------------------------------------------------
// HTML -> Markup-Text (REQ-MKP-003), ohne DOM
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  Auml: "Ä",
  Ouml: "Ö",
  Uuml: "Ü",
  szlig: "ß",
  euro: "€",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  laquo: "«",
  raquo: "»",
  bdquo: "„",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  sect: "§",
  deg: "°",
  middot: "·",
  bull: "•",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, body: string) => {
    if (body[0] === "#") {
      const cp =
        body[1] === "x" || body[1] === "X"
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) return m;
      return String.fromCodePoint(cp);
    }
    return NAMED_ENTITIES[body] ?? m;
  });
}

const PARA_TAGS = new Set(["p", "ul", "ol", "table", "blockquote", "pre", "section", "article"]);
const LINE_TAGS = new Set(["div", "tr"]);
const MARKER_TAGS: Record<string, string> = {
  u: "__",
  ins: "__",
  s: "~~",
  del: "~~",
  strike: "~~",
};

/**
 * Entfernt Kommentare, `<![…]>`, Blöcke (style/script/head/title/xml, o:p) linear per indexOf.
 * Wiederholt, bis sich nichts mehr ändert. Unterminierte Konstrukte entfernen den Rest (wie Browser).
 */
function stripHtmlBlocks(html: string): string {
  let cur = html;
  for (;;) {
    const next = stripHtmlBlocksOnce(cur);
    if (next === cur) return cur;
    cur = next;
  }
}

const BLOCK_NAMES = ["style", "script", "head", "title", "xml", "o:p"];

function stripHtmlBlocksOnce(s: string): string {
  const lower = s.toLowerCase();
  let out = "";
  let i = 0;
  for (;;) {
    const lt = s.indexOf("<", i);
    if (lt < 0) {
      out += s.slice(i);
      return out;
    }
    out += s.slice(i, lt);
    i = lt;
    if (s.startsWith("<!--", lt)) {
      const end = s.indexOf("-->", lt + 4);
      if (end < 0) return out;
      i = end + 3;
      continue;
    }
    if (s.startsWith("<![", lt)) {
      const close = s.indexOf("]>", lt + 3);
      const inner = close < 0 ? -1 : s.slice(lt + 3, close);
      if (close >= 0 && !(inner as string).includes("]")) {
        i = close + 2;
        continue;
      }
    }
    let handled = false;
    for (const name of BLOCK_NAMES) {
      if (!lower.startsWith(name, lt + 1)) continue;
      const after = s[lt + 1 + name.length];
      if (name === "o:p") {
        if (after !== undefined && /[\w]/.test(after)) continue;
        // selbstschließend <o:p/> bzw. <o:p />
        const m = /^\s*\/>/.exec(s.slice(lt + 4, lt + 4 + 64));
        if (m) {
          i = lt + 4 + m[0].length;
          handled = true;
          break;
        }
      } else if (after !== undefined && /\w/.test(after)) {
        continue;
      }
      const close = lower.indexOf(`</${name}`, lt + 1 + name.length);
      if (close < 0) {
        if (name === "o:p") continue;
        return out;
      }
      const gt = s.indexOf(">", close);
      if (gt < 0) {
        // `</name` ohne `>`: Original-Regex bräuchte `\s*>`; nur Whitespace erlaubt
        continue;
      }
      if (s.slice(close + 3 + name.length, gt).trim() !== "") continue;
      i = gt + 1;
      handled = true;
      break;
    }
    if (handled) continue;
    out += "<";
    i = lt + 1;
  }
}

/**
 * Wandelt HTML (z. B. aus der Zwischenablage, auch Word) in Markup-Text für `parse`.
 * Reiner String-Tokenizer, isomorph, ohne DOM.
 */
export function htmlToText(html: string): string {
  const cleaned = stripHtmlBlocks(html);

  let out = "";
  const lists: { ordered: boolean; count: number }[] = [];
  const marks: { marker: string; pos: number }[] = [];
  let liDepth = 0;

  const ensureBreak = (count: number): void => {
    if (out === "") return;
    let have = 0;
    while (have < count && out[out.length - 1 - have] === "\n") have++;
    out += "\n".repeat(count - have);
  };

  const re = /<(\/?)([a-zA-Z][\w:-]*)\b[^>]*?(\/?)>|<|[^<]+/g;
  for (let m = re.exec(cleaned); m !== null; m = re.exec(cleaned)) {
    const full = m[0];
    if (m[2] === undefined) {
      // Text (oder verirrtes `<`)
      let txt = decodeEntities(full.replace(/[ \t\r\n\f]+/g, " ")).replace(/ /g, " ");
      if (out === "" || out.endsWith("\n") || out.endsWith(" ")) txt = txt.replace(/^ +/, "");
      out += txt;
      continue;
    }
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    if (tag === "br") {
      out += "\n";
    } else if (/^h[1-6]$/.test(tag)) {
      ensureBreak(2);
      if (!closing) out += tag === "h1" ? "# " : "## ";
    } else if (tag === "ul" || tag === "ol") {
      ensureBreak(lists.length > 0 ? 1 : 2);
      if (closing) lists.pop();
      else lists.push({ ordered: tag === "ol", count: 0 });
    } else if (tag === "li") {
      if (closing) {
        liDepth = Math.max(0, liDepth - 1);
        ensureBreak(1);
      } else {
        ensureBreak(1);
        const top = lists[lists.length - 1];
        if (top) top.count++;
        out += "  ".repeat(Math.max(0, lists.length - 1));
        out += top?.ordered ? `${top.count}. ` : "- ";
        liDepth++;
      }
    } else if (liDepth > 0 && (tag === "p" || tag === "div")) {
      // Absatz innerhalb eines Listeneintrags: kein Umbruch
    } else if (PARA_TAGS.has(tag)) {
      ensureBreak(2);
    } else if (LINE_TAGS.has(tag)) {
      ensureBreak(1);
    } else if (tag === "td" || tag === "th") {
      if (closing) out += " ";
    } else if (tag in MARKER_TAGS) {
      const marker = MARKER_TAGS[tag] as string;
      if (!closing) {
        marks.push({ marker, pos: out.length });
        out += marker;
      } else {
        const idx = marks.map((x) => x.marker).lastIndexOf(marker);
        if (idx >= 0) {
          const open = marks.splice(idx, 1)[0] as { marker: string; pos: number };
          const inner = out.slice(open.pos + marker.length);
          out = inner.trim() === "" ? out.slice(0, open.pos) + inner : out + marker;
        }
      }
    }
  }

  return out
    .split("\n")
    .map((line) => line.replace(/^([ ]*)[•·][ ]+/, "$1- ").replace(/ +$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
