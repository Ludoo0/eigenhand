import { describe, expect, test } from "bun:test";
import type { ArithRow, Block, Inline } from "../src/index.ts";
import {
  findMathRegions,
  normalize,
  normalizeWithMap,
  parse,
  simpleToTex,
  validateTex,
} from "../src/index.ts";

type Para = Extract<Block, { type: "paragraph" }>;
type Arith = Extract<Block, { type: "arithmetic" }>;

const inlines = (s: string): Inline[] => (parse(s).blocks[0] as Para).inlines;
/** Text -> Liste aus "T:text" bzw. "M:tex" */
const shape = (s: string): string[] =>
  inlines(s).map((i) =>
    i.type === "text" ? `T:${i.text}` : i.type === "math" ? `M:${i.tex}` : "BR",
  );
const mathCount = (s: string) => inlines(s).filter((i) => i.type === "math").length;
const cellsOf = (r: ArithRow | undefined) => (r?.kind === "digits" ? r.cells : null);

describe("simpleToTex (Spec 03 §4.1)", () => {
  const cases: [string, string][] = [
    ["3/4", "\\frac{3}{4}"],
    ["3 / 4", "3 / 4"],
    ["1 3/4", "1\\frac{3}{4}"],
    ["(a+b)/2", "\\frac{a+b}{2}"],
    ["2^3", "2^{3}"],
    ["x^(n+1)", "x^{n+1}"],
    ["x_1", "x_{1}"],
    ["a_(n)", "a_{n}"],
    ["2^3/4", "\\frac{2^{3}}{4}"],
    ["sqrt(9)", "\\sqrt{9}"],
    ["√9", "\\sqrt{9}"],
    ["root(3, 8)", "\\sqrt[3]{8}"],
    ["3 * 4", "3 \\cdot 4"],
    ["3 · 4", "3 \\cdot 4"],
    ["3 x 4", "3 \\cdot 4"],
    ["12 : 3", "12 : 3"],
    ["12:3=4", "12:3=4"],
    ["5 - 3", "5 - 3"],
    ["5 − 3", "5 - 3"],
    ["a<=b", "a \\le b"],
    ["a>=b", "a \\ge b"],
    ["a!=b", "a \\ne b"],
    ["a~=b", "a \\approx b"],
    ["a->b", "a \\rightarrow b"],
    ["a=>b", "a \\Rightarrow b"],
    ["pi/2", "\\frac{\\pi}{2}"],
    ["2*pi*r", "2 \\cdot \\pi \\cdot r"],
    ["12,5", "12{,}5"],
    ["sin(x) = 0", "\\sin(x) = 0"],
    ["5 %", "5 \\%"],
    ["3/4 + 1/4 = 1", "\\frac{3}{4} + \\frac{1}{4} = 1"],
    ["1/(x+1)", "\\frac{1}{x+1}"],
  ];
  for (const [input, tex] of cases) {
    test(input, () => expect(simpleToTex(input)).toBe(tex));
  }
  test("timesSign ×", () => {
    expect(simpleToTex("3*4", { timesSign: "×" })).toBe("3 \\times 4");
    expect(simpleToTex("3 x 4", { timesSign: "×" })).toBe("3 \\times 4");
  });
  test("wirft nie, übernimmt Unklares wörtlich", () => {
    for (const s of ["", "(((", ")))", "^", "x^", "sqrt", "√", "//", "root(", "\\", "a&b", "und"]) {
      expect(() => simpleToTex(s)).not.toThrow();
    }
    expect(simpleToTex("(".repeat(500) + "1")).toBeString();
    expect(simpleToTex("(a")).toBe("(a");
  });
});

