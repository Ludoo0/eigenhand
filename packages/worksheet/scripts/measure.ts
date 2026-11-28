/**
 * Messskript Felderkennung (Spec 05 §5, REQ-PAP-020/021): Trefferquote und Zeit pro Seite.
 *
 *   bun packages/worksheet/scripts/measure.ts [--report] [--only=<gruppe>] [--verbose]
 *
 * Gruppen: `real` (fixtures/private/worksheets/<slug>/<slug>.pdf + <slug>.truth.json, fehlt still),
 * `synth` (synthetisch digital), `scan` (synthetisch gerastert, Bild-PDF), `photo` (synthetisch
 * fotografiert: suggestCorners → rectify → imagesToPdf → analyzePage).
 * Treffer = Wahrheitsfeld mit gleichem Typ und IoU ≥ 0,5 (1:1-Zuordnung). False Positive = Vorschlag
 * ohne Zuordnung. Schreibt höchstens `fixtures/private/worksheets/measure-report.json` (mit --report).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  analyzePage,
  type FieldSuggestion,
  imagesToPdf,
  initCv,
  iou,
  rectify,
  suggestCorners,
} from "../src/index.ts";
import {
  buildSyntheticCorpus,
  type SyntheticSheet,
  type TruthField,
  toPhotoVariant,
  toScanVariant,
} from "../test/helpers/corpus.ts";

const ROOT = resolve(import.meta.dir, "../../..");
const REAL_DIR = join(ROOT, "fixtures/private/worksheets");
const args = new Set(process.argv.slice(2));
const only = [...args].find((a) => a.startsWith("--only="))?.slice(7);
const verbose = args.has("--verbose");

interface SheetInput {
  group: "real" | "synth" | "scan" | "photo";
  slug: string;
  truth: TruthField[];
  /** liefert das zu analysierende PDF (bei Fotos inkl. Entzerrung, deren Zeit mitzählt) */
  prepare: () => Promise<{
    pdf: Uint8Array;
    pages: number;
    prepMs: number;
    note?: string;
    /** Wahrheit der Variante (z. B. gedrehter Scan), sonst `truth` */
    truth?: TruthField[];
  }>;
}

interface SheetResult {
  group: string;
  slug: string;
  truth: number;
  hits: number;
  hitsAnyKind: number;
  falsePositives: number;
  predicted: number;
  pageMs: number[];
  byKind: Record<string, { truth: number; hits: number }>;
  note?: string;
  error?: string;
}

function match(truth: TruthField[], pred: FieldSuggestion[], sameKind: boolean) {
  const pairs: { t: number; p: number; v: number }[] = [];
  truth.forEach((t, ti) => {
    pred.forEach((p, pi) => {
      if (p.pageIndex !== t.pageIndex || (sameKind && p.kind !== t.kind)) return;
      const v = iou(t.rect, p.rect);
      if (v >= 0.5) pairs.push({ t: ti, p: pi, v });
    });
  });
  pairs.sort((a, b) => b.v - a.v);
  const usedT = new Set<number>();
  const usedP = new Set<number>();
  for (const { t, p } of pairs) {
    if (usedT.has(t) || usedP.has(p)) continue;
    usedT.add(t);
    usedP.add(p);
  }
  return { usedT, usedP };
}

async function evaluate(input: SheetInput): Promise<SheetResult> {
  const res: SheetResult = {
    group: input.group,
    slug: input.slug,
    truth: input.truth.length,
    hits: 0,
    hitsAnyKind: 0,
    falsePositives: 0,
    predicted: 0,
    pageMs: [],
    byKind: {},
  };
  try {
    const prep = await input.prepare();
    res.note = prep.note;
    const truth = prep.truth ?? input.truth;
    res.truth = truth.length;
    const pred: FieldSuggestion[] = [];
    for (let i = 0; i < prep.pages; i++) {
      const t = performance.now();
      const a = await analyzePage(prep.pdf, i);
      res.pageMs.push(performance.now() - t + prep.prepMs / prep.pages);
      pred.push(...a.fields);
    }
    res.predicted = pred.length;
    const strict = match(truth, pred, true);
    const loose = match(truth, pred, false);
    res.hits = strict.usedT.size;
    res.hitsAnyKind = loose.usedT.size;
    res.falsePositives = pred.length - loose.usedP.size;
    truth.forEach((t, i) => {
      const k = (res.byKind[t.kind] ??= { truth: 0, hits: 0 });
      k.truth++;
      if (strict.usedT.has(i)) k.hits++;
    });
    if (verbose) {
      for (const [i, t] of truth.entries())
        if (!strict.usedT.has(i))
          console.log(`  miss ${input.slug} p${t.pageIndex} ${t.kind} ${fmtRect(t.rect)}`);
      for (const [i, p] of pred.entries())
        if (!loose.usedP.has(i))
          console.log(
            `  fp   ${input.slug} p${p.pageIndex} ${p.kind} ${fmtRect(p.rect)} c=${p.confidence.toFixed(2)}`,
          );
    }
  } catch (e) {
    res.error = (e as Error).message;
  }
  return res;
}

const fmtRect = (r: { x: number; y: number; w: number; h: number }) =>
  `[${r.x.toFixed(1)},${r.y.toFixed(1)} ${r.w.toFixed(1)}×${r.h.toFixed(1)}]`;

