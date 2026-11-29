import type { ParseOptions } from "./ast.ts";

/**
 * Mathe-Hilfen (Spec 03 §4.1/§4.2): Erkennung der Alltagsnotation, Übersetzung nach TeX
 * und Prüfung der TeX-Teilmenge. Reine Funktionen, isomorph, werfen nie.
 */

// ---------------------------------------------------------------------------
// Erkennung von Token-Clustern (REQ-MKP-010)
// ---------------------------------------------------------------------------

const NUM = String.raw`\d[\d.,]*\d|\d`;
const ATOM_CORE = String.raw`(?:\d+[ ]\d+/\d+(?!\d)|${NUM}|pi(?!\p{L})|sqrt\([^()\n]*\)|root\([^()\n]*\)|√(?:${NUM}|\p{L}(?!\p{L})|\([^()\n]*\))|\p{L}(?!\p{L}))`;
const SCRIPT = String.raw`[\^_][-−]?(?:\([^()\n]*\)|${NUM}|\p{L}(?!\p{L}))`;
const ATOM = String.raw`(?:(?:sin|cos|tan|log|ln)[ \t]?)?\(*${ATOM_CORE}\)*(?:${SCRIPT}){0,2}`;
const OP = String.raw`(?:->|=>|<=|>=|!=|~=|[+\-−*·×÷/:=<>]|(?<=[\d)][ \t]+)x(?=[ \t]+[\d(]))`;
/**
 * Verbindung zweier Atome: Operator (mit beliebigem Leerraum) oder implizites Mal ohne
 * Leerzeichen – Klammer direkt nach Ziffer/Variable/Klammer (`3(x - 2)`, `(a+b)(a-b)`) oder
 * einzelne Variable direkt nach einer Ziffer (`2x`).
 */
const JOIN = String.raw`(?:[ \t]*${OP}[ \t]*[-−]?|(?<=[\d\p{L})])(?=\()|(?<=\d)(?=\p{L}(?!\p{L})))`;
const CLUSTER = new RegExp(
  String.raw`(?<![\p{L}\d_])${ATOM}(?:${JOIN}${ATOM})*(?![\p{L}\d])`,
  "gu",
);

/**
 * Konservative Kontextregeln gegen Fehltreffer (Spec 03 §4.1 „Uneindeutige Fälle bleiben Text“):
 * - ohne Ziffer und ohne `=` kein Mathe (`m/s`, `km/h`, `a/b` → Text; `$…$` erzwingt Mathe)
 * - nur `-` ohne Leerzeichen und ohne `=` (Telefonnummern `0171-123`, Bereiche `2019-2020`, `S. 3-4`)
 * - Zahl mit führender Null und ≥ 3 Ziffern (`0171/123456`, Vorwahlen)
 */