describe("Alltagsnotation im Text (REQ-MKP-010)", () => {
  test("Akzeptanz: 3/4 + 1/4 = 1 ist ein math-Knoten mit zwei \\frac", () => {
    const il = inlines("3/4 + 1/4 = 1");
    expect(il).toHaveLength(1);
    const m = il[0] as Extract<Inline, { type: "math" }>;
    expect(m.type).toBe("math");
    expect(m.notation).toBe("simple");
    expect(m.tex.match(/\\frac/g)).toHaveLength(2);
  });
  test("und/oder bleibt Text", () => {
    expect(shape("und/oder")).toEqual(["T:und/oder"]);
    expect(shape("Mal so und/oder so")).toEqual(["T:Mal so und/oder so"]);
  });
  test("Satzende-Punkt und Kommas gehören nicht zum Cluster", () => {
    expect(shape("Rechne 3+4=7.")).toEqual(["T:Rechne ", "M:3+4=7", "T:."]);
    expect(shape("Es sind 3/4, 5 und 2")).toEqual(["T:Es sind ", "M:\\frac{3}{4}", "T:, 5 und 2"]);
    expect(shape("Ist 12,5 + 3,5 = 16?")).toEqual(["T:Ist ", "M:12{,}5 + 3{,}5 = 16", "T:?"]);
  });
  test("Kontextregel Doppelpunkt", () => {
    expect(mathCount("12 : 3 = 4")).toBe(1);
    expect(mathCount("12:3=4")).toBe(1);
    expect(mathCount("12:30 Uhr")).toBe(0);
    expect(mathCount("Um 12:30 - 14:00 Uhr")).toBe(0);
    expect(shape("Aufgabe 3: Rechne")).toEqual(["T:Aufgabe 3: Rechne"]);
    expect(shape("Aufgabe 3: 4 Äpfel")).toEqual(["T:Aufgabe 3: 4 Äpfel"]);
  });
  test("bleibt Text", () => {
    for (const s of [
      "z.B. das",
      "die x-Achse",
      "Am 27.11.2026 ist es soweit",
      "Es sind 5 % davon",
      "Winkel 90° ist recht",
      "Ein Satz ohne alles",
      "e-mail und U-Bahn",
      "3/4tel",
    ]) {
      expect(mathCount(s)).toBe(0);
    }
  });
  test("Aufgabe a) am Zeilenanfang ist Aufgabe, nicht Mathe", () => {
    const doc = parse("a) 3 + 4 = 7");
    const t = doc.blocks[0] as Extract<Block, { type: "task" }>;
    expect(t.type).toBe("task");
    const p = t.blocks[0] as Para;
    expect(p.inlines).toHaveLength(1);
    expect(p.inlines[0]?.type).toBe("math");
  });
  test("Mehr Fälle: Wurzel, Potenz, Klammern, x als Mal", () => {
    expect(shape("Es gilt sqrt(9) = 3 ok")).toEqual(["T:Es gilt ", "M:\\sqrt{9} = 3", "T: ok"]);
    expect(shape("Setze x^2 ein")).toEqual(["T:Setze ", "M:x^{2}", "T: ein"]);
    expect(shape("Wert (z. B. 3+4) hier")).toEqual(["T:Wert (z. B. ", "M:3+4", "T:) hier"]);
    expect(shape("3 x 4 = 12")).toEqual(["M:3 \\cdot 4 = 12"]);
    expect(shape("1 3/4 + 2")).toEqual(["M:1\\frac{3}{4} + 2"]);
  });
  test("Escape nimmt ein Zeichen aus", () => {
    expect(mathCount("3 \\* 4")).toBe(0);
    expect(shape("3 \\* 4")).toEqual(["T:3 * 4"]);
  });
  test("Cluster gehen nicht über Marker und $ hinweg", () => {
    expect(shape("3 + __4__")).toEqual(["T:3 + ", "T:4"]);
    expect(mathCount("3 + __4__")).toBe(0);
    expect(mathCount("a ~~+~~ b")).toBe(0);
    expect(shape("1/2 $x^2$ 3/4").filter((s) => s.startsWith("M:"))).toEqual([
      "M:\\frac{1}{2}",
      "M:x^2",
      "M:\\frac{3}{4}",
    ]);
  });
  test("in Überschrift, Liste und Aufgabe", () => {
    const doc = parse("# Brüche 1/2\n\n- 2+2=4\n\na) 5*5");
    const h = doc.blocks[0] as Extract<Block, { type: "heading" }>;
    expect(h.inlines.map((i) => i.type)).toEqual(["text", "math"]);
    const l = doc.blocks[1] as Extract<Block, { type: "list" }>;
    expect(l.items[0]?.inlines[0]?.type).toBe("math");
  });
  test("math-Spans zeigen exakt auf den Quelltext", () => {
    const src = "Hi 3/4 + 1/4 = 1, __und__ x^2 oder $a+b$ ok\nZeile 2+2=4.";
    const doc = parse(src);
    const p = doc.blocks[0] as Para;
    const sl = p.inlines
      .filter((i) => i.type === "math")
      .map((i) => doc.source.slice(i.span.start, i.span.end));
    expect(sl).toEqual(["3/4 + 1/4 = 1", "x^2", "$a+b$", "2+2=4"]);
    for (const i of p.inlines) {
      if (i.type === "text" && !i.marks)
        expect(doc.source.slice(i.span.start, i.span.end)).toBe(i.text);
    }
  });
  test("math in Unterstreichung behält exakten Span", () => {
    const doc = parse("__3/4__");
    const m = (doc.blocks[0] as Para).inlines[0] as Inline;
    expect(m.type).toBe("math");
    expect(doc.source.slice(m.span.start, m.span.end)).toBe("3/4");
  });
});