function realInputs(): SheetInput[] {
  if (!existsSync(REAL_DIR)) return [];
  const out: SheetInput[] = [];
  for (const slug of readdirSync(REAL_DIR)) {
    const pdfPath = join(REAL_DIR, slug, `${slug}.pdf`);
    const truthPath = join(REAL_DIR, slug, `${slug}.truth.json`);
    if (!existsSync(pdfPath) || !existsSync(truthPath)) continue;
    const truth = JSON.parse(readFileSync(truthPath, "utf8")) as {
      pages: unknown[];
      fields: TruthField[];
    };
    out.push({
      group: "real",
      slug,
      truth: truth.fields,
      prepare: async () => ({
        pdf: new Uint8Array(readFileSync(pdfPath)),
        pages: truth.pages.length,
        prepMs: 0,
      }),
    });
  }
  return out;
}

function synthInputs(corpus: SyntheticSheet[]): SheetInput[] {
  const out: SheetInput[] = [];
  corpus.forEach((s, i) => {
    out.push({
      group: "synth",
      slug: s.slug,
      truth: s.truth,
      prepare: async () => ({ pdf: s.pdf, pages: 1, prepMs: 0 }),
    });
    out.push({
      group: "scan",
      slug: `${s.slug}-scan`,
      truth: s.truth,
      prepare: async () => {
        const v = await toScanVariant(s, { seed: 100 + i });
        return { pdf: v.pdf, pages: 1, prepMs: 0, truth: v.truth };
      },
    });
    out.push({
      group: "photo",
      slug: `${s.slug}-photo`,
      truth: s.truth,
      prepare: async () => {
        const v = await toPhotoVariant(s, { seed: 200 + i });
        const t = performance.now();
        const sug = await suggestCorners(v.jpeg);
        const err = Math.max(
          ...sug.corners.map((c, k) =>
            Math.hypot(c.x - (v.corners[k]?.x ?? 0), c.y - (v.corners[k]?.y ?? 0)),
          ),
        );
        const r = await rectify(v.jpeg, sug.corners, { target: "a4" });
        const pdf = await imagesToPdf([{ jpeg: r.jpeg, widthMm: r.widthMm, heightMm: r.heightMm }]);
        return {
          pdf,
          pages: 1,
          prepMs: performance.now() - t,
          note: `corner err max ${(err * 100).toFixed(1)} % (conf ${sug.confidence.toFixed(2)})`,
        };
      },
    });
  });
  return out;
}

function pct(n: number, d: number): string {
  return d ? `${((100 * n) / d).toFixed(1)} %` : "–";
}
function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] ?? 0;
}

const t0 = performance.now();
await initCv();
console.log(`initCv ${(performance.now() - t0).toFixed(0)} ms`);
const corpus = await buildSyntheticCorpus();
const inputs = [...realInputs(), ...synthInputs(corpus)].filter((i) => !only || i.group === only);
const results: SheetResult[] = [];
for (const input of inputs) {
  const r = await evaluate(input);
  results.push(r);
  console.log(
    `${r.group.padEnd(5)} ${r.slug.padEnd(28)} hits ${r.hits}/${r.truth} (${pct(r.hits, r.truth)}) anyKind ${r.hitsAnyKind} fp ${r.falsePositives} ` +
      `ms/page ${r.pageMs.map((m) => m.toFixed(0)).join(",")}${r.note ? ` · ${r.note}` : ""}${r.error ? ` · ERROR ${r.error}` : ""}`,
  );
}

const groups = ["real", "synth", "scan", "photo"] as const;
const summary: Record<string, unknown> = {};
console.log("\nGruppe  Treffer         (Typ egal)  FP   Seiten  p50 ms  p95 ms  max ms");
for (const g of groups) {
  const rs = results.filter((r) => r.group === g);
  if (!rs.length) continue;
  const truth = rs.reduce((a, r) => a + r.truth, 0);
  const hits = rs.reduce((a, r) => a + r.hits, 0);
  const any = rs.reduce((a, r) => a + r.hitsAnyKind, 0);
  const fp = rs.reduce((a, r) => a + r.falsePositives, 0);
  const ms = rs.flatMap((r) => r.pageMs);
  const byKind: Record<string, { truth: number; hits: number }> = {};
  for (const r of rs)
    for (const [k, v] of Object.entries(r.byKind)) {
      const t = (byKind[k] ??= { truth: 0, hits: 0 });
      t.truth += v.truth;
      t.hits += v.hits;
    }
  summary[g] = {
    sheets: rs.length,
    truth,
    hits,
    hitRate: truth ? hits / truth : null,
    hitsAnyKind: any,
    falsePositives: fp,
    pages: ms.length,
    p50Ms: quantile(ms, 0.5),
    p95Ms: quantile(ms, 0.95),
    maxMs: Math.max(0, ...ms),
    byKind,
    errors: rs.filter((r) => r.error).length,
  };
  console.log(
    `${g.padEnd(7)} ${`${hits}/${truth} ${pct(hits, truth)}`.padEnd(16)} ${pct(any, truth).padEnd(11)} ${String(fp).padEnd(4)} ${String(ms.length).padEnd(7)} ${quantile(ms, 0.5).toFixed(0).padEnd(7)} ${quantile(ms, 0.95).toFixed(0).padEnd(7)} ${Math.max(0, ...ms).toFixed(0)}`,
  );
  console.log(
    `        je Typ: ${Object.entries(byKind)
      .map(([k, v]) => `${k} ${v.hits}/${v.truth}`)
      .join(", ")}`,
  );
}
console.log(
  `RSS ${(process.memoryUsage().rss / 1e6).toFixed(0)} MB, gesamt ${((performance.now() - t0) / 1000).toFixed(1)} s`,
);

if (args.has("--report") && existsSync(REAL_DIR)) {
  writeFileSync(
    join(REAL_DIR, "measure-report.json"),
    JSON.stringify(
      { at: new Date().toISOString(), platform: process.platform, summary, results },
      null,
      2,
    ),
  );
  console.log("measure-report.json geschrieben");
}