function looksLikeText(c: string): boolean {
  const hasEq = /[=<>≤≥≠]/u.test(c);
  if (!/\d/u.test(c) && !hasEq) return true;
  if (!hasEq && /^[\d-]+$/u.test(c)) return true;
  if (/(?<![\d.,])0\d{2,}/u.test(c)) return true;
  return false;
}
const FAST = /[/^_=+\-−*·×÷:<>√]| x |sqrt\(|root\(/u;
const HAS_OP = /[/^_=+\-−*·×÷:<>√]|sqrt\(|root\(|(?<=\d[ \t]+)x(?=[ \t]+[\d(])/u;
const HAS_VAR = /\d|(?<!\p{L})\p{L}(?!\p{L})/u;

export interface AutoCluster {
  /** Beginn im untersuchten String */
  start: number;
  /** Ende (exklusiv) */
  end: number;
  /** Offsets (relativ zum untersuchten String) der als „geteilt“ gelesenen Doppelpunkte */
  colons: number[];
}

const isBlank = (c: string | undefined): boolean => c === " " || c === "\t";

/**
 * Doppelpunkt-Kontextregel: Division nur mit Leerzeichen auf beiden Seiten oder in einem
 * Cluster mit `=`. `null`, wenn ein Doppelpunkt nicht als Division gelesen werden kann
 * (z. B. Uhrzeit `12:30`) – dann ist das ganze Cluster Text.
 */
export function divisionColons(cluster: string): number[] | null {
  const hasEq = cluster.includes("=");
  const colons: number[] = [];
  for (let i = 0; i < cluster.length; i++) {
    if (cluster[i] !== ":") continue;
    if (!(hasEq || (isBlank(cluster[i - 1]) && isBlank(cluster[i + 1])))) return null;
    colons.push(i);
  }
  return colons;
}

/** Schneidet unpaarige Klammern am Rand ab; liefert den neuen Bereich. */
function trimUnbalanced(c: string): [number, number] {
  const stack: number[] = [];
  const bad = new Set<number>();
  for (let i = 0; i < c.length; i++) {
    if (c[i] === "(") stack.push(i);
    else if (c[i] === ")") {
      if (stack.length > 0) stack.pop();
      else bad.add(i);
    }
  }
  for (const s of stack) bad.add(s);
  let a = 0;
  let b = c.length;
  while (a < b && bad.has(a)) a++;
  while (b > a && bad.has(b - 1)) b--;
  return [a, b];
}

/** Findet Alltagsnotations-Cluster in einem Textstück ohne Marker/`$`/Escapes. */
export function findAutoMath(s: string): AutoCluster[] {
  const out: AutoCluster[] = [];
  if (!FAST.test(s)) return out;
  CLUSTER.lastIndex = 0;
  for (let m = CLUSTER.exec(s); m !== null; m = CLUSTER.exec(s)) {
    const [a, b] = trimUnbalanced(m[0]);
    const c = m[0].slice(a, b);
    if (c === "" || !HAS_OP.test(c) || !HAS_VAR.test(c) || looksLikeText(c)) continue;
    const colons = divisionColons(c);
    if (colons === null) continue;
    const start = m.index + a;
    out.push({ start, end: m.index + b, colons: colons.map((k) => start + k) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Alltagsnotation -> TeX
// ---------------------------------------------------------------------------

type TokKind = "atom" | "op" | "slash" | "lp" | "rp" | "caret" | "under" | "sqrt" | "lit";

interface Tok {
  k: TokKind;
  /** fertiges TeX (bzw. Ausgabestück) */
  v: string;
  /** Leerraum vor dem Token */
  sp: boolean;
  /** Leerraum nach dem Token */
  spA: boolean;
}

const FUNCS = new Set(["sin", "cos", "tan", "log", "ln"]);
const RE_INT = /\d+/y;
const RE_NUM = /\d+(?:[.,]\d+)*/y;
const RE_WORD = /\p{L}+/uy;
const RE_ROOT = /root\(([^(),]*),([^()]*)\)/y;
const MAX_DEPTH = 40;

function tokenize(src: string, opts: ParseOptions, depth: number): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  let sp = false;
  const times = opts.timesSign === "×" ? " \\times " : " \\cdot ";
  const push = (k: TokKind, v: string, len: number): void => {
    const nx = src[i + len];
    toks.push({ k, v, sp, spA: nx !== undefined && /\s/.test(nx) });
    sp = false;
    i += len;
  };
  while (i < src.length) {
    const ch = src[i] as string;
    if (/\s/.test(ch)) {
      sp = true;
      i++;
      continue;
    }
    if (ch >= "0" && ch <= "9") {
      RE_INT.lastIndex = i;
      const ip = RE_INT.exec(src) as RegExpExecArray;
      // Gemischte Zahl „2 1/3“: Ganzzahl, genau ein Leerzeichen, Zähler, „/“, Nenner (ohne Backtracking)
      if (src[i + ip[0].length] === " ") {
        const j = i + ip[0].length + 1;
        RE_INT.lastIndex = j;
        const num = RE_INT.exec(src);
        if (num && src[j + num[0].length] === "/") {
          RE_INT.lastIndex = j + num[0].length + 1;
          const den = RE_INT.exec(src);
          if (den) {
            const len = ip[0].length + 1 + num[0].length + 1 + den[0].length;
            push("atom", `${ip[0]}\\frac{${num[0]}}{${den[0]}}`, len);
            continue;
          }
        }
      }
      RE_NUM.lastIndex = i;
      const m = RE_NUM.exec(src) as RegExpExecArray;
      push("atom", m[0].replace(/,/g, "{,}"), m[0].length);
      continue;
    }
    if (/\p{L}/u.test(ch)) {
      RE_WORD.lastIndex = i;
      const w = (RE_WORD.exec(src) as RegExpExecArray)[0];
      const prev = toks[toks.length - 1];
      if (
        w === "x" &&
        sp &&
        prev &&
        ((prev.k === "atom" && /[\d}]$/.test(prev.v)) || prev.k === "rp") &&
        /^\s+[\d(]/.test(src.slice(i + 1))
      ) {
        push("op", times, 1);
      } else if (w === "sqrt") {
        push("sqrt", "sqrt", 4);
      } else if (w === "root") {
        RE_ROOT.lastIndex = i;
        const r = RE_ROOT.exec(src);
        if (r && depth < 3) {
          const n = convert((r[1] as string).trim(), opts, depth + 1);
          const x = convert((r[2] as string).trim(), opts, depth + 1);
          push("atom", `\\sqrt[${n}]{${x}}`, r[0].length);
        } else {
          push("atom", "\\text{root}", 4);
        }
      } else if (w === "pi") {
        push("atom", "\\pi", 2);
      } else if (FUNCS.has(w)) {
        push("atom", `\\${w}`, w.length);
      } else if ([...w].length === 1) {
        push("atom", w, w.length);
      } else {
        push("atom", `\\text{${w}}`, w.length);
      }
      continue;
    }
    const two = src.slice(i, i + 2);
    const rel: Record<string, string> = {
      "->": " \\rightarrow ",
      "=>": " \\Rightarrow ",
      "<=": " \\le ",
      ">=": " \\ge ",
      "!=": " \\ne ",
      "~=": " \\approx ",
    };
    if (rel[two] !== undefined) {
      push("op", rel[two] as string, 2);
      continue;
    }
    switch (ch) {
      case "+":
      case "=":
      case ":":
      case "<":
      case ">":
        push("op", ch, 1);
        break;
      case "-":
      case "−":
        push("op", "-", 1);
        break;
      case "*":
      case "·":
        push("op", times, 1);
        break;
      case "×":
        push("op", " \\times ", 1);
        break;
      case "÷":
        push("op", " \\div ", 1);
        break;
      case "/":
        push("slash", "/", 1);
        break;
      case "(":
        push("lp", "(", 1);
        break;
      case ")":
        push("rp", ")", 1);
        break;
      case "^":
        push("caret", "^", 1);
        break;
      case "_":
        push("under", "_", 1);
        break;
      case "√":
        push("sqrt", "√", 1);
        break;
      case "%":
        push("lit", "\\%", 1);
        break;
      case "°":
        push("lit", "^{\\circ}", 1);
        break;
      case "{":
        push("lit", "\\{", 1);
        break;
      case "}":
        push("lit", "\\}", 1);
        break;
      case "#":
      case "&":
      case "$":
        push("lit", `\\${ch}`, 1);
        break;
      case "\\":
        i++;
        break;
      default:
        push("lit", ch, 1);
    }
  }
  return toks;
}

/** Hängt `piece` an; trennt einen Befehl wie `\pi` von einem folgenden Buchstaben. */
function join(out: string, piece: string): string {
  return /\\[a-zA-Z]+$/.test(out) && /^[a-zA-Z]/.test(piece) ? `${out} ${piece}` : out + piece;
}

interface Factor {
  tex: string;
  /** bei geklammerten Gruppen: Inhalt ohne Klammern (für Bruch/Wurzel/Hochzahl) */
  inner?: string;
}

function convert(expr: string, opts: ParseOptions, depth: number): string {
  if (depth > 3) return expr;
  const toks = tokenize(expr, opts, depth);
  let pos = 0;
  let level = 0;
  const startsFactor = (t: Tok | undefined): boolean =>
    t !== undefined && (t.k === "atom" || t.k === "lp" || t.k === "sqrt");
  const sp = (t: Tok): string => (t.sp ? " " : "");

  function group(): Factor {
    pos++; // "("
    if (level >= MAX_DEPTH) return { tex: "(", inner: "(" };
    level++;
    const inner = seq(true).trim();
    level--;
    if (toks[pos]?.k === "rp") {
      pos++;
      return { tex: `(${inner})`, inner };
    }
    return { tex: `(${inner}`, inner };
  }

  function scriptArg(): string {
    const t = toks[pos];
    if (!t) return "";
    if (t.k === "lp") return group().inner as string;
    let sign = "";
    if (t.k === "op" && (t.v === "-" || t.v === "+")) {
      sign = t.v;
      pos++;
    }
    const a = toks[pos];
    if (a?.k === "atom") {
      pos++;
      return sign + a.v;
    }
    return sign;
  }

  function factorBase(): Factor {
    const t = toks[pos] as Tok;
    if (t.k === "lp") return group();
    pos++;
    if (t.k === "sqrt") {
      const nx = toks[pos];
      if (nx?.k === "lp") return { tex: `\\sqrt{${group().inner}}` };
      if (nx !== undefined && (nx.k === "atom" || nx.k === "sqrt")) {
        const f = factorBase();
        return { tex: `\\sqrt{${f.inner ?? f.tex}}` };
      }
      return { tex: "\\sqrt{}" };
    }
    return { tex: t.v };
  }

  function factor(): Factor {
    const f = factorBase();
    let tex = f.tex;
    let inner = f.inner;
    for (let t = toks[pos]; t && (t.k === "caret" || t.k === "under"); t = toks[pos]) {
      pos++;
      tex += `${t.k === "caret" ? "^" : "_"}{${scriptArg()}}`;
      inner = undefined;
    }
    return inner === undefined ? { tex } : { tex, inner };
  }

  function seq(stop: boolean): string {
    let out = "";
    while (pos < toks.length) {
      const t = toks[pos] as Tok;
      if (t.k === "rp") {
        if (stop) return out;
        pos++;
        out += `${sp(t)})`;
      } else if (startsFactor(t)) {
        let f = factor();
        for (
          let s = toks[pos];
          s?.k === "slash" && !s.sp && !s.spA && startsFactor(toks[pos + 1]);
          s = toks[pos]
        ) {
          pos++;
          const d = factor();
          f = { tex: `\\frac{${f.inner ?? f.tex}}{${d.inner ?? d.tex}}` };
        }
        out = join(out, sp(t) + f.tex);
      } else {
        pos++;
        if (t.k === "caret" || t.k === "under") {
          if (t.k === "under") out += `${sp(t)}\\_`;
        } else {
          out = join(out, sp(t) + t.v);
        }
      }
    }
    return out;
  }

  return seq(false).replace(/ {2,}/g, " ").trim();
}

/**
 * Übersetzt die Alltagsnotation (Spec 03 §4.1) nach TeX. Wirft nie; bei Unklarem wird das
 * Zeichen wörtlich übernommen.
 */
export function simpleToTex(expr: string, options: ParseOptions = {}): string {
  try {
    return convert(expr, options, 0);
  } catch {
    return expr;
  }
}

// ---------------------------------------------------------------------------
// TeX-Prüfung (REQ-MKP-011/012)
// ---------------------------------------------------------------------------

export interface TexIssue {
  /** Offset relativ zum TeX-String */
  offset: number;
  length: number;
  command: string;
  message: string;
}

const GREEK_LOWER = [
  "alpha",
  "beta",
  "gamma",
  "delta",
  "epsilon",
  "varepsilon",
  "zeta",
  "eta",
  "theta",
  "vartheta",
  "iota",
  "kappa",
  "lambda",
  "mu",
  "nu",
  "xi",
  "omicron",
  "pi",
  "varpi",
  "rho",
  "varrho",
  "sigma",
  "varsigma",
  "tau",
  "upsilon",
  "phi",
  "varphi",
  "chi",
  "psi",
  "omega",
];
const GREEK_UPPER = [
  "Gamma",
  "Delta",
  "Theta",
  "Lambda",
  "Xi",
  "Pi",
  "Sigma",
  "Upsilon",
  "Phi",
  "Psi",
  "Omega",
];
const ALLOWED_WORDS = [
  "frac",
  "dfrac",
  "tfrac",
  "sqrt",
  "cdot",
  "times",
  "div",
  "pm",
  "mp",
  "le",
  "leq",
  "ge",
  "geq",
  "ne",
  "neq",
  "approx",
  "equiv",
  "rightarrow",
  "Rightarrow",
  "to",
  "leftarrow",
  "Leftarrow",
  "leftrightarrow",
  "Leftrightarrow",
  "sum",
  "int",
  "infty",
  "prod",
  "left",
  "right",
  "text",
  "mathrm",
  "overline",
  "underline",
  "angle",
  "perp",
  "parallel",
  "degree",
  "circ",
  "sin",
  "cos",
  "tan",
  "log",
  "ln",
  "lim",
  "quad",
  "qquad",
  "cdots",
  "ldots",
  "dots",
  "lt",
  "gt",
  ...GREEK_LOWER,
  ...GREEK_UPPER,
];
const ALLOWED = new Set(ALLOWED_WORDS);
/** erlaubte Ein-Zeichen-Befehle: Leerräume und maskierte Sonderzeichen */
const ALLOWED_SYMBOLS = new Set([",", ";", ":", "!", " ", "{", "}", "%", "$", "#", "_", "\\"]);
const RE_CMD = /[a-zA-Z]+/y;
const DELIMS = new Set(["(", ")", "[", "]", "|", "."]);

export function validateTex(tex: string): TexIssue[] {
  const issues: TexIssue[] = [];
  const open: number[] = [];
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i];
    const code = tex.charCodeAt(i);
    if (code < 0x20 && c !== "\n" && c !== "\t") {
      // z. B. `\f` (Seitenvorschub) aus einem JS-String "\frac" ohne doppelten Backslash
      issues.push({
        offset: i,
        length: 1,
        command: `U+${code.toString(16).toUpperCase().padStart(4, "0")}`,
        message: `Steuerzeichen U+${code.toString(16).toUpperCase().padStart(4, "0")} in der Formel (Backslash verloren?)`,
      });
    } else if (c === "{") {
      open.push(i);
    } else if (c === "}") {
      if (open.pop() === undefined) {
        issues.push({
          offset: i,
          length: 1,
          command: "}",
          message: "Schließende Klammer } ohne öffnende",
        });
      }
    } else if (c === "\\") {
      RE_CMD.lastIndex = i + 1;
      const m = RE_CMD.exec(tex);
      if (m) {
        const name = `\\${m[0]}`;
        const end = i + 1 + m[0].length;
        if (!ALLOWED.has(m[0])) {
          issues.push({
            offset: i,
            length: name.length,
            command: name,
            message: `Der TeX-Befehl ${name} wird nicht unterstützt`,
          });
        } else if (m[0] === "left" || m[0] === "right") {
          let k = end;
          while (tex[k] === " ") k++;
          const d = tex[k];
          const ok =
            (d !== undefined && DELIMS.has(d)) ||
            (d === "\\" && (tex[k + 1] === "{" || tex[k + 1] === "}"));
          if (!ok) {
            issues.push({
              offset: i,
              length: name.length,
              command: name,
              message: `Nach ${name} fehlt ein gültiges Begrenzungszeichen ( ) [ ] \\{ \\} | .`,
            });
          }
        }
        i = end - 1;
      } else {
        const nx = tex[i + 1];
        if (nx === undefined) {
          issues.push({
            offset: i,
            length: 1,
            command: "\\",
            message: "Unvollständiger TeX-Befehl am Ende",
          });
        } else {
          if (!ALLOWED_SYMBOLS.has(nx)) {
            issues.push({
              offset: i,
              length: 2,
              command: `\\${nx}`,
              message: `Der TeX-Befehl \\${nx} wird nicht unterstützt`,
            });
          }
          i++;
        }
      }
    }
  }
  for (const o of open) {
    issues.push({
      offset: o,
      length: 1,
      command: "{",
      message: "Öffnende Klammer { wird nie geschlossen",
    });
  }
  return issues.sort((a, b) => a.offset - b.offset);
}
