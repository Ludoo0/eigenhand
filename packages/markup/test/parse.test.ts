import { describe, expect, test } from "bun:test";
import type { Block, Inline } from "../src/index.ts";
import { htmlToText, normalize, parse } from "../src/index.ts";

type Para = Extract<Block, { type: "paragraph" }>;

const texts = (inlines: Inline[]) =>
  inlines.map((i) => (i.type === "text" ? i.text : i.type === "math" ? `$${i.tex}$` : "\n"));

test("parse: Absätze und harte Umbrüche", () => {
  const doc = parse("Zeile 1\nZeile 2\n\nNeuer Absatz");
  expect(doc.blocks).toHaveLength(2);
  const first = doc.blocks[0];
  expect(first?.type).toBe("paragraph");
  if (first?.type === "paragraph")
    expect(first.inlines.map((i) => i.type)).toEqual(["text", "break", "text"]);
});

test("parse: leerer Text ergibt keine Blöcke", () => {
  expect(parse("").blocks).toEqual([]);
});

test("normalize: NFC, Zeilenenden, Tabs, NBSP, Zero-width, Soft-Hyphen", () => {
  expect(normalize("a\r\nb\rc")).toBe("a\nb\nc");
  expect(normalize("a\tb")).toBe("a    b");
  expect(normalize("a b c")).toBe("a b c");
  expect(normalize("é")).toBe("é");
  expect(normalize("a​b﻿c­d")).toBe("abcd");
});

test("normalize: Typografie (Word-Anführungszeichen)", () => {
  expect(normalize("„Hallo”")).toBe("„Hallo“");
  expect(normalize('"Hallo" sagte er (" x")')).toBe("„Hallo“ sagte er („ x“)");
  expect(normalize("‚‘’")).toBe("'''");
  expect(normalize("Ende… –")).toBe("Ende… –");
});

test("parse: Überschriften", () => {
  const doc = parse("# Titel\n## Unter\n### Tiefer\nText");
  expect(doc.blocks.map((b) => b.type)).toEqual(["heading", "heading", "heading", "paragraph"]);
  expect(doc.blocks.map((b) => (b.type === "heading" ? b.level : 0))).toEqual([1, 2, 2, 0]);
  expect(doc.blocks[0]?.span).toEqual({ start: 0, end: 7 });
});

test("parse: Listen und Fortsetzungszeilen", () => {
  const doc = parse("- eins\n* zwei\n  weiter\n- drei\n\n1. a\n2) b");
  const [bullets, ord] = doc.blocks;
  if (bullets?.type !== "list" || ord?.type !== "list") throw new Error("Listen erwartet");
  expect(doc.blocks).toHaveLength(2);
  expect(bullets.ordered).toBe(false);
  expect(bullets.items.map((i) => i.marker)).toEqual(["-", "*", "-"]);
  expect(texts(bullets.items[1]?.inlines ?? [])).toEqual(["zwei", "\n", "weiter"]);
  expect(ord.ordered).toBe(true);
  expect(ord.items.map((i) => i.marker)).toEqual(["1.", "2)"]);
});

test("parse: Task mit hängender Folgezeile", () => {
  const doc = parse("a) Erste\nFolge\nb) Zweite\n1) Liste");
  expect(doc.blocks.map((b) => b.type)).toEqual(["task", "task", "list"]);
  const t = doc.blocks[0] as Extract<Block, { type: "task" }>;
  expect(t.label).toBe("a)");
  const p = t.blocks[0];
  expect(p?.type === "paragraph" && texts(p.inlines)).toEqual(["Erste", "\n", "Folge"]);
});

test("parse: rule, newpage, --- unter Text ist keine Setext-Überschrift", () => {
  const doc = parse("Text\n---\n>>\n***");
  expect(doc.blocks.map((b) => b.type)).toEqual(["paragraph", "rule", "newpage", "rule"]);
});

test("parse: Display-Mathe ein- und mehrzeilig", () => {
  const doc = parse("$$ x^2 $$\n\n$$\n\\frac{a}{b}\n$$");
  expect(doc.blocks).toHaveLength(2);
  expect(doc.blocks[0]).toMatchObject({ type: "math", display: true, tex: "x^2" });
  expect(doc.blocks[1]).toMatchObject({ type: "math", tex: "\\frac{a}{b}" });
});

test("parse: rechnen-Fence wird arithmetic, andere Fences wörtlich", () => {
  const doc = parse("```rechnen\n  345\n+ 128\n```\n\n```\n3/4 code\n```");
  expect(doc.blocks.map((b) => b.type)).toEqual(["arithmetic", "paragraph"]);
  expect(doc.warnings).toHaveLength(0);
  const p = doc.blocks[1] as Para;
  expect(texts(p.inlines)).toEqual(["3/4 code"]);
});