describe("TeX-Prüfung (REQ-MKP-011/012)", () => {
  test("erlaubte Befehle ohne Issue", () => {
    expect(validateTex("\\frac{x^2}{\\sqrt{y}}")).toEqual([]);
    expect(validateTex("\\sqrt[3]{8} \\cdot \\pi \\alpha \\Omega \\varepsilon")).toEqual([]);
    expect(validateTex("\\left( \\frac{a}{b} \\right) \\left\\{ x \\right.")).toEqual([]);
    expect(
      validateTex("a\\,b\\;c\\ d \\% \\{ \\} \\text{ab} \\overline{x} \\sum \\int \\infty"),
    ).toEqual([]);
  });
  test("unbekannt/begin/matrix und Klammern", () => {
    const iss = validateTex("a \\begin{matrix} 1 \\end{matrix}");
    expect(iss.map((i) => i.command)).toEqual(["\\begin", "\\end"]);
    expect(iss[0]).toMatchObject({ offset: 2, length: 6 });
    expect(validateTex("\\foo")[0]?.command).toBe("\\foo");
    expect(validateTex("\\matrix")).toHaveLength(1);
    expect(validateTex("{a")[0]).toMatchObject({ command: "{", offset: 0 });
    expect(validateTex("a}")[0]).toMatchObject({ command: "}", offset: 1 });
    expect(validateTex("\\left x")).toHaveLength(1);
    expect(validateTex("a\\")).toHaveLength(1);
  });
  test("Akzeptanz: $\\frac{x^2}{\\sqrt{y}}$ ohne Warnung", () => {
    expect(parse("$\\frac{x^2}{\\sqrt{y}}$").warnings).toEqual([]);
  });
  test("Akzeptanz: $\\begin{matrix}…$ erzeugt Warnung mit Position, Knoten bleibt", () => {
    const src = "Text $\\begin{matrix} a \\end{matrix}$ Ende";
    const doc = parse(src);
    const w = doc.warnings.filter((x) => x.code === "unsupported_tex");
    expect(w).toHaveLength(2);
    expect(doc.source.slice(w[0]?.span?.start, w[0]?.span?.end)).toBe("\\begin");
    expect((doc.blocks[0] as Para).inlines.some((i) => i.type === "math")).toBe(true);
  });
  test("Display-Mathe: Warnung zeigt auf den Befehl", () => {
    const doc = parse("$$\n  x \\foo y\n$$");
    expect(doc.blocks[0]?.type).toBe("math");
    const w = doc.warnings[0];
    expect(w?.code).toBe("unsupported_tex");
    expect(doc.source.slice(w?.span?.start, w?.span?.end)).toBe("\\foo");
  });
});

