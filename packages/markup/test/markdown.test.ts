import { describe, expect, test } from "bun:test";
import { MATH_CORPUS } from "../../handwriting-engine/test/math-corpus.ts";
import type { Block, Document, Inline, MarkdownConversionKind } from "../src/index.ts";
import { parse } from "../src/index.ts";

const inlinesOf = (b: Block | undefined): Inline[] =>
  b && (b.type === "paragraph" || b.type === "heading") ? b.inlines : [];

const flat = (inlines: Inline[]): string =>
  inlines
    .map((i) => (i.type === "text" ? i.text : i.type === "math" ? `$${i.tex}$` : "\n"))
    .join("");

const kinds = (d: Document): MarkdownConversionKind[] => (d.conversions ?? []).map((c) => c.kind);

/** Text des ersten Absatzes/der ersten Überschrift. */
const firstText = (src: string): string => flat(inlinesOf(parse(src).blocks[0]));

describe("Markdown: Hervorhebung", () => {
  test("**fett** wird Text ohne Marker", () => {
    const d = parse("**fett**");
    const i = inlinesOf(d.blocks[0]);
    expect(i).toHaveLength(1);
    const t = i[0];
    expect(t?.type === "text" && t.text).toBe("fett");
    expect(t?.type === "text" && t.marks).toBeUndefined();
    expect(t?.span).toEqual({ start: 0, end: 8 });
    expect(d.conversions).toEqual([{ kind: "bold", span: { start: 0, end: 8 } }]);
  });

  test("*kursiv* und _kursiv_", () => {
    const d = parse("*k* und _k_");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("k und k");
    expect(kinds(d)).toEqual(["italic", "italic"]);
  });

  test("***x*** ist bold", () => {
    const d = parse("***x***");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("x");
    expect(kinds(d)).toEqual(["bold"]);
  });

  test("__text__ bleibt Unterstreichung ohne Conversion", () => {
    const d = parse("__u__");
    const t = inlinesOf(d.blocks[0])[0];
    expect(t?.type === "text" && t.marks).toEqual(["underline"]);
    expect(d.conversions).toEqual([]);
  });

  test("Hervorhebung im Satz", () => {
    expect(firstText("Das ist **wichtig** und *schön*.")).toBe("Das ist wichtig und schön.");
  });
});

describe("Markdown: Schutzregeln", () => {
  const unchanged: [string, string][] = [
    ["a * b * c", "a * b * c"],
    ["a_i_j", "a_i_j"],
    ["my_var_name", "my_var_name"],
    ["Haus**tür**", "Haus**tür**"],
    ["*3*", "*3*"],
    ["Escape \\*x\\*", "Escape *x*"],
    ["\\[x\\]", "[x]"],
    ["\\`", "`"],
    ["\\|", "|"],
    ["\\_", "_"],
    ["|x| = 3 und |y|", "|x| = 3 und |y|"],
  ];
  for (const [src, out] of unchanged) {
    test(`unverändert: ${JSON.stringify(src)}`, () => {
      const d = parse(src);
      expect(flat(inlinesOf(d.blocks[0]))).toBe(out);
      expect(d.conversions).toEqual([]);
    });
  }

  test("Escapes zusammen", () => {
    const d = parse("\\*x\\* \\[x\\] \\` \\| \\_");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("*x* [x] ` | _");
    expect(d.conversions).toEqual([]);
  });

  test("2*3*4 und x_1 bleiben Mathe", () => {
    for (const src of ["2*3*4", "x_1"]) {
      const d = parse(src);
      expect(inlinesOf(d.blocks[0]).map((i) => i.type)).toEqual(["math"]);
      expect(d.conversions).toEqual([]);
    }
  });

  test("- * Liste bleibt Listeneintrag mit Text", () => {
    const d = parse("- * Liste");
    const b = d.blocks[0];
    expect(b?.type).toBe("list");
    if (b?.type === "list") expect(flat(b.items[0]?.inlines ?? [])).toBe("* Liste");
    expect(d.conversions).toEqual([]);
  });

  test("$…$ bleibt unverändert", () => {
    for (const [src, tex] of [
      ["$a*b*c$", "a*b*c"],
      ["$x_1_2$", "x_1_2"],
    ] as const) {
      const d = parse(src);
      const m = inlinesOf(d.blocks[0])[0];
      expect(m?.type === "math" && m.tex).toBe(tex);
      expect(d.conversions).toEqual([]);
    }
  });

  test("HTML-Schutz: a<b>c und 3 < 4 > 2", () => {
    for (const src of ["a<b>c", "3 < 4 > 2"]) {
      const d = parse(src);
      expect(flat(inlinesOf(d.blocks[0])).replace(/\$/g, "")).toBe(src);
      expect(d.conversions).toEqual([]);
    }
  });
});

