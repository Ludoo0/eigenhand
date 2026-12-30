/**
 * Markenbilder rendern: `bun run brand:render`
 *
 * Erzeugt aus den Quellen in `assets/brand/` (SVGs, `templates/`) mit Playwright/Chromium:
 *  - `logo.svg` / `logo-dark.svg` (Zeichen + Wortmarke, Wortmarke als Pfade, kein `<text>`)
 *  - `logo-light.png`, `logo-dark.png`, `og-light.png`, `og-dark.png`, `og-en.png`, `og-en-dark.png`
 *  - `icon-512.png`, `icon-192.png`, `icon-maskable-512.png`, `apple-touch-icon.png`,
 *    `favicon-32.png`, `favicon-16.png`
 *  und kopiert die für die App nötigen Dateien nach `apps/web/public/`.
 *
 * Wortmarke als Pfade: Chromium druckt den Text (Manrope 800, aus @fontsource-variable/manrope) als PDF;
 * Skia legt variable Schriften als Type3-Glyphen mit fertigen Umrissen ab. Diese Umrisse werden aus dem PDF
 * gelesen (pdf-lib, bereits Repo-Abhängigkeit) und als SVG-Pfade geschrieben. Kein zusätzliches Paket nötig.
 *
 * Netzwerk: NUR dieses Entwicklerwerkzeug lädt die Schrift Caveat (Illustration der Handschrift im OG-Bild)
 * von Google Fonts. Die App selbst macht keine externen Requests (CSP `font-src 'self'`). Manrope, Inter und
 * JetBrains Mono kommen lokal aus node_modules. Ohne Netz bricht das Skript ab, statt still eine Ersatzschrift
 * zu rendern.
 *
 * Idempotent: erneutes Ausführen überschreibt die Dateien mit gleichem Inhalt (Chromium-Version vorausgesetzt).
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inflateSync } from "node:zlib";
import { chromium, type Page } from "@playwright/test";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef } from "pdf-lib";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const BRAND = join(ROOT, "assets/brand");
const TEMPLATES = join(BRAND, "templates");
const PUBLIC = join(ROOT, "apps/web/public");

const MARK_STROKE =
  "M10 42 C20 42 32 38 40 30 C46 24 43 14 33 14 C22 14 15 24 16 33 C17 43 26 48 36 46 C42 45 46 42 50 39";

const WORD = "eigenhand";
const WORD_SIZE = 1000; // px, Referenzgröße für die Pfadextraktion
const MARK_SIZE = 64; // Zeichen im Logo
const WORD_FONT_SIZE = (MARK_SIZE * 40) / 60; // Verhältnis Zeichen : Wortmarke wie im Entwurf (60 : 40)
const GAP = MARK_SIZE * 0.18;

interface Wordmark {
  /** Pfade in 1000-px-Koordinaten, Grundlinie bei y = 0 */
  d: string;
  /** Vorschubbreite in em */
  width: number;
  /** Abstand der Grundlinie von der Mitte der Zeile (line-height 1) in em, positiv = unterhalb */
  baselineFromCenter: number;
}

const num = (n: number): string => String(Math.round(n * 100) / 100);

