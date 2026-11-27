import { beforeAll, describe, expect, test } from "bun:test";
import { parse } from "@gng/markup";
import { createDemoLibrary, layout, loadMathSupport } from "../src/index.ts";
import { convertTex } from "../src/math/support.ts";

const lib = createDemoLibrary(1);
const target = {
  kind: "paper",
  paper: { kind: "blank" },
  size: { widthMm: 210, heightMm: 297 },
} as const;

beforeAll(() => loadMathSupport());

describe("MathJax-Fehler enden als Warnung, nie als Ausnahme", () => {
  test('"\\f" (Seitenvorschub statt Backslash) → unsupported_tex statt „range[4]“-Absturz', () => {
    // Absichtlich KEIN doppelter Backslash: "\frac" ist im JS-String U+000C + "rac".
    const text = "$\frac{a}{b}$";
    expect(text.charCodeAt(1)).toBe(0x0c);
    const ast = parse(text);
    expect(ast.warnings.map((w) => w.code)).toEqual(["unsupported_tex"]);
    const r = layout(ast, target, lib, {}, 1);
    expect(r.warnings.map((w) => w.code)).toEqual(["unsupported_tex"]);
    expect(r.warnings[0]?.message).toContain("Steuerzeichen U+000C");
    expect(r.warnings[0]?.message).not.toContain("range[4]");
    // Text-Fallback ohne Steuerzeichen und ohne Platzhalter
    expect(r.doc.pages[0]?.strokes.length).toBeGreaterThan(0);
  });

  test("korrekt maskiertes \\frac setzt ohne Warnung", () => {
    const r = layout(parse(String.raw`$\frac{a}{b}$`), target, lib, {}, 1);
    expect(r.warnings).toEqual([]);
  });

  test("unbekannter Befehl \\foo → unsupported_tex, Fallback-Text ohne Backslash-Platzhalter", () => {
    const r = layout(parse(String.raw`$\foo$`), target, lib, {}, 1);
    expect(r.warnings.map((w) => w.code)).toEqual(["unsupported_tex"]);
    expect(r.warnings[0]?.message).toContain(String.raw`\foo`);
  });

  test("convertTex: Fehler als Error-Wert, MathJax bleibt danach benutzbar", () => {
    const bad = convertTex("\u000crac{1}{2}", false);
    expect(bad).toBeInstanceOf(Error);
    const unknown = convertTex(String.raw`\foo`, false);
    expect(unknown).toBeInstanceOf(Error);
    expect((unknown as Error).message).toContain(String.raw`\foo`);
    const ok = convertTex(String.raw`\frac{1}{2}`, false);
    expect(ok).not.toBeInstanceOf(Error);
    expect(ok).not.toBeNull();
  });

  test("Grenzfälle werfen nie", () => {
    const inputs = [
      "$$",
      "$ $",
      String.raw`$\frac{1}{$`,
      String.raw`$}{$`,
      String.raw`$\left( x$`,
      String.raw`$\sqrt[$`,
      String.raw`$^^^$`,
      String.raw`$x_{_{_{1}}}$`,
      "$\u0000\u0001$",
      String.raw`$$\begin{matrix}a\end{matrix}$$`,
      "3/0 = ?",
      "sqrt() + root(,) = 1",
    ];
    for (const t of inputs) {
      expect(() => layout(parse(t), target, lib, {}, 1)).not.toThrow();
    }
  });
});
