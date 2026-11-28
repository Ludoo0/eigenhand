/**
 * Markdown-Aufräumer (Spec 03 §3.1): erkennt gängiges Markdown, das wir nicht setzen, damit der
 * Parser es still in Text umwandelt (Marker weg, Inhalt bleibt). Reine Funktionen auf dem
 * normalisierten Quelltext; der Quelltext selbst wird NICHT verändert (Spans bleiben gültig).
 *
 * Schutzregeln, damit Mathe und Listen heil bleiben:
 * - `*`/`_`-Hervorhebung nur an Wortgrenzen: Öffner nicht nach Buchstabe/Ziffer, nicht vor
 *   Leerzeichen; Schließer nicht nach Leerzeichen, nicht vor Buchstabe/Ziffer; Inhalt mit
 *   mindestens einem Buchstaben. So bleiben `2*3*4`, `a * b * c`, `x_1`, `a_i_j`, `- * Liste`.
 * - `__x__` bleibt Unterstreichung (wird vorher vom Parser behandelt).
 * - HTML nur bei bekannten Tag-Namen; `<b>` ohne Attribute nur mit passendem `</b>` in der Zeile
 *   (sonst bleibt z. B. `a<b>c` stehen).
 * - Innerhalb von `$…$` und Code-Spans wird nichts erkannt; `\`-Escapes überspringen.
 */
import type { MarkdownConversionKind } from "./ast.ts";

export type InlineMd =
  | {
      kind: "bold" | "italic" | "link" | "image";
      /** Inhalt [innerStart, innerEnd), wird normal weiter geparst */
      innerStart: number;
      innerEnd: number;
      end: number;
    }
  /** Code-Span: Inhalt wörtlich */
  | { kind: "code"; innerStart: number; innerEnd: number; end: number }
  /** HTML-Tag/Kommentar entfernen; `br` = Zeilenumbruch; `mark` = Inhalt bis `innerEnd` mit Markierung */
  | {
      kind: "html";
      end: number;
      br?: boolean;
      mark?: "underline" | "strike";
      innerStart?: number;
      innerEnd?: number;
    };

const WS = /\s/u;
const ALNUM = /[\p{L}\p{N}]/u;
const LETTER = /\p{L}/u;
const isWs = (ch: string | undefined): boolean => ch === undefined || WS.test(ch);
const isAlnum = (ch: string | undefined): boolean => ch !== undefined && ALNUM.test(ch);

/** Ende (exklusiv) eines Code-Spans ab `i` (Backtick-Lauf) oder -1. */
function codeSpanEnd(src: string, i: number, to: number): { n: number; close: number } | null {
  let n = 0;
  while (i + n < to && src[i + n] === "`") n++;
  let j = i + n;
  while (j < to) {
    if (src[j] !== "`") {
      j++;
      continue;
    }
    let m = 0;
    while (j + m < to && src[j + m] === "`") m++;
    if (m === n) return { n, close: j };
    j += m;
  }
  return null;
}

/**
 * Nächste Position ≥ `from`, an der `pred` gilt; überspringt Escapes, `$…$` und Code-Spans.
 * -1, wenn keine bis `to`.
 */
function scan(src: string, from: number, to: number, pred: (j: number) => number | null): number {
  let j = from;
  while (j < to) {
    const c = src[j];
    if (c === "\\") {
      j += 2;
      continue;
    }
    const hit = pred(j);
    if (hit !== null) return hit;
    if (c === "$") {
      let e = j + 1;
      while (e < to && src[e] !== "$") e += src[e] === "\\" ? 2 : 1;
      j = e < to ? e + 1 : j + 1;
      continue;
    }
    if (c === "`") {
      const cs = codeSpanEnd(src, j, to);
      j = cs ? cs.close + cs.n : j + 1;
      continue;
    }
    j++;
  }
  return -1;
}

