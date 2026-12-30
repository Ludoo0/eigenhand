/**
 * Vorrendern der Landingpage (ADR-0025): Body-HTML mit Platzhaltern und Bedingungs-Kommentaren.
 * Läuft unter Bun (Build-Skript `scripts/prerender-landing.tsx`) und in Tests; deterministisch, ohne Netzwerk.
 */
import { renderToString } from "react-dom/server";
import { MARKER_ATTR } from "./Cond";
import { LandingPage } from "./LandingPage";
import { makeSampleSheets } from "./samples";
import { type Lang, landingTexts } from "./texts";

/** Marker-`span`s → Kommentare (`<!--LANDING:IF:CONTACT-->` …). */
export function markersToComments(html: string): string {
  return html.replace(
    new RegExp(`<span hidden="" ${MARKER_ATTR}="([A-Z:]+)"></span>`, "g"),
    "<!--LANDING:$1-->",
  );
}

/**
 * `LANDING_CONTACT_LABEL` ist ein einzelner, in der Regel deutscher Text des Betreibers. Die englische Seite nutzt
 * deshalb ihre eigene feste Beschriftung.
 */
export function renderLandingBody(lang: Lang = "de"): string {
  const html = renderToString(
    <LandingPage
      template
      lang={lang}
      origin="__LANDING_ORIGIN__"
      contactUrl="__LANDING_CONTACT_URL__"
      contactLabel={landingTexts(lang).contact ?? "__LANDING_CONTACT_LABEL__"}
      imprintUrl="__LANDING_IMPRINT_URL__"
      demoMaxChars={600}
      sheets={makeSampleSheets(lang)}
    />,
  );
  // 600 ist nur der Platzhalterwert der Prop; das Attribut trägt zur Laufzeit __DEMO_MAX_CHARS__.
  return markersToComments(html).replace(/(data-demo-max-chars=")600(")/, "$1__DEMO_MAX_CHARS__$2");
}