async function extractWordmark(page: Page): Promise<Wordmark> {
  await page.goto(pathToFileURL(join(TEMPLATES, "wordmark.html")).href);
  await page.evaluate(() => document.fonts.ready);
  const loaded = await page.evaluate(() => document.fonts.check('800 1000px "Manrope"'));
  if (!loaded) throw new Error("Manrope nicht geladen (fontsource installiert?)");
  const m = await page.evaluate(() => {
    const w = document.getElementById("w") as HTMLElement;
    const mk = document.getElementById("m") as HTMLElement;
    const wr = w.getBoundingClientRect();
    return {
      width: wr.width,
      height: wr.height,
      baseline: mk.getBoundingClientRect().bottom - wr.top,
    };
  });
  const pdf = await page.pdf({ width: "9000px", height: "1400px", printBackground: true });

  const doc = await PDFDocument.load(pdf);
  const ctx = doc.context;
  const stream = (ref: unknown): string => {
    const s = ctx.lookup(ref as PDFRef);
    if (!(s instanceof PDFRawStream)) throw new Error("Stream erwartet");
    const filter = s.dict.get(PDFName.of("Filter"))?.toString();
    const data = filter === "/FlateDecode" ? inflateSync(s.contents) : s.contents;
    return Buffer.from(data).toString("latin1");
  };

  // Type3-Schrift mit CharProcs finden
  let charProcs: PDFDict | undefined;
  let fontMatrix: number[] = [];
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of("CharProcs"))) {
      charProcs = ctx.lookup(obj.get(PDFName.of("CharProcs")), PDFDict);
      const fm = ctx.lookup(obj.get(PDFName.of("FontMatrix")));
      fontMatrix = fm.toString().replace(/[[\]]/g, "").trim().split(/\s+/).map(Number);
    }
  }
  if (!charProcs || fontMatrix.length !== 6) throw new Error("Type3-Glyphen im PDF nicht gefunden");
  const sx = (fontMatrix[0] ?? 0) * WORD_SIZE;
  const sy = (fontMatrix[3] ?? 0) * WORD_SIZE;

  // Seiteninhalt: Glyphcodes und Vorschub (Td) in Reihenfolge
  let content = "";
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      const text = Buffer.from(
        obj.dict.get(PDFName.of("Filter"))?.toString() === "/FlateDecode"
          ? inflateSync(obj.contents)
          : obj.contents,
      ).toString("latin1");
      if (text.includes(" Tf") && text.includes("Tj")) content = text;
    }
  }
  const ops = [...content.matchAll(/(?:(-?[\d.]+) (-?[\d.]+) Td )?<([0-9A-Fa-f]{2})> Tj/g)];
  if (ops.length !== WORD.length)
    throw new Error(`Erwartet ${WORD.length} Glyphen, gefunden ${ops.length}`);

  let pen = 0;
  const paths: string[] = [];
  for (const op of ops) {
    pen += Number(op[1] ?? 0);
    const code = (op[3] ?? "").toUpperCase();
    const ref = charProcs.get(PDFName.of(`g${code}`));
    if (!ref) throw new Error(`CharProc g${code} fehlt`);
    const lines = stream(ref).split("\n");
    const tx = (x: number): string => num(pen + x * sx);
    const ty = (y: number): string => num(-y * sy);
    let d = "";
    for (const line of lines) {
      const t = line.trim().split(/\s+/);
      const op1 = t[t.length - 1];
      const n = t.slice(0, -1).map(Number);
      if (op1 === "m" || op1 === "l") d += `${op1.toUpperCase()}${tx(n[0] ?? 0)} ${ty(n[1] ?? 0)}`;
      else if (op1 === "c")
        d += `C${tx(n[0] ?? 0)} ${ty(n[1] ?? 0)} ${tx(n[2] ?? 0)} ${ty(n[3] ?? 0)} ${tx(n[4] ?? 0)} ${ty(n[5] ?? 0)}`;
      else if (op1 === "h") d += "Z";
    }
    if (!d) throw new Error(`Glyph g${code} ohne Pfad`);
    paths.push(d);
  }
  return {
    d: paths.join(""),
    // letter-spacing wirkt auch hinter dem letzten Zeichen: abziehen, damit rechts kein Leerraum bleibt
    width: (m.width + 0.035 * WORD_SIZE) / WORD_SIZE,
    baselineFromCenter: (m.baseline - m.height / 2) / WORD_SIZE,
  };
}