describe("```rechnen (Spec 03 §4.3)", () => {
  const block = (s: string) => parse(s).blocks[0] as Arith;

  test("Golden: Addition mit Übertragszeile", () => {
    const doc = parse("```rechnen\nü  1\n  345\n+ 128\n-----\n  473\n```");
    const b = doc.blocks[0] as Arith;
    expect(b.type).toBe("arithmetic");
    expect(b.auto).toBeUndefined();
    expect(doc.warnings).toEqual([]);
    expect(b.rows.map((r) => r.kind)).toEqual(["digits", "digits", "digits", "line", "digits"]);
    expect(cellsOf(b.rows[0])).toEqual([null, null, null, "1"]);
    expect((b.rows[0] as { small?: boolean }).small).toBe(true);
    expect(cellsOf(b.rows[1])).toEqual([null, null, "3", "4", "5"]);
    expect(cellsOf(b.rows[2])).toEqual(["+", null, "1", "2", "8"]);
    expect((b.rows[2] as { op?: string }).op).toBe("+");
    expect(b.rows[3]).toMatchObject({ kind: "line", from: 0, to: 4 });
    expect(cellsOf(b.rows[4])).toEqual([null, null, "4", "7", "3"]);
    expect(doc.source.slice(b.rows[2]?.span?.start, b.rows[2]?.span?.end)).toBe("+ 128");
    expect(doc.source.slice(b.span.start, b.span.end)).toBe(doc.source);
  });

  test("Golden: Multiplikation", () => {
    const b = block("```rechnen\n 123 · 45\n ────────\n    492\n    615\n ────────\n   5535\n```");
    expect(b.rows).toHaveLength(6);
    expect(cellsOf(b.rows[0])).toEqual(["1", "2", "3", null, "·", null, "4", "5"]);
    expect(b.rows[1]).toMatchObject({ kind: "line", from: 0, to: 7 });
    expect(cellsOf(b.rows[2])).toEqual([null, null, null, "4", "9", "2"]);
    expect(cellsOf(b.rows[3])).toEqual([null, null, null, "6", "1", "5"]);
    expect(b.rows[4]).toMatchObject({ kind: "line", from: 0, to: 7 });
    expect(cellsOf(b.rows[5])).toEqual([null, null, "5", "5", "3", "5"]);
  });

  test("Golden: Division", () => {
    const b = block("```rechnen\n 156 : 12 = 13\n-12\n ──\n  36\n -36\n ───\n   0\n```");
    // gemeinsamer Einzug ist 0 (Zeile „-12“), die Kopfzeile behält ihr führendes Leerfeld
    expect(cellsOf(b.rows[0])).toEqual([
      null,
      "1",
      "5",
      "6",
      null,
      ":",
      null,
      "1",
      "2",
      null,
      "=",
      null,
      "1",
      "3",
    ]);
    expect(b.rows[1]).toMatchObject({ kind: "digits", op: "-" });
    expect(cellsOf(b.rows[1])).toEqual(["-", "1", "2"]);
    expect(b.rows[2]).toMatchObject({ kind: "line", from: 1, to: 2 });
    expect(cellsOf(b.rows[4])).toEqual([null, "-", "3", "6"]);
    expect(b.rows[4]).toMatchObject({ op: "-" });
    expect(b.rows[5]).toMatchObject({ kind: "line", from: 1, to: 3 });
    expect(cellsOf(b.rows[6])).toEqual([null, null, null, "0"]);
  });

  test("gemeinsamer Einzug, doppelter Strich, * -> ·, leere Zeilen", () => {
    const b = block("```rechnen\n    12 * 3\n\n    ======\n    36\n```");
    expect(b.rows).toHaveLength(3);
    expect(cellsOf(b.rows[0])).toEqual(["1", "2", null, "·", null, "3"]);
    expect(b.rows[1]).toMatchObject({ kind: "line", from: 0, to: 5, double: true });
    expect(cellsOf(b.rows[2])).toEqual(["3", "6"]);
  });

  test("auto: Layout untereinander, nichts berechnet", () => {
    const doc = parse("```rechnen auto\n345 + 128 = 473\n```");
    const b = doc.blocks[0] as Arith;
    expect(b.auto).toBe(true);
    expect(doc.warnings).toEqual([]);
    expect(b.rows.map((r) => r.kind)).toEqual(["digits", "digits", "line", "digits"]);
    expect(cellsOf(b.rows[0])).toEqual([null, "3", "4", "5"]);
    expect(cellsOf(b.rows[1])).toEqual(["+", "1", "2", "8"]);
    expect(b.rows[2]).toMatchObject({ kind: "line", from: 0, to: 3 });
    expect(cellsOf(b.rows[3])).toEqual([null, "4", "7", "3"]);
    // falsches Ergebnis wird übernommen, nicht korrigiert
    const wrong = block("```rechnen auto\n2 + 2 = 5\n```");
    expect(cellsOf(wrong.rows[3])).toEqual([null, "5"]);
  });

  test("auto: mehrere Summanden und Minus", () => {
    const b = block("```rechnen auto\n10 + 5 - 3 = 12\n```");
    expect(b.rows).toHaveLength(5);
    expect(cellsOf(b.rows[0])).toEqual([null, "1", "0"]);
    expect(cellsOf(b.rows[1])).toEqual(["+", null, "5"]);
    expect(cellsOf(b.rows[2])).toEqual(["-", null, "3"]);
    expect(b.rows[2]).toMatchObject({ op: "-" });
    expect(cellsOf(b.rows[4])).toEqual([null, "1", "2"]);
  });

  test("auto passt nicht: Warnung unknown, normaler Block", () => {
    const doc = parse("```rechnen auto\n3 · 4\n```");
    const b = doc.blocks[0] as Arith;
    expect(b.type).toBe("arithmetic");
    expect(b.auto).toBeUndefined();
    expect(doc.warnings.map((w) => w.code)).toEqual(["unknown"]);
    expect(cellsOf(b.rows[0])).toEqual(["3", null, "·", null, "4"]);
  });

  test("Wörter im Block: Zellen plus Warnung unknown", () => {
    const doc = parse("```rechnen\nHallo 12\n```");
    expect(doc.blocks[0]?.type).toBe("arithmetic");
    expect(doc.warnings.map((w) => w.code)).toEqual(["unknown"]);
  });

  test("ungeschlossener Block und leerer Block", () => {
    expect(parse("```rechnen\n12 + 3").blocks[0]?.type).toBe("arithmetic");
    expect(parse("```rechnen\n```").blocks).toEqual([]);
  });
});

