/**
 * TeX → Boxen über mathjax-full 3 (Spec 04 §6, REQ-ENG-010). Isomorph: liteAdaptor, kein DOM,
 * keine Node-APIs. Wird nur per `loadMathSupport()` dynamisch geladen (eigener Chunk im Web-Bundle).
 *
 * Entscheidung: Wir lesen den SVG-Ausgabebaum als LiteElement-Objekte (kein String-Parsing).
 * Er enthält die fertigen Positionen (transform), die Glyphen mit Codepoint (`data-c`), die
 * MathML-Rolle (`data-mml-node`: mfrac, msqrt, mo …) und Rechtecke für Bruch-/Wurzelstriche.
 * Die interne Wrapper/BBox-API von MathJax ist dagegen undokumentiert und versionsabhängig.
 * Tinten-Boxen der Glyphen kommen aus den Pfad-Koordinaten (Kontrollpunkte, leicht konservativ).
 */
import type { LiteElement } from "mathjax-full/js/adaptors/lite/Element.js";
import { liteAdaptor } from "mathjax-full/js/adaptors/liteAdaptor.js";
import { RegisterHTMLHandler } from "mathjax-full/js/handlers/html.js";
import { TeX } from "mathjax-full/js/input/tex.js";
import { mathjax } from "mathjax-full/js/mathjax.js";
import { SVG } from "mathjax-full/js/output/svg.js";
import "mathjax-full/js/input/tex/base/BaseConfiguration.js";
import "mathjax-full/js/input/tex/ams/AmsConfiguration.js";
import "mathjax-full/js/input/tex/gensymb/GensymbConfiguration.js";
import type {
  MathBox,
  MathClass,
  MathConverter,
  MathGlyphItem,
  MathInk,
  MathItem,
  MathRuleRole,
} from "./types.ts";

const UNITS = 1000;

/** Affine Abbildung ohne Rotation: p → (sx·x + tx, sy·y + ty). */
interface M {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
}

const ID: M = { sx: 1, sy: 1, tx: 0, ty: 0 };

function translate(m: M, a: number, b: number): M {
  return { sx: m.sx, sy: m.sy, tx: m.tx + m.sx * a, ty: m.ty + m.sy * b };
}
function scale(m: M, a: number, b: number): M {
  return { sx: m.sx * a, sy: m.sy * b, tx: m.tx, ty: m.ty };
}

function applyTransform(m: M, attr: string | null | undefined): M {
  if (!attr) return m;
  let out = m;
  const re = /(translate|scale)\(([^)]*)\)/g;
  for (let r = re.exec(attr); r !== null; r = re.exec(attr)) {
    const nums = (r[2] as string)
      .split(/[\s,]+/)
      .filter((s) => s !== "")
      .map(Number);
    const a = nums[0] ?? 0;
    if (r[1] === "translate") out = translate(out, a, nums[1] ?? 0);
    else out = scale(out, a, nums[1] ?? a);
  }
  return out;
}