describe("Markdown: Links, Bilder, Code", () => {
  test("[Text](url)", () => {
    const d = parse("[Text](http://a.de/x)");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("Text");
    expect(d.conversions).toEqual([{ kind: "link", span: { start: 0, end: 21 } }]);
  });

  test("Link mit Klammern in der URL", () => {
    const d = parse("[T](http://a.de/x_(1))");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("T");
    expect(d.conversions).toEqual([{ kind: "link", span: { start: 0, end: 22 } }]);
  });

  test("![alt](bild)", () => {
    const d = parse("![alt](b.png)");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("alt");
    expect(d.conversions).toEqual([{ kind: "image", span: { start: 0, end: 13 } }]);
  });

  test("Inhalt wird weiter geparst: [**a**](u)", () => {
    const d = parse("[**a**](u)");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("a");
    expect(kinds(d).sort()).toEqual(["bold", "link"]);
  });

  test("`code` wörtlich", () => {
    const d = parse("`code`");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("code");
    expect(d.conversions).toEqual([{ kind: "code", span: { start: 0, end: 6 } }]);
  });

  test("Doppelte Backticks", () => {
    const d = parse("`` a ` b ``");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("a ` b");
    expect(kinds(d)).toEqual(["code"]);
  });

  test("Code-Inhalt wird nicht als Markdown erkannt", () => {
    const d = parse("`**x**`");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("**x**");
    expect(kinds(d)).toEqual(["code"]);
  });

  test("Codeblock mit Sprache und ohne", () => {
    const a = parse("```js\nx = 1\n```");
    expect(a.blocks).toHaveLength(1);
    expect(flat(inlinesOf(a.blocks[0]))).toBe("x = 1");
    expect(a.conversions).toEqual([{ kind: "code_block", span: { start: 0, end: 15 } }]);
    const b = parse("```\nx\n```");
    expect(flat(inlinesOf(b.blocks[0]))).toBe("x");
    expect(b.conversions).toEqual([{ kind: "code_block", span: { start: 0, end: 9 } }]);
  });

  test("```rechnen bleibt Arithmetik ohne Conversion", () => {
    const d = parse("```rechnen\n1+1\n```");
    expect(d.blocks[0]?.type).toBe("arithmetic");
    expect(d.conversions).toEqual([]);
  });
});

describe("Markdown: Zitate und Überschriften", () => {
  test("> Zitat", () => {
    const d = parse("> Zitat");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("Zitat");
    expect(d.conversions).toEqual([{ kind: "quote", span: { start: 0, end: 2 } }]);
  });

  test("verschachtelt > > x", () => {
    const d = parse("> > x");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("x");
    expect(kinds(d)).toEqual(["quote"]);
  });

  test("> # Titel ist Überschrift", () => {
    const d = parse("> # Titel");
    expect(d.blocks[0]?.type).toBe("heading");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("Titel");
    expect(kinds(d)).toEqual(["quote"]);
  });

  test("> - a ist Liste", () => {
    const d = parse("> - a");
    expect(d.blocks[0]?.type).toBe("list");
    expect(kinds(d)).toEqual(["quote"]);
  });

  test(">> allein bleibt Seitenumbruch", () => {
    const d = parse(">>");
    expect(d.blocks[0]?.type).toBe("newpage");
    expect(d.conversions).toEqual([]);
  });

  test("#### wird Überschrift Ebene 2", () => {
    const b = parse("#### X").blocks[0];
    expect(b?.type === "heading" && b.level).toBe(2);
  });
});