test("parse: Inline-Marks, Kombination, ungeschlossen, snake_case", () => {
  const p = (s: string) => (parse(s).blocks[0] as Para).inlines;
  expect(p("a __b__ c")).toMatchObject([
    { text: "a " },
    { text: "b", marks: ["underline"] },
    { text: " c" },
  ]);
  expect(p("__a ~~b~~__")).toMatchObject([
    { text: "a ", marks: ["underline"] },
    { text: "b", marks: ["underline", "strike"] },
  ]);
  expect(p("ein __offen")).toMatchObject([{ text: "ein __offen" }]);
  expect(p("snake_case_name")).toMatchObject([{ text: "snake_case_name" }]);
  expect(p("x $a+b$ y")).toMatchObject([
    { text: "x " },
    { type: "math", tex: "a+b" },
    { text: " y" },
  ]);
  expect(p("kostet 5 $ nur")).toMatchObject([{ text: "kostet 5 $ nur" }]);
});

test("parse: Escapes", () => {
  const doc = parse("\\# kein Titel \\$5 \\_\\_x\\_\\_ \\\\");
  const b = doc.blocks[0] as Para;
  expect(b.type).toBe("paragraph");
  expect(texts(b.inlines)).toEqual(["# kein Titel $5 __x__ \\"]);
  expect(b.inlines[0]?.span).toEqual({ start: 0, end: doc.source.length });
});

test("parse: Spans", () => {
  const doc = parse("# Hi\n\nab __cd__ ef\ngh");
  const src = doc.source;
  const p = doc.blocks[1] as Para;
  expect(src.slice(p.span.start, p.span.end)).toBe("ab __cd__ ef\ngh");
  const [t1, t2, t3, br, t4] = p.inlines;
  expect(src.slice(t1?.span.start, t1?.span.end)).toBe("ab ");
  expect(src.slice(t2?.span.start, t2?.span.end)).toBe("__cd__");
  expect(src.slice(t3?.span.start, t3?.span.end)).toBe(" ef");
  expect(src.slice(br?.span.start, br?.span.end)).toBe("\n");
  expect(src.slice(t4?.span.start, t4?.span.end)).toBe("gh");
  const doc2 = parse("- a\n  b\n- c");
  const l = doc2.blocks[0] as Extract<Block, { type: "list" }>;
  expect(doc2.source.slice(l.items[0]?.span.start, l.items[0]?.span.end)).toBe("- a\n  b");
  for (const it of l.items[0]?.inlines ?? []) {
    if (it.type === "text") expect(doc2.source.slice(it.span.start, it.span.end)).toBe(it.text);
  }
});

test("parse: Zeilen nur aus Leerzeichen trennen Absätze", () => {
  expect(parse("a\n   \nb").blocks).toHaveLength(2);
});

test("htmlToText: Word-ähnliches HTML ergibt heading und list", () => {
  const html = `<html><head><style>p{margin:0}</style></head><body>
<!--[if gte mso 9]><xml>x</xml><![endif]-->
<h1>Mathe &amp; Co</h1>
<p class=MsoNormal>Rechne <u>genau</u> und <s>nicht</s> <b>fett</b>.<o:p>&nbsp;</o:p></p>
<ul><li>Eins</li><li>Zwei &lt;3</li></ul>
<ol><li>A</li><li>B</li></ol>
<h2>Teil&#x20;2</h2><div>Zeile<br>Umbruch</div>
</body></html>`;
  const text = htmlToText(html);
  expect(text).toBe(
    "# Mathe & Co\n\nRechne __genau__ und ~~nicht~~ fett.\n\n- Eins\n- Zwei <3\n\n1. A\n2. B\n\n## Teil 2\n\nZeile\nUmbruch",
  );
  const doc = parse(text);
  expect(doc.blocks.map((b) => b.type)).toEqual([
    "heading",
    "paragraph",
    "list",
    "list",
    "heading",
    "paragraph",
  ]);
});

test("htmlToText: leeres Unterstrichen und Entities", () => {
  expect(htmlToText("<p>a<u> </u>b&nbsp;c &#39;x&#39;</p>")).toBe("a b c 'x'");
});

test("REQ-MKP-015: parse() < 5 ms für 5.000 Zeichen (Median)", () => {
  const unit =
    "# Titel\n\nEin __wichtiger__ Absatz mit ~~Fehler~~ und $x^2$ drin.\nZweite Zeile.\n\n- Punkt eins\n- Punkt zwei\n  weiter\n\na) Aufgabe hier\n\n";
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
  console.log(`parse median: ${median.toFixed(3)} ms`);
  expect(median).toBeLessThan(5);
});

describe("htmlToText: linear und gründlich", () => {
  test("viele unterminierte Kommentarstarts sind schnell", () => {
    const t = performance.now();
    htmlToText("<!--".repeat(20000));
    expect(performance.now() - t).toBeLessThan(200);
  });
  test("verschachtelte script-Konstrukte hinterlassen kein <script", () => {
    const out = htmlToText("a<scr<script>x</script>ipt>alert(1)</script>b");
    expect(out.toLowerCase()).not.toContain("<script");
  });
  test("unterminierter Kommentar und Block entfernen den Rest", () => {
    expect(htmlToText("<p>vor</p><!-- nie zu")).toBe("vor");
    expect(htmlToText("<p>vor</p><style>p{}")).toBe("vor");
  });
  test("Kommentar und style werden entfernt", () => {
    expect(htmlToText("<p>a<!-- x -->b<style>p{}</style>c</p>")).toBe("abc");
  });
});