/** Tinten-Box eines SVG-Pfads (Endpunkte + Kontrollpunkte), lokale Koordinaten. */
function pathBounds(d: string): MathInk | null {
  const tokens = d.match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g);
  if (!tokens) return null;
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  const add = (x: number, y: number) => {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  let cmd = "M";
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let i = 0;
  const num = () => Number(tokens[i++]);
  const isNum = () => i < tokens.length && !/^[A-Za-z]$/.test(tokens[i] as string);
  while (i < tokens.length) {
    if (!isNum()) {
      cmd = tokens[i++] as string;
      if (cmd === "Z" || cmd === "z") {
        cx = sx;
        cy = sy;
        continue;
      }
    }
    if (!isNum()) continue;
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    switch (cmd.toUpperCase()) {
      case "M":
      case "L":
      case "T": {
        cx = ox + num();
        cy = oy + num();
        add(cx, cy);
        if (cmd.toUpperCase() === "M") {
          sx = cx;
          sy = cy;
          cmd = rel ? "l" : "L";
        }
        break;
      }
      case "H":
        cx = ox + num();
        add(cx, cy);
        break;
      case "V":
        cy = oy + num();
        add(cx, cy);
        break;
      case "Q":
      case "S": {
        add(ox + num(), oy + num());
        cx = ox + num();
        cy = oy + num();
        add(cx, cy);
        break;
      }
      case "C": {
        add(ox + num(), oy + num());
        add(ox + num(), oy + num());
        cx = ox + num();
        cy = oy + num();
        add(cx, cy);
        break;
      }
      case "A": {
        i += 5;
        cx = ox + num();
        cy = oy + num();
        add(cx, cy);
        break;
      }
      default:
        i++;
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

function mapInk(m: M, b: MathInk): MathInk {
  const xa = m.sx * b.x0 + m.tx;
  const xb = m.sx * b.x1 + m.tx;
  const ya = m.sy * b.y0 + m.ty;
  const yb = m.sy * b.y1 + m.ty;
  return {
    x0: Math.min(xa, xb),
    x1: Math.max(xa, xb),
    y0: Math.min(ya, yb),
    y1: Math.max(ya, yb),
  };
}

function union(a: MathInk | null, b: MathInk): MathInk {
  if (!a) return { ...b };
  return {
    x0: Math.min(a.x0, b.x0),
    y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
  };
}

// ---------------------------------------------------------------- Zeichen-Normalisierung

const GREEK_UPPER = "ΑΒΓΔΕΖΗΘϴΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ"; // 25 inkl. ϴ an Position 17
const GREEK_LOWER = "αβγδεζηθικλμνξοπρςστυφχψω";
const GREEK_TAIL = "∂ϵϑϰϕϱϖ";
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** Teilstücke großer Klammern → Grundzeichen */
const ASSEMBLY: Record<number, string> = {
  0x239b: "(",
  0x239c: "(",
  0x239d: "(",
  0x239e: ")",
  0x239f: ")",
  0x23a0: ")",
  0x23a1: "[",
  0x23a2: "[",
  0x23a3: "[",
  0x23a4: "]",
  0x23a5: "]",
  0x23a6: "]",
  0x23a7: "{",
  0x23a8: "{",
  0x23a9: "{",
  0x23aa: "{",
  0x23ab: "}",
  0x23ac: "}",
  0x23ad: "}",
  0x23d0: "|",
  0x23b7: "√",
  0x210e: "h",
};

/** Codepoint aus MathJax (`data-c`, Hex) → einfaches Zeichen für die Profil-Suche. */
export function normalizeMathCodepoint(cp: number): string {
  const a = ASSEMBLY[cp];
  if (a) return a;
  if (cp >= 0x1d400 && cp <= 0x1d6a3) return LETTERS[(cp - 0x1d400) % 52] as string;
  if (cp >= 0x1d6a8 && cp <= 0x1d7c9) {
    const k = (cp - 0x1d6a8) % 58;
    if (k < 25) return GREEK_UPPER[k] as string;
    if (k === 25) return "∇";
    if (k < 51) return GREEK_LOWER[k - 26] as string;
    return GREEK_TAIL[k - 51] as string;
  }
  if (cp >= 0x1d7ce && cp <= 0x1d7ff) return String((cp - 0x1d7ce) % 10);
  return String.fromCodePoint(cp);
}

/** Zeichen, die in mover/munder als gezogener Strich gesetzt werden. */
const LINE_CHARS = new Set(["–", "—", "¯", "‾", "_", "―", "─", "−"]);

// ---------------------------------------------------------------- Baum-Durchlauf

const TOKEN_CLASSES = new Set(["mi", "mn", "mo", "mtext"]);

class Walker {
  readonly items: MathItem[] = [];
  constructor(private readonly adaptor: ReturnType<typeof liteAdaptor>) {}

  private children(n: LiteElement): LiteElement[] {
    return this.adaptor
      .childNodes(n)
      .filter((c): c is LiteElement => this.adaptor.kind(c) !== "#text");
  }

  private attr(n: LiteElement, name: string): string | null {
    const v = this.adaptor.getAttribute(n, name);
    return v === undefined || v === null ? null : String(v);
  }

  /** Transformation eines verschachtelten <svg> (x, y, viewBox, width, height). */
  private svgTransform(m: M, n: LiteElement): M {
    const x = Number(this.attr(n, "x") ?? 0) || 0;
    const y = Number(this.attr(n, "y") ?? 0) || 0;
    let out = translate(m, x, y);
    const vb = (this.attr(n, "viewBox") ?? "").split(/[\s,]+/).map(Number);
    const w = Number(this.attr(n, "width"));
    const h = Number(this.attr(n, "height"));
    if (vb.length === 4 && vb.every(Number.isFinite) && w > 0 && h > 0) {
      const vw = vb[2] as number;
      const vh = vb[3] as number;
      if (vw > 0 && vh > 0)
        out = translate(scale(out, w / vw, h / vh), -(vb[0] as number), -(vb[1] as number));
    }
    return out;
  }

  /** Sammelt alle Pfade unter `n` (für zusammengesetzte Operatoren). */
  private collectPaths(n: LiteElement, m: M, out: { cp: number; ink: MathInk }[]): void {
    for (const c of this.children(n)) {
      const k = this.adaptor.kind(c);
      if (k === "path") {
        const d = this.attr(c, "d");
        const cp = Number.parseInt(this.attr(c, "data-c") ?? "", 16);
        const b = d ? pathBounds(d) : null;
        if (b && Number.isFinite(cp))
          out.push({ cp, ink: mapInk(applyTransform(m, this.attr(c, "transform")), b) });
      } else if (k === "g") this.collectPaths(c, applyTransform(m, this.attr(c, "transform")), out);
      else if (k === "svg") this.collectPaths(c, this.svgTransform(m, c), out);
    }
  }

  private glyph(ch: string, cls: MathClass, m: M, ink: MathInk, assembled: boolean): void {
    const item: MathGlyphItem = {
      kind: "glyph",
      ch,
      cls,
      x: m.tx,
      y: m.ty,
      s: Math.abs(m.sy),
      ink,
      assembled,
    };
    this.items.push(item);
  }

  private rule(
    role: MathRuleRole,
    ink: MathInk,
    a: [number, number],
    b: [number, number] | null,
    surd: number,
  ): void {
    this.items.push({
      kind: "rule",
      role,
      x0: ink.x0,
      x1: ink.x1,
      y: (ink.y0 + ink.y1) / 2,
      a,
      b,
      surd,
    });
  }

  /** Operator (mo): alle Pfade zu einer Glyphe zusammenfassen. */
  private operator(
    n: LiteElement,
    m: M,
    lineRole: MathRuleRole | null,
    base: [number, number],
  ): void {
    const paths: { cp: number; ink: MathInk }[] = [];
    this.collectPaths(n, m, paths);
    if (paths.length === 0) return;
    let ink: MathInk | null = null;
    for (const p of paths) ink = union(ink, p.ink);
    const ch = normalizeMathCodepoint((paths[0] as { cp: number }).cp);
    const box = ink as MathInk;
    if (lineRole && LINE_CHARS.has(ch)) {
      this.rule(lineRole, box, base, null, -1);
      return;
    }
    const hasNested = this.children(n).some((c) => this.adaptor.kind(c) === "svg");
    this.glyph(ch, "mo", m, box, paths.length > 1 || hasNested);
  }

  walk(
    n: LiteElement,
    m: M,
    cls: MathClass,
    ctx: {
      role: MathRuleRole | null;
      a: [number, number];
      b: [number, number] | null;
      surd: number;
    },
  ): void {
    const node = this.attr(n, "data-mml-node");
    const here: MathClass = node && TOKEN_CLASSES.has(node) ? (node as MathClass) : cls;
    if (node === "mo") {
      this.operator(n, m, ctx.role === "over" || ctx.role === "under" ? ctx.role : null, ctx.a);
      return;
    }
    const kids = this.children(n);
    if (node === "mfrac" || node === "msqrt" || node === "mroot") {
      const start = this.items.length;
      const bounds: number[] = [];
      let surd = -1;
      let rect: { ink: MathInk } | null = null;
      for (const c of kids) {
        const k = this.adaptor.kind(c);
        if (k === "rect") {
          const ink = this.rectInk(c, m);
          if (ink) rect = { ink };
          continue;
        }
        const before = this.items.length;
        this.walkChild(c, m, here, { role: null, a: [0, 0], b: null, surd: -1 });
        if (node !== "mfrac") {
          for (let i = before; i < this.items.length; i++) {
            const it = this.items[i] as MathItem;
            if (it.kind === "glyph" && it.ch === "√" && this.attr(c, "data-mml-node") === "mo")
              surd = i;
          }
        }
        bounds.push(this.items.length);
      }
      if (rect) {
        const b1 = bounds[0] ?? start;
        if (node === "mfrac") this.rule("frac", rect.ink, [start, b1], [b1, bounds[1] ?? b1], -1);
        else this.rule("sqrt", rect.ink, [start, b1], null, surd);
      }
      return;
    }
    if (node === "mover" || node === "munder" || node === "munderover") {
      const start = this.items.length;
      let first = true;
      let baseEnd = start;
      for (const c of kids) {
        if (first) {
          this.walkChild(c, m, here, { role: null, a: [0, 0], b: null, surd: -1 });
          baseEnd = this.items.length;
          first = false;
          continue;
        }
        const role: MathRuleRole = node === "munder" ? "under" : "over";
        this.walkChild(c, m, here, { role, a: [start, baseEnd], b: null, surd: -1 });
      }
      return;
    }
    for (const c of kids) this.walkChild(c, m, here, ctx);
  }

  private rectInk(c: LiteElement, m: M): MathInk | null {
    const x = Number(this.attr(c, "x") ?? 0);
    const y = Number(this.attr(c, "y") ?? 0);
    const w = Number(this.attr(c, "width") ?? 0);
    const h = Number(this.attr(c, "height") ?? 0);
    if (!(w > 0) || !Number.isFinite(x + y + h)) return null;
    return mapInk(applyTransform(m, this.attr(c, "transform")), {
      x0: x,
      y0: y,
      x1: x + w,
      y1: y + h,
    });
  }

  private walkChild(
    c: LiteElement,
    m: M,
    cls: MathClass,
    ctx: {
      role: MathRuleRole | null;
      a: [number, number];
      b: null | [number, number];
      surd: number;
    },
  ): void {
    const k = this.adaptor.kind(c);
    if (k === "g") this.walk(c, applyTransform(m, this.attr(c, "transform")), cls, ctx);
    else if (k === "svg") this.walk(c, this.svgTransform(m, c), cls, ctx);
    else if (k === "path") {
      const d = this.attr(c, "d");
      const cp = Number.parseInt(this.attr(c, "data-c") ?? "", 16);
      const b = d ? pathBounds(d) : null;
      if (!b || !Number.isFinite(cp)) return;
      const pm = applyTransform(m, this.attr(c, "transform"));
      this.glyph(normalizeMathCodepoint(cp), cls, pm, mapInk(pm, b), false);
    } else if (k === "rect") {
      const ink = this.rectInk(c, m);
      if (ink) this.rule(ctx.role ?? "over", ink, ctx.a, null, -1);
    }
  }
}

/** Einheiten 1/1000 em → em */
function toEm(box: MathBox): MathBox {
  const f = 1 / UNITS;
  const ink = (b: MathInk): MathInk => ({ x0: b.x0 * f, y0: b.y0 * f, x1: b.x1 * f, y1: b.y1 * f });
  return {
    width: box.width * f,
    ascent: box.ascent * f,
    descent: box.descent * f,
    items: box.items.map((it) =>
      it.kind === "glyph"
        ? { ...it, x: it.x * f, y: it.y * f, ink: ink(it.ink) }
        : { ...it, x0: it.x0 * f, x1: it.x1 * f, y: it.y * f },
    ),
  };
}

/** Erzeugt den Konverter (eine MathJax-Instanz, wird wiederverwendet: Spec 04 §9). */
export function createMathJaxConverter(): MathConverter {
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  const doc = mathjax.document("", {
    InputJax: new TeX({
      packages: ["base", "ams", "gensymb"],
      // Fehler nicht als rotes merror setzen, sondern werfen (→ Warnung + Text-Fallback)
      formatError: (_jax: unknown, err: Error) => {
        throw err;
      },
    }),
    OutputJax: new SVG({ fontCache: "none" }),
  });
  return (tex: string, display: boolean): MathBox => {
    const container = doc.convert(tex, { display }) as LiteElement;
    const svg = adaptor.childNodes(container).find((c) => adaptor.kind(c) === "svg") as
      | LiteElement
      | undefined;
    if (!svg) throw new Error("MathJax lieferte kein SVG");
    const vb = String(adaptor.getAttribute(svg, "viewBox") ?? "0 0 0 0")
      .split(/[\s,]+/)
      .map(Number);
    const walker = new Walker(adaptor);
    walker.walk(svg, ID, "other", { role: null, a: [0, 0], b: null, surd: -1 });
    const minY = vb[1] ?? 0;
    const h = vb[3] ?? 0;
    return toEm({
      items: walker.items,
      width: vb[2] ?? 0,
      ascent: -minY,
      descent: h + minY,
    });
  };
}