describe("findMathRegions", () => {
  test("Arten, Reihenfolge und Doppelpunkte", () => {
    const text = "Rechne 12 : 3 = 4 und $x^2$ und 12:30 Uhr\n\n$$\\pi$$\n\n```rechnen\n 1 + 1\n```";
    const r = findMathRegions(text);
    expect(r.map((x) => x.kind)).toEqual(["auto", "latex", "display", "rechnen"]);
    expect(text.slice(r[0]?.start, r[0]?.end)).toBe("12 : 3 = 4");
    expect(r[0]?.colons.map((c) => text[c])).toEqual([":"]);
    expect(text.slice(r[1]?.start, r[1]?.end)).toBe("$x^2$");
    expect(text.slice(r[2]?.start, r[2]?.end)).toBe("$$\\pi$$");
    expect(text.slice(r[3]?.start, r[3]?.end)).toBe("```rechnen\n 1 + 1\n```");
  });

  test("Offsets beziehen sich auf den Originaltext (\\r\\n, Tab, Zero-width)", () => {
    const text = "Zeile\r\n\tRechne 3/4 + 1/4\r\n\u200bund \u00a03+4=7 $a$";
    const r = findMathRegions(text);
    expect(r.map((x) => text.slice(x.start, x.end))).toEqual(["3/4 + 1/4", "3+4=7", "$a$"]);
    const c = findMathRegions("a\r\n12 : 3 = 4");
    expect(c).toHaveLength(1);
    expect(c[0]?.colons.map((i) => "a\r\n12 : 3 = 4"[i])).toEqual([":"]);
  });

  test("konsistent mit parse(): gleiche Anzahl math-Knoten", () => {
    const text = "# T 1/2\n\n- 2+2=4 und $y$\n\na) x^2 = 4\n\n$$z$$";
    const doc = parse(text);
    let n = 0;
    const count = (il: Inline[]) => {
      for (const i of il) if (i.type === "math") n++;
    };
    for (const b of doc.blocks) {
      if (b.type === "heading" || b.type === "paragraph") count(b.inlines);
      else if (b.type === "list") for (const it of b.items) count(it.inlines);
      else if (b.type === "task") {
        for (const t of b.blocks) if (t.type === "paragraph") count(t.inlines);
      } else if (b.type === "math") n++;
    }
    expect(findMathRegions(text)).toHaveLength(n);
  });

  test("normalizeWithMap stimmt mit normalize() überein", () => {
    for (const s of ["a\r\nb\rc", "x\ty", "„Hi” \"du\" 'a'", "e\u0301x", "a\u200bb\u00adc", ""]) {
      expect(normalizeWithMap(s).text).toBe(normalize(s));
    }
  });
});

