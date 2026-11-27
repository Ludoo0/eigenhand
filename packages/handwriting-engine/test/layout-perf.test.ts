import { expect, test } from "bun:test";
import { parse } from "@gng/markup";
import { createDemoLibrary, layout } from "../src/index.ts";

// Spec 04 §9: 1 Seite A4 (~1.500 Zeichen) ≤ 100 ms, 10 Seiten ≤ 1 s
const lib = createDemoLibrary(3);
const target = {
  kind: "paper",
  paper: { kind: "ruled", lineatur: "adult", marginMm: 0 },
  size: { widthMm: 210, heightMm: 297 },
} as const;

const text = (n: number): string => {
  const words =
    "Heute schreiben wir einen langen Text über Bäume, Flüsse und Berge im Sommer. Kinder lernen gern neue Wörter".split(
      " ",
    );
  let s = "";
  for (let i = 0; s.length < n; i++)
    s += `${words[i % words.length]}${i % 80 === 79 ? "\n\n" : " "}`;
  return s.slice(0, n).trim();
};

function median(fn: () => void, runs: number): number {
  for (let i = 0; i < 3; i++) fn();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)] as number;
}

test("Performance: 1 Seite A4 < 100 ms, 10 Seiten < 1 s", () => {
  const one = parse(text(1500));
  const ten = parse(text(15000));
  const pages1 = layout(one, target, lib, {}, 1).doc.pages.length;
  const pages10 = layout(ten, target, lib, {}, 1).doc.pages.length;
  const m1 = median(() => layout(one, target, lib, {}, 1), 10);
  const m10 = median(() => layout(ten, target, lib, {}, 1), 5);
  console.log(
    `layout 1.500 Zeichen (${pages1} S.): ${m1.toFixed(1)} ms; 15.000 Zeichen (${pages10} S.): ${m10.toFixed(1)} ms`,
  );
  expect(pages1).toBeLessThanOrEqual(2);
  expect(m1).toBeLessThan(100);
  expect(m10).toBeLessThan(1000);
});