function matchEmphasis(src: string, i: number, to: number, lineStart: number): InlineMd | null {
  const c = src[i] as string;
  let n = 0;
  while (i + n < to && src[i + n] === c) n++;
  if (c === "_" ? n !== 1 : n > 3) return null;
  const prev = i > lineStart ? src[i - 1] : undefined;
  const next = src[i + n];
  if (isAlnum(prev) || prev === c || i + n >= to || isWs(next)) return null;
  const close = scan(src, i + n, to, (j) => {
    if (src[j] !== c) return null;
    let m = 0;
    while (j + m < to && src[j + m] === c) m++;
    if (m === n && j > i + n && !isWs(src[j - 1]) && !(j + m < to && isAlnum(src[j + m]))) return j;
    return null;
  });
  if (close < 0) return null;
  // Inhalt: `*`/`_` mit Buchstabe (schützt `*3*`), `**` mit Buchstabe oder Ziffer
  if (!(n === 1 ? LETTER : ALNUM).test(src.slice(i + n, close))) return null;
  return { kind: n === 1 ? "italic" : "bold", innerStart: i + n, innerEnd: close, end: close + n };
}

function matchLink(src: string, i: number, to: number): InlineMd | null {
  const image = src[i] === "!";
  const lb = image ? i + 1 : i;
  if (src[lb] !== "[") return null;
  let depth = 0;
  const rb = scan(src, lb, to, (j) => {
    if (src[j] === "[") depth++;
    else if (src[j] === "]" && --depth === 0) return j;
    return null;
  });
  if (rb < 0 || src[rb + 1] !== "(") return null;
  let pd = 0;
  let rp = -1;
  for (let j = rb + 1; j < to; j++) {
    const ch = src[j];
    if (ch === "\\") j++;
    else if (ch === "(") pd++;
    else if (ch === ")" && --pd === 0) {
      rp = j;
      break;
    }
  }
  if (rp < 0) return null;
  return { kind: image ? "image" : "link", innerStart: lb + 1, innerEnd: rb, end: rp + 1 };
}

const HTML_TAGS = new Set(
  (
    "a abbr article aside b big blockquote br caption center cite code col colgroup dd del dfn div dl dt " +
    "em figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd label li mark nav ol p pre " +
    "q s samp section small span strike strong sub sup table tbody td tfoot th thead tr tt u ul var wbr"
  ).split(" "),
);
/** Block-Tags stehen oft allein in einer Zeile (`<div>`): auch ohne Schließer in derselben Zeile entfernen. */
const BLOCK_TAGS = new Set(
  (
    "article aside blockquote caption center dd div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 " +
    "header li nav ol p pre section table tbody td tfoot th thead tr ul"
  ).split(" "),
);
const VOID_TAGS = new Set(["br", "hr", "img", "wbr", "col"]);
const MARK_TAGS: Record<string, "underline" | "strike"> = {
  u: "underline",
  ins: "underline",
  s: "strike",
  del: "strike",
  strike: "strike",
};
const RE_TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)(\s[^<>]*?)?\s*(\/?)>/y;

function matchHtml(src: string, i: number, to: number): InlineMd | null {
  if (src.startsWith("<!--", i)) {
    const e = src.indexOf("-->", i + 4);
    return e >= 0 && e + 3 <= to ? { kind: "html", end: e + 3 } : null;
  }
  RE_TAG.lastIndex = i;
  const m = RE_TAG.exec(src);
  if (!m || m.index + m[0].length > to) return null;
  const name = (m[2] as string).toLowerCase();
  if (!HTML_TAGS.has(name)) return null;
  const end = i + m[0].length;
  const closing = m[1] === "/";
  if (closing) return { kind: "html", end };
  if (VOID_TAGS.has(name))
    return name === "br" ? { kind: "html", end, br: true } : { kind: "html", end };
  const attrs = m[3] ?? "";
  const plain = !attrs.includes("=") && m[4] !== "/";
  // `a<b>c` (Vergleichskette) bleibt: Tag ohne Attribute zwischen Buchstaben/Ziffern
  if (plain && i > 0 && isAlnum(src[i - 1]) && isAlnum(src[end])) return null;
  const closeAt = src.slice(end, to).toLowerCase().indexOf(`</${name}`);
  if (closeAt < 0 && plain && !BLOCK_TAGS.has(name)) return null;
  const mark = MARK_TAGS[name];
  if (mark && closeAt >= 0) {
    const cStart = end + closeAt;
    const gt = src.indexOf(">", cStart);
    if (gt >= 0 && gt < to)
      return { kind: "html", end: gt + 1, mark, innerStart: end, innerEnd: cStart };
  }
  return { kind: "html", end };
}