test("REQ-MKP-015: parse() mit Mathe-Text < 5 ms für 5.000 Zeichen (Median)", () => {
  const unit =
    "Rechne 3/4 + 1/4 = 1 und 12 : 3 = 4, dann x^2 + y_1 oder (a+b)/2. Um 12:30 Uhr am 27.11.2026 und/oder so.\n- sqrt(9) = 3\n$\\frac{a}{b}$ Text\n\n```rechnen\n  345\n+ 128\n-----\n  473\n```\n\n";
  const text = unit.repeat(Math.ceil(5000 / unit.length)).slice(0, 5000);
  for (let i = 0; i < 10; i++) parse(text);
  const times: number[] = [];
  for (let i = 0; i < 50; i++) {
    const t0 = performance.now();
    parse(text);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[25] as number;
  console.log(`parse (Mathe) median: ${median.toFixed(3)} ms`);
  expect(median).toBeLessThan(5);
});

describe("ReDoS-Härtung", () => {
  const ms = (f: () => unknown): number => {
    const t = performance.now();
    f();
    return performance.now() - t;
  };
  test("root( mit vielen Leerzeichen läuft linear", () => {
    expect(ms(() => simpleToTex(`root(${" ".repeat(50000)}`))).toBeLessThan(200);
    expect(ms(() => simpleToTex(`root(${" ".repeat(200)}`.repeat(500)))).toBeLessThan(200);
  });
  test("root( trimmt beide Gruppen wie zuvor", () => {
    expect(simpleToTex("root( 3 , x )")).toBe(simpleToTex("root(3,x)"));
  });
  test("lange Ziffernfolgen sind linear, gemischte Zahl bleibt", () => {
    expect(ms(() => simpleToTex("9".repeat(100000)))).toBeLessThan(200);
    expect(ms(() => simpleToTex(`${"9".repeat(100000)} `))).toBeLessThan(200);
    expect(simpleToTex("2 1/3")).toBe("2\\frac{1}{3}");
  });
});
