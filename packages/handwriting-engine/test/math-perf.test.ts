/**
 * Performance des Mathe-Layouts (Spec 04 §9: <= 15 ms je Formel mittlerer Komplexität, warm).
 * Schwellen sind absichtlich großzügig (Desktop, CI soll nicht flackern); die Messwerte stehen im Log.
 */
import { expect, test } from "bun:test";
import { isMathSupportLoaded, loadMathSupport } from "../src/index.ts";
import { median, run, SQUARED } from "./math-helpers.ts";

const BS = "\\";

/** 15 Formeln mittlerer Komplexität (Brüche, Wurzeln, Potenzen, Klammern, griechische Buchstaben). */
function page(variant: number): string {
  const n = variant;
  const f = [
    `$${BS}frac{${n + 3}}{4} + ${BS}frac{1}{8} = ${BS}frac{${n + 7}}{8}$`,
    `$${BS}sqrt{${n + 16}} = 4 ${BS}cdot ${BS}pi$`,
    `$x^2 + 2xy + y^2 = (x + y)^2 + ${n}$`,
    `$${BS}left( ${BS}frac{a}{b} + 1 ${BS}right) ${BS}cdot ${n + 2}$`,
    `$${BS}alpha + ${BS}beta + ${BS}gamma = 180 - ${n}$`,
    `$a_{${n}}^2 + b_{${n}}^2 = c^2$`,
    `$${BS}sqrt[3]{${n + 27}} = 3 ${BS}le 5$`,
    `$A = ${BS}pi r^2 + ${n}$`,
    `$${BS}frac{x + ${n}}{2} - ${BS}frac{x - 1}{3} = 1$`,
    `$(a + b)(a - b) = a^2 - b^2 + ${n}$`,
    `$2x + ${n} = 11 ${BS}Rightarrow x = 4$`,
    `$${BS}frac{${n + 1}}{${n + 2}} ${BS}cdot ${BS}frac{3}{5}$`,
    `$V = a ${BS}cdot b ${BS}cdot c = ${n + 24}$`,
    `$${BS}sqrt{x^2 + y^2} ${BS}ge ${n}$`,
    `$ ${n + 12} ${BS}div 3 + 4 ${BS}cdot 5 = ${n + 24}$`,
  ];
  return f.map((s, i) => `Aufgabe ${i + 1}: ${s}`).join("\n\n");
}
const FORMULAS = 15;

test("Mathe-Performance: Kaltstart, warm, mit TeX-Cache-Miss", async () => {
  const alreadyLoaded = isMathSupportLoaded();
  const t0 = performance.now();
  await loadMathSupport();
  const tLoad = performance.now() - t0;
  const t1 = performance.now();
  run(`Kalt: $${BS}frac{977}{4}$`, SQUARED, 1);
  const tFirst = performance.now() - t1;

  // warm: gleiche Seite, TeX-Cache gefüllt (Wiederholung beim Bearbeiten/Vorschau)
  const same = page(1);
  for (let i = 0; i < 3; i++) run(same, SQUARED, 1);
  // Plausibilität: wirklich gesetzt (Formeln-Glyphen vorhanden, keine Warnungen, eine Seite)
  const probe = run(same, SQUARED, 1);
  expect(probe.events.filter((e) => e.source === "math").length).toBeGreaterThan(150);
  expect(probe.warnings.filter((w) => w.code !== "missing_glyph")).toEqual([]);
  expect(probe.doc.pages.length).toBeLessThanOrEqual(2);
  const warm: number[] = [];
  for (let i = 0; i < 20; i++) {
    const t = performance.now();
    const r = run(same, SQUARED, 1);
    warm.push(performance.now() - t);
    expect(r.warnings.filter((w) => w.code === "unsupported_tex")).toEqual([]);
  }

  // Cache-Miss: jede Ausführung mit neuen Zahlen, also neuem TeX (erste Eingabe einer Formel)
  const miss: number[] = [];
  for (let i = 0; i < 20; i++) {
    const text = page(100 + i * 7);
    const t = performance.now();
    run(text, SQUARED, 1);
    miss.push(performance.now() - t);
  }

  const mWarm = median(warm);
  const mMiss = median(miss);
  console.log(
    `math-perf: loadMathSupport ${tLoad.toFixed(0)} ms${alreadyLoaded ? " (schon geladen)" : ""}, erste Formel ${tFirst.toFixed(0)} ms; ` +
      `Seite mit ${FORMULAS} Formeln warm: ${mWarm.toFixed(1)} ms (${(mWarm / FORMULAS).toFixed(2)} ms/Formel), ` +
      `mit TeX-Cache-Miss: ${mMiss.toFixed(1)} ms (${(mMiss / FORMULAS).toFixed(2)} ms/Formel); Ziel Spec 04 §9: <= 15 ms/Formel`,
  );

  // großzügige Schwellen (Ziel laut Spec: 15 ms/Formel warm)
  expect(mWarm / FORMULAS).toBeLessThan(30);
  expect(mMiss / FORMULAS).toBeLessThan(60);
  if (!alreadyLoaded) expect(tLoad + tFirst).toBeLessThan(5000);
}, 120_000);
