/**
 * Lighthouse-Lauf (mobil) gegen Landingpage und Datenschutzseite (ADR-0025, Abnahme: alle vier Kategorien >= 95).
 * Ohne neue Repo-Abhängigkeit: `bunx lighthouse@<fest>` mit dem Playwright-Chromium.
 *
 *   LH_URL=https://localhost:18443/,https://localhost:18443/privacy bun run lighthouse:landing
 *
 * Umgebung: LH_URL (eine oder mehrere URLs, kommagetrennt; Standard `<STACK_URL>/` und `<STACK_URL>/privacy`), LH_MIN (Standard 95), LH_RUNS (Standard 1,
 * bei mehreren Läufen zählt der Median), LH_OUT (Ordner für die JSON-Berichte, Standard lighthouse-report).
 * Exit 1, wenn eine Kategorie unter LH_MIN liegt oder der Lauf scheitert.
 * Voraussetzung: `bunx playwright install chromium` einmal ausgeführt.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const LIGHTHOUSE_VERSION = "13.6.0";
const STACK = process.env.STACK_URL ?? "https://localhost:18443";
const URLS = (process.env.LH_URL ?? `${STACK}/,${STACK}/privacy`)
  .split(",")
  .map((u) => u.trim())
  .filter(Boolean);
const MIN = Number(process.env.LH_MIN ?? 95);
const RUNS = Math.max(1, Number(process.env.LH_RUNS ?? 1));
const OUT = process.env.LH_OUT ?? "lighthouse-report";
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"] as const;

mkdirSync(OUT, { recursive: true });
const chrome = chromium.executablePath();

type Scores = Record<(typeof CATEGORIES)[number], number>;
let allOk = true;

for (const URL of URLS) {
  const slug =
    new globalThis.URL(URL).pathname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") ||
    "landing";
  const results: Scores[] = [];
  for (let i = 1; i <= RUNS; i++) {
    const file = join(OUT, `${slug}-${i}.json`);
    const proc = Bun.spawn(
      [
        "bunx",
        `lighthouse@${LIGHTHOUSE_VERSION}`,
        URL,
        "--output=json",
        `--output-path=${file}`,
        `--only-categories=${CATEGORIES.join(",")}`,
        "--form-factor=mobile",
        "--chrome-flags=--headless=new --no-sandbox --ignore-certificate-errors",
        "--quiet",
      ],
      { env: { ...process.env, CHROME_PATH: chrome }, stdout: "inherit", stderr: "inherit" },
    );
    if ((await proc.exited) !== 0) {
      console.error(`Lighthouse-Lauf ${i} gescheitert (URL ${URL}, Chrome ${chrome})`);
      process.exit(1);
    }
    const report = JSON.parse(readFileSync(file, "utf8")) as {
      categories: Record<string, { score: number | null }>;
      audits: Record<string, { score: number | null; title: string; scoreDisplayMode: string }>;
    };
    const scores = Object.fromEntries(
      CATEGORIES.map((c) => [c, Math.round((report.categories[c]?.score ?? 0) * 100)]),
    ) as Scores;
    results.push(scores);
    console.log(`Lauf ${i}: ${CATEGORIES.map((c) => `${c} ${scores[c]}`).join(", ")}`);
    const failing = Object.entries(report.audits)
      .filter(([, a]) => a.score !== null && a.score < 0.9 && a.scoreDisplayMode !== "informative")
      .map(([id, a]) => `${id} (${Math.round((a.score ?? 0) * 100)}): ${a.title}`);
    if (failing.length) console.log(`  Auffällige Audits:\n  - ${failing.join("\n  - ")}`);
  }

  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
  const final = Object.fromEntries(
    CATEGORIES.map((c) => [c, median(results.map((r) => r[c]))]),
  ) as Scores;
  console.log(`\nErgebnis (${RUNS === 1 ? "1 Lauf" : `Median aus ${RUNS}`}, mobil, ${URL}):`);
  for (const c of CATEGORIES)
    console.log(`  ${c.padEnd(15)} ${final[c]}${final[c] >= MIN ? "" : "   < " + MIN}`);
  if (!CATEGORIES.every((c) => final[c] >= MIN)) allOk = false;
}
process.exit(allOk ? 0 : 1);