function logoSvg(w: Wordmark, line: string, ink: string, text: string): string {
  const x = MARK_SIZE + GAP;
  const baseline = MARK_SIZE / 2 + w.baselineFromCenter * WORD_FONT_SIZE;
  const width = x + w.width * WORD_FONT_SIZE;
  const scale = WORD_FONT_SIZE / WORD_SIZE;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${num(width)} ${MARK_SIZE}" width="${num(width * 4)}" height="${MARK_SIZE * 4}" fill="none" role="img" aria-label="Eigenhand">
  <title>Eigenhand</title>
  <path d="M4 49 H60" stroke="${line}" stroke-width="2" stroke-linecap="round"/>
  <path d="${MARK_STROKE}" stroke="${ink}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>
  <path transform="translate(${num(x)} ${num(baseline)}) scale(${Number(scale.toFixed(6))})" fill="${text}" d="${w.d}"/>
</svg>
`;
}

const read = (name: string): string => readFileSync(join(BRAND, name), "utf8");

async function renderSvg(
  page: Page,
  svg: string,
  width: number,
  height: number,
  out: string,
): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.setContent(
    `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${width}px;height:${height}px}</style>${svg.replace(/\swidth="[^"]*"/, "").replace(/\sheight="[^"]*"/, "")}`,
  );
  await page.screenshot({
    path: join(BRAND, out),
    omitBackground: true,
    clip: { x: 0, y: 0, width, height },
  });
}

async function renderOg(
  page: Page,
  theme: "light" | "dark",
  lang: "de" | "en" = "de",
): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto(`${pathToFileURL(join(TEMPLATES, "og.html")).href}?theme=${theme}&lang=${lang}`, {
    waitUntil: "networkidle",
  });
  await page.evaluate(() => document.fonts.ready);
  const ok = await page.evaluate(
    () =>
      document.fonts.check('600 40px "Caveat"') &&
      document.fonts.check('800 40px "Manrope"') &&
      document.fonts.check('400 17px "JetBrains Mono"') &&
      document.fonts.check('500 22px "Inter"'),
  );
  if (!ok)
    throw new Error("Schriften nicht geladen (Caveat braucht Netzwerk zu fonts.googleapis.com)");
  await page.screenshot({
    path: join(
      BRAND,
      lang === "de" ? `og-${theme}.png` : theme === "light" ? "og-en.png" : "og-en-dark.png",
    ),
    clip: { x: 0, y: 0, width: 1280, height: 640 },
  });
}

async function main(): Promise<void> {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ deviceScaleFactor: 1 });
    const page = await ctx.newPage();

    const wm = await extractWordmark(page);
    const logo = logoSvg(wm, "#D9DCE4", "#2443C9", "#1B1D23");
    const logoDark = logoSvg(wm, "#3A3F4C", "#8EA2FF", "#ECEEF2");
    writeFileSync(join(BRAND, "logo.svg"), logo);
    writeFileSync(join(BRAND, "logo-dark.svg"), logoDark);

    const ratio = (MARK_SIZE + GAP + wm.width * WORD_FONT_SIZE) / MARK_SIZE;
    const logoH = Math.round(1200 / ratio);
    await renderSvg(page, logo, 1200, logoH, "logo-light.png");
    await renderSvg(page, logoDark, 1200, logoH, "logo-dark.png");

    const icon = read("icon.svg");
    await renderSvg(page, icon, 512, 512, "icon-512.png");
    await renderSvg(page, icon, 192, 192, "icon-192.png");
    await renderSvg(page, read("icon-maskable.svg"), 512, 512, "icon-maskable-512.png");
    await renderSvg(page, read("apple-touch-icon.svg"), 180, 180, "apple-touch-icon.png");
    const fav = read("favicon.svg");
    await renderSvg(page, fav, 32, 32, "favicon-32.png");
    await renderSvg(page, fav, 16, 16, "favicon-16.png");

    await renderOg(page, "light");
    await renderOg(page, "dark");
    await renderOg(page, "light", "en");
    await renderOg(page, "dark", "en");
  } finally {
    await browser.close();
  }

  mkdirSync(PUBLIC, { recursive: true });
  for (const f of [
    "favicon.svg",
    "favicon-32.png",
    "favicon-16.png",
    "apple-touch-icon.png",
    "icon-192.png",
    "icon-512.png",
    "icon-maskable-512.png",
    "og-en.png",
  ]) {
    copyFileSync(join(BRAND, f), join(PUBLIC, f));
  }
  console.log("Markenbilder gerendert:", BRAND);
}

await main();