/** Markdown-Konstrukt ab `i` (Zeile [lineStart, to)) oder null. */
export function matchInlineMarkdown(
  src: string,
  i: number,
  to: number,
  lineStart: number,
): InlineMd | null {
  switch (src[i]) {
    case "*":
    case "_":
      return matchEmphasis(src, i, to, lineStart);
    case "`": {
      const cs = codeSpanEnd(src, i, to);
      if (!cs || cs.close === i + cs.n) return null;
      let a = i + cs.n;
      let b = cs.close;
      // CommonMark: genau ein Leerzeichen innen auf beiden Seiten wird entfernt
      if (b - a >= 2 && src[a] === " " && src[b - 1] === " " && src.slice(a, b).trim() !== "") {
        a++;
        b--;
      }
      return { kind: "code", innerStart: a, innerEnd: b, end: cs.close + cs.n };
    }
    case "[":
      return matchLink(src, i, to);
    case "!":
      return src[i + 1] === "[" ? matchLink(src, i, to) : null;
    case "<":
      return matchHtml(src, i, to);
    default:
      return null;
  }
}

/** Zeichen, an denen ein Markdown-Konstrukt beginnen kann (Schnelltest vor `matchInlineMarkdown`). */
export const MD_START = new Set(["*", "_", "`", "[", "!", "<"]);

export type { MarkdownConversionKind };

// ---------------------------------------------------------------------------
// Block-Ebene: Zitate und Tabellen
// ---------------------------------------------------------------------------

/** Länge des Zitat-Präfixes (`> `, verschachtelt `> > `) eines getrimmten Zeilentexts; 0 = keins. */
export function quotePrefixLength(t: string): number {
  if (t === ">>" || t.startsWith(">>")) return 0;
  let k = 0;
  while (t[k] === ">" && (k + 1 === t.length || t[k + 1] === " ")) {
    k++;
    while (t[k] === " ") k++;
    if (t.startsWith(">>", k)) break;
  }
  return k;
}

const RE_SEP_CELL = /^[ ]*:?-+:?[ ]*$/;

/** Zellbereiche [start, end) einer Tabellenzeile (Bereich [ts, te), getrimmt), ohne Rand-Pipes. */
export function tableCells(src: string, ts: number, te: number): { start: number; end: number }[] {
  const pipes: number[] = [];
  scan(src, ts, te, (j) => {
    if (src[j] === "|") pipes.push(j);
    return null;
  });
  // Rand-Pipes (`| a | b |`) begrenzen nur, sie öffnen keine leere Zelle
  const bounds = [pipes[0] === ts ? ts : ts - 1, ...pipes.filter((p) => p !== ts && p !== te - 1)];
  bounds.push(pipes[pipes.length - 1] === te - 1 && te - 1 !== ts ? te - 1 : te);
  const cells: { start: number; end: number }[] = [];
  for (let k = 0; k + 1 < bounds.length; k++) {
    let a = (bounds[k] as number) + 1;
    let b = bounds[k + 1] as number;
    while (a < b && src[a] === " ") a++;
    while (b > a && src[b - 1] === " ") b--;
    cells.push({ start: a, end: b });
  }
  return cells;
}

/** Anzahl `|` außerhalb von Mathe/Code/Escapes. */
export function pipeCount(src: string, ts: number, te: number): number {
  let n = 0;
  scan(src, ts, te, (j) => {
    if (src[j] === "|") n++;
    return null;
  });
  return n;
}

/** Trennzeile einer GFM-Tabelle (`|---|:--:|`, `--- | ---`). */
export function isTableSeparator(t: string): boolean {
  if (!t.includes("|") && !t.includes("-")) return false;
  let s = t;
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  const cells = s.split("|");
  if (cells.length < 2 && !t.includes("|")) return false;
  return cells.every((c) => RE_SEP_CELL.test(c)) && (t.match(/-/g)?.length ?? 0) >= 3;
}

export const CONVERSION_KINDS: readonly MarkdownConversionKind[] = [
  "bold",
  "italic",
  "link",
  "image",
  "code",
  "code_block",
  "quote",
  "table",
  "html",
];
