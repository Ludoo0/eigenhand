/**
 * Shaping und Variantenwahl (Spec 04 §3.1–§3.2, REQ-MKP-020/021).
 */
import type { Rng } from "@gng/ink-core";
import {
  type Anchor,
  type CGlyph,
  type CStroke,
  type CVariant,
  constructedDots,
  dotStrokes,
  type Lookup,
  resolveChar,
  shiftStrokes,
} from "./glyphs.ts";

/** Ein Zeichen (Codepoint) des Eingabetexts mit Quellposition. */
export interface CharInfo {
  ch: string;
  /** Quellbereich im `ast.source` */
  start: number;
  end: number;
  /** Bitmaske der Inline-Marks (MARK_UNDERLINE | MARK_STRIKE) */
  marks: number;
}

export const MARK_UNDERLINE = 1;
export const MARK_STRIKE = 2;

/** Teil einer gesetzten Glyphe: Striche in Glyph-Einheiten, skaliert um `s`, verschoben um dx. */
export interface Part {
  strokes: CStroke[];
  dx: number;
  s: number;
  /** vertikaler Versatz in Glyph-Einheiten (hochgestellte Ziffern) */
  dy?: number;
}

export interface ShapedGlyph {
  key: string;
  variantId: string;
  parts: Part[];
  /** Vorschub in Glyph-Einheiten (x-Höhen) */
  advance: number;
  /** Verbindungs-Anker (nur bei unveränderter Einzel-Variante) */
  entry: Anchor | null;
  exit: Anchor | null;
  entryStroke: number;
  exitStroke: number;
  start: number;
  end: number;
  marks: number;
  /** erstes/letztes Quellzeichen (für die Verbindungsregeln) */
  first: string;
  last: string;
}

/**
 * Ringpuffer-Variantenwahl: pro Glyph-Schlüssel werden die letzten min(8, n−1) Varianten
 * gemerkt, gewählt wird gleichverteilt unter den übrigen. Der Zustand gilt pro Block
 * (Block-Lokalität, REQ-ENG-001): Jeder Block startet mit leeren Puffern.
 */
export class VariantPicker {
  private readonly recent = new Map<string, number[]>();
  constructor(private readonly rng: Rng) {}

  pick(g: CGlyph): CVariant {
    const n = g.variants.length;
    if (n === 1) return g.variants[0] as CVariant;
    const id = `${g.kind}:${g.key}`;
    let buf = this.recent.get(id);
    if (!buf) {
      buf = [];
      this.recent.set(id, buf);
    }
    const free: number[] = [];
    for (let i = 0; i < n; i++) if (!buf.includes(i)) free.push(i);
    const idx = free[this.rng.int(free.length)] as number;
    buf.push(idx);
    if (buf.length > Math.min(8, n - 1)) buf.shift();
    return g.variants[idx] as CVariant;
  }
}

export type MissingKind = "substitute" | "placeholder";

export interface ShaperOptions {
  ligatures: boolean;
  onMissing: (c: CharInfo, kind: MissingKind) => void;
}

const PLACEHOLDER_ADVANCE = 0.6;

function single(v: CVariant, key: string, c: CharInfo, last: CharInfo, scale = 1): ShapedGlyph {
  const plain = scale === 1;
  return {
    key,
    variantId: v.id,
    parts: [{ strokes: v.strokes, dx: 0, s: scale }],
    advance: v.advance * scale,
    entry: plain ? v.entry : null,
    exit: plain ? v.exit : null,
    entryStroke: plain ? v.entryStroke : -1,
    exitStroke: plain ? v.exitStroke : -1,
    start: c.start,
    end: last.end,
    marks: c.marks,
    first: c.ch,
    last: last.ch,
  };
}

/** Setzt ein Wort (Folge von Nicht-Leerzeichen) in Glyphen um. */
export class Shaper {
  constructor(
    private readonly lookup: Lookup,
    private readonly picker: VariantPicker,
    private readonly opts: ShaperOptions,
  ) {}

  shapeWord(chars: CharInfo[]): ShapedGlyph[] {
    const out: ShapedGlyph[] = [];
    const { lookup, picker } = this;
    let i = 0;
    while (i < chars.length) {
      const c = chars[i] as CharInfo;
      // Greedy longest match: Trigramm > Bigramm (nur mit connections)
      if (this.opts.ligatures && lookup.ligatureLengths.length > 0) {
        let matched = false;
        for (const len of lookup.ligatureLengths) {
          if (i + len > chars.length) continue;
          let key = "";
          for (let k = 0; k < len; k++) key += (chars[i + k] as CharInfo).ch;
          const g = lookup.ligatures.get(key);
          if (g) {
            out.push(single(picker.pick(g), key, c, chars[i + len - 1] as CharInfo));
            i += len;
            matched = true;
            break;
          }
        }
        if (matched) continue;
      }
      this.shapeChar(c, out);
      i++;
    }
    return out;
  }

  private shapeChar(c: CharInfo, out: ShapedGlyph[]): void {
    const res = resolveChar(this.lookup, c.ch);
    const picker = this.picker;
    switch (res.type) {
      case "direct":
        out.push(single(picker.pick(res.glyph), res.glyph.key, c, c));
        return;
      case "seq":
        for (const g of res.glyphs) {
          const sg = single(picker.pick(g), g.key, c, c);
          sg.first = g.key;
          sg.last = g.key;
          out.push(sg);
        }
        return;
      case "umlaut": {
        const base = picker.pick(res.base);
        const cx = base.bbox.x + base.bbox.w / 2;
        const top = Math.min(base.bbox.y, -1);
        let dots: CStroke[] | null = null;
        if (res.dots) {
          const src = dotStrokes(picker.pick(res.dots));
          if (src) {
            let minX = Number.POSITIVE_INFINITY;
            let maxX = Number.NEGATIVE_INFINITY;
            let maxY = Number.NEGATIVE_INFINITY;
            for (const s of src)
              for (let k = 0; k < s.n; k++) {
                const x = s.xy[2 * k] as number;
                const y = s.xy[2 * k + 1] as number;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y > maxY) maxY = y;
              }
            dots = shiftStrokes(src, cx - (minX + maxX) / 2, top - 0.22 - maxY);
          }
        }
        if (!dots) dots = constructedDots(cx, top);
        out.push({
          key: c.ch,
          variantId: base.id,
          parts: [{ strokes: base.strokes.concat(dots), dx: 0, s: 1 }],
          advance: base.advance,
          entry: null,
          exit: null,
          entryStroke: -1,
          exitStroke: -1,
          start: c.start,
          end: c.end,
          marks: c.marks,
          first: c.ch,
          last: c.ch,
        });
        return;
      }
      case "script": {
        const sg = single(picker.pick(res.glyph), c.ch, c, c, res.scale);
        (sg.parts[0] as Part).dy = res.dy;
        out.push(sg);
        return;
      }
      case "case": {
        this.opts.onMissing(c, "substitute");
        const sg = single(picker.pick(res.glyph), res.glyph.key, c, c, res.scale);
        out.push(sg);
        return;
      }
      case "none":
        this.opts.onMissing(c, "placeholder");
        out.push({
          key: "",
          variantId: "",
          parts: [],
          advance: PLACEHOLDER_ADVANCE,
          entry: null,
          exit: null,
          entryStroke: -1,
          exitStroke: -1,
          start: c.start,
          end: c.end,
          marks: c.marks,
          first: c.ch,
          last: c.ch,
        });
        return;
    }
  }
}
