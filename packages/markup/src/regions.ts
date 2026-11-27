import type { Block, Inline, MathRegion, ParseOptions } from "./ast.ts";
import { divisionColons } from "./math.ts";
import { parse } from "./parse.ts";

export interface NormalizedMap {
  /** gleicht `normalize(text)` */
  text: string;
  /** Index im normalisierten Text -> Beginn der Original-Einheit */
  start: number[];
  /** Index im normalisierten Text -> Ende (exklusiv) der Original-Einheit */
  end: number[];
}

/**
 * Wie `normalize()`, liefert aber zusätzlich je normalisiertem Zeichen die Position im
 * Originaltext (für Editor-Offsets, die sich auf den unnormalisierten Text beziehen).
 */
export function normalizeWithMap(text: string): NormalizedMap {
  const nfc = text.normalize("NFC");
  let s1 = text;
  let start1: number[] = [];
  let end1: number[] = [];
  if (nfc === text) {
    for (let k = 0; k < text.length; k++) {
      start1.push(k);
      end1.push(k + 1);
    }
  } else {
    // NFC kann Längen ändern: je Grundzeichen samt Kombinationszeichen einzeln normalisieren
    let joined = "";
    let pos = 0;
    for (const chunk of text.match(/[^\p{M}]\p{M}*|\p{M}+/gu) ?? []) {
      const c = chunk.normalize("NFC");
      for (let k = 0; k < c.length; k++) {
        start1.push(pos);
        end1.push(pos + chunk.length);
      }
      joined += c;
      pos += chunk.length;
    }
    if (joined === nfc) {
      s1 = nfc;
    } else {
      s1 = nfc;
      start1 = [];
      end1 = [];
      for (let k = 0; k < nfc.length; k++) {
        start1.push(Math.min(k, text.length));
        end1.push(Math.min(k + 1, text.length));
      }
    }
  }

  let out = "";
  const start: number[] = [];
  const end: number[] = [];
  const add = (ch: string, from: number, to: number): void => {
    out += ch;
    start.push(from);
    end.push(to);
  };
  for (let k = 0; k < s1.length; k++) {
    const ch = s1[k] as string;
    const a = start1[k] as number;
    const b = end1[k] as number;
    switch (ch) {
      case "\r":
        if (s1[k + 1] === "\n") {
          add("\n", a, end1[k + 1] as number);
          k++;
        } else add("\n", a, b);
        break;
      case "\t":
        for (let r = 0; r < 4; r++) add(" ", a, b);
        break;
      case " ":
      case " ":
        add(" ", a, b);
        break;
      case "​":
      case "﻿":
      case "­":
        break;
      case "”":
        add("“", a, b);
        break;
      case "‚":
      case "‘":
      case "’":
        add("'", a, b);
        break;
      case '"':
        add(out.length === 0 || /[\s([{]/.test(out.charAt(out.length - 1)) ? "„" : "“", a, b);
        break;
      default:
        add(ch, a, b);
    }
  }
  start.push(text.length);
  end.push(text.length);
  return { text: out, start, end };
}

/**
 * Alle Mathe-Bereiche des Textes (`$…$`, `$$…$$`, ```rechnen, Alltagsnotation), sortiert.
 * Offsets beziehen sich auf den übergebenen Originaltext. Intern wird `parse()` genutzt, das
 * Ergebnis ist also konsistent mit dem Parser.
 */
export function findMathRegions(text: string, options?: ParseOptions): MathRegion[] {
  const doc = parse(text, options);
  const nm = normalizeWithMap(text);
  const aligned = nm.text === doc.source;
  const toStart = (o: number): number =>
    aligned ? (nm.start[o] ?? text.length) : Math.min(o, text.length);
  const toEnd = (o: number): number =>
    aligned ? (nm.end[o - 1] ?? text.length) : Math.min(o, text.length);
  const regions: MathRegion[] = [];

  const visitInlines = (inlines: Inline[]): void => {
    for (const il of inlines) {
      if (il.type !== "math") continue;
      if (il.notation === "simple") {
        const rel = divisionColons(doc.source.slice(il.span.start, il.span.end)) ?? [];
        regions.push({
          start: toStart(il.span.start),
          end: toEnd(il.span.end),
          kind: "auto",
          colons: rel.map((c) => toStart(il.span.start + c)),
        });
      } else {
        regions.push({
          start: toStart(il.span.start),
          end: toEnd(il.span.end),
          kind: "latex",
          colons: [],
        });
      }
    }
  };
  const visit = (blocks: Block[]): void => {
    for (const b of blocks) {
      switch (b.type) {
        case "paragraph":
        case "heading":
          visitInlines(b.inlines);
          break;
        case "list":
          for (const it of b.items) visitInlines(it.inlines);
          break;
        case "task":
          visit(b.blocks);
          break;
        case "math":
          regions.push({
            start: toStart(b.span.start),
            end: toEnd(b.span.end),
            kind: "display",
            colons: [],
          });
          break;
        case "arithmetic":
          regions.push({
            start: toStart(b.span.start),
            end: toEnd(b.span.end),
            kind: "rechnen",
            colons: [],
          });
          break;
        default:
          break;
      }
    }
  };
  visit(doc.blocks);
  return regions.sort((a, b) => a.start - b.start);
}
