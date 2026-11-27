import { expect, test } from "bun:test";
import { strokesToInkml } from "../src/services/inkml.ts";

/** Kleiner Wohlgeformtheits-Check: Tag-Stapel, keine rohen `<`/`&` im Text. */
function expectWellFormed(xml: string): void {
  const body = xml.replace(/^<\?xml[^>]*\?>/, "");
  const stack: string[] = [];
  const re = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+="[^"<&]*")*)\s*(\/?)>|([^<]+)/g;
  let pos = 0;
  for (const m of body.matchAll(re)) {
    expect(m.index).toBe(pos);
    pos += m[0].length;
    if (m[5] !== undefined) {
      expect(m[5]).not.toMatch(/&(?!(amp|lt|gt|quot|apos);)/);
    } else if (m[1]) {
      expect(stack.pop()).toBe(m[2]);
    } else if (!m[4]) {
      stack.push(m[2] as string);
    }
  }
  expect(pos).toBe(body.length);
  expect(stack).toEqual([]);
}

const stroke = (withP: boolean) => ({
  points: [
    { x: 1, y: 2.12345, t: 0, ...(withP ? { p: 0.5 } : {}) },
    { x: 1.5, y: 2.5, t: 8 },
    { x: 1e-7, y: 3, t: 16, ...(withP ? { p: 1, tiltX: 10, tiltY: -5 } : {}) },
  ],
});

test("InkML: Grundstruktur, Kanäle, Traces, Escaping", () => {
  const xml = strokesToInkml({
    title: "T & <Titel>",
    cells: [
      { label: `<&">`, cellKey: "a'b", strokes: [stroke(true), stroke(true)] },
      { label: "b", cellKey: "b", strokes: [stroke(true)] },
    ],
  });
  expect(xml).toContain('<ink xmlns="http://www.w3.org/2003/InkML">');
  expect(xml).toContain("<definitions>");
  expect(xml).toContain('<context xml:id="ctx0">');
  expect(xml).toContain("<traceFormat>");
  expect(xml).toContain('<channel name="F"');
  expect(xml).toContain('<channel name="OTx"');
  expect(xml.match(/<traceGroup /g)?.length).toBe(2);
  expect(xml.match(/<trace /g)?.length).toBe(3);
  expect(xml).toContain("&lt;&amp;&quot;&gt;");
  expect(xml).not.toContain("e-");
  expect(xml).toContain("1 2.123 0 0.5 * *");
  expect(xml).toContain("1.5 2.5 8 * * *");
  const first = /<trace [^>]*>([^<]*)<\/trace>/.exec(xml)?.[1] ?? "";
  expect(first.split(",").length).toBe(3);
  expectWellFormed(xml);
});

test("InkML: ohne Druck/Neigung keine F/OT-Kanäle", () => {
  const xml = strokesToInkml({ cells: [{ label: "a", cellKey: "a", strokes: [stroke(false)] }] });
  expect(xml).not.toContain('name="F"');
  expect(xml).not.toContain("OTx");
  expect(xml).toContain("1 2.123 0,");
});