describe("Markdown: Tabellen", () => {
  test("GFM-Tabelle mit Rand-Pipes", () => {
    const d = parse("| a | b |\n|---|:-:|\n| 1 | 2 |");
    expect(d.blocks).toHaveLength(1);
    const i = inlinesOf(d.blocks[0]);
    expect(i.filter((x) => x.type === "break")).toHaveLength(1);
    expect(flat(i)).toBe("a   b\n1   2");
    expect(kinds(d)).toEqual(["table"]);
    expect(d.conversions?.[0]?.span).toEqual({ start: 0, end: 29 });
  });

  test("Tabelle ohne Rand-Pipes", () => {
    const d = parse("a | b\n--- | ---\n1 | 2");
    expect(d.blocks).toHaveLength(1);
    expect(flat(inlinesOf(d.blocks[0]))).toBe("a   b\n1   2");
    expect(kinds(d)).toEqual(["table"]);
  });

  test("ohne Trennzeile kein Tabellenumbau", () => {
    const d = parse("|x| = 3 und |y|");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("|x| = 3 und |y|");
    expect(d.conversions).toEqual([]);
  });
});

describe("Markdown: HTML", () => {
  test("<br> wird break", () => {
    const d = parse("a<br>b");
    expect(inlinesOf(d.blocks[0]).map((i) => i.type)).toEqual(["text", "break", "text"]);
    expect(kinds(d)).toEqual(["html"]);
  });

  test("<u>/<ins> unterstrichen, <s>/<del> durchgestrichen", () => {
    const d = parse("<u>x</u> <ins>y</ins> <s>a</s> <del>b</del>");
    const marks = inlinesOf(d.blocks[0]).flatMap((i) =>
      i.type === "text" && i.marks ? [`${i.text}:${i.marks.join()}`] : [],
    );
    expect(marks).toEqual(["x:underline", "y:underline", "a:strike", "b:strike"]);
    expect(kinds(d)).toEqual(["html", "html", "html", "html"]);
  });

  test("<span class> entfernt, Inhalt bleibt", () => {
    const d = parse('<span class="q">s</span>');
    expect(flat(inlinesOf(d.blocks[0]))).toBe("s");
    expect(kinds(d)).toEqual(["html", "html"]);
  });

  test("<div> allein in Zeile: kein leerer Umbruch", () => {
    const d = parse("<div>\ntext");
    expect(d.blocks).toHaveLength(1);
    expect(flat(inlinesOf(d.blocks[0]))).toBe("text");
  });

  test("Kommentar entfällt", () => {
    const d = parse("<!-- c -->x");
    expect(flat(inlinesOf(d.blocks[0]))).toBe("x");
    expect(kinds(d)).toEqual(["html"]);
  });
});

describe("Markdown: conversions", () => {
  test("bei normalem Text leer, aber gesetzt", () => {
    expect(parse("Ganz normaler Text.").conversions).toEqual([]);
    expect(parse("").conversions).toEqual([]);
  });

  test("sortiert nach span.start, Span beginnt mit Marker", () => {
    const src = "[l](u) und `c` **b** ![i](x) <u>h</u>";
    const d = parse(src);
    const starts = (d.conversions ?? []).map((c) => c.span.start);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    const lead: Record<string, string> = {
      bold: "**",
      link: "[",
      image: "!",
      code: "`",
      html: "<",
    };
    expect(kinds(d)).toEqual(["link", "code", "bold", "image", "html"]);
    for (const c of d.conversions ?? []) {
      expect(d.source.slice(c.span.start, c.span.end).startsWith(lead[c.kind] ?? "?")).toBe(true);
    }
  });
});

describe("Markdown: Mathe-Korpus", () => {
  for (const task of MATH_CORPUS) {
    test(`Korpus ${task.id}: keine Conversions`, () => {
      expect(parse(task.text).conversions).toEqual([]);
    });
  }
});
