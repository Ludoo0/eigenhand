import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));

/** Gebauter Pfad der selbst gehosteten Schriften, die die Seiten sofort brauchen (nur Latein, variabel). */
const PRELOAD_FONTS = /(?:^|\/)(?:inter|manrope)-latin-wght-normal-[\w-]+\.woff2$/;

/** Vorgerenderte Seiten: HTML-Datei, Platzhalter im Quell-HTML, Argumente für das Bun-Skript. */
const PAGES = [
  { file: /(^|[/\\])landing\.html$/, marker: "<!--LANDING_BODY-->", args: ["landing", "de"] },
  { file: /(^|[/\\])landing-en\.html$/, marker: "<!--LANDING_BODY-->", args: ["landing", "en"] },
  { file: /(^|[/\\])privacy\.html$/, marker: "<!--PRIVACY_BODY-->", args: ["privacy", "de"] },
  { file: /(^|[/\\])privacy-en\.html$/, marker: "<!--PRIVACY_BODY-->", args: ["privacy", "en"] },
];

/**
 * Vorrendert `landing.html` und `privacy.html` samt englischer Fassung `*-en.html` (ADR-0025, ADR-0027): ersetzt den Body-Marker durch das HTML der Seite
 * (React `renderToString`, per Bun-Skript) und ergänzt Preloads der Schriften.
 * Die Laufzeitwerte bleiben Platzhalter (`__LANDING_*__`, `<!--LANDING:IF:…-->`); Platform füllt sie.
 */
export function landingPrerender(): Plugin {
  return {
    name: "eigenhand-landing-prerender",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const page = PAGES.find((p) => p.file.test(ctx.filename));
        if (!page) return html;
        const body = execFileSync("bun", ["scripts/prerender-landing.tsx", ...page.args], {
          cwd: root,
          encoding: "utf8",
          maxBuffer: 64 * 1024 * 1024,
        });
        const out = html.replace(page.marker, () => body);
        const fonts = Object.keys(ctx.bundle ?? {})
          .filter((f) => PRELOAD_FONTS.test(f))
          .sort();
        return {
          html: out,
          tags: fonts.map((f) => ({
            tag: "link",
            attrs: {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              crossorigin: "",
              href: `/${f}`,
            },
            injectTo: "head" as const,
          })),
        };
      },
    },
  };
}
