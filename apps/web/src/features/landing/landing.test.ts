import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { LANDING_TITLES } from "@/lib/page-title";
import { readLandingConfig, safeUrl } from "./config";
import { clampText, parseMaxChars, renderDemo } from "./demo-logic";
import { createDemoPdf } from "./demo-pdf";
import { LandingPage } from "./LandingPage";
import { renderLandingBody } from "./prerender";
import { makeSampleSheets } from "./samples";
import { type Lang, landingTexts, parseLang } from "./texts";

const PAGES = (["de", "en"] as Lang[]).map((lang) => ({
  lang,
  t: landingTexts(lang),
  body: renderLandingBody(lang),
  head: readFileSync(
    new URL(`../../../landing${lang === "en" ? "-en" : ""}.html`, import.meta.url),
    "utf8",
  ),
}));
const DEMO_START_TEXT = landingTexts("de").demoSample;

describe.each(PAGES)("Vorrendern (Body) $lang", ({ lang, t, body }) => {
  test("alle Platzhalter vorhanden", () => {
    for (const p of ["__LANDING_CONTACT_URL__", "__LANDING_IMPRINT_URL__", "__DEMO_MAX_CHARS__"])
      expect(body).toContain(p);
    expect(body).toContain('data-origin="__LANDING_ORIGIN__"');
    expect(body).toContain('data-demo-max-chars="__DEMO_MAX_CHARS__"');
    // Beschriftung des Kontakt-Knopfs: deutsch vom Betreiber, englisch fest
    expect(body.includes("__LANDING_CONTACT_LABEL__")).toBe(lang === "de");
    if (lang === "en") expect(body).toContain("Request access");
  });

  test("Blöcke vollständig, paarweise und nicht verschachtelt", () => {
    const marks = [...body.matchAll(/<!--LANDING:(ENDIF|IF):([A-Z]+)-->/g)].map(
      (m) => [m[1], m[2]] as [string, string],
    );
    const open: string[] = [];
    for (const [kind, name] of marks) {
      if (kind === "IF") {
        expect(open.length).toBe(0);
        open.push(name);
      } else {
        expect(open.pop()).toBe(name);
      }
    }
    expect(open.length).toBe(0);
    const count = (s: string) => marks.filter(([k, n]) => `${k}:${n}` === s).length;
    expect(count("IF:CONTACT")).toBe(2);
    expect(count("ENDIF:CONTACT")).toBe(2);
    expect(count("IF:NOCONTACT")).toBe(1);
    expect(count("ENDIF:NOCONTACT")).toBe(1);
    expect(count("IF:IMPRINT")).toBe(1);
    expect(count("ENDIF:IMPRINT")).toBe(1);
    expect(body).not.toContain("data-landing-marker");
  });

  test("genau eine h1, h2/h3, nav mit aria-label, Anker-IDs", () => {
    expect(body.match(/<h1[ >]/g)?.length).toBe(1);
    expect(body.match(/<h2[ >]/g)?.length).toBeGreaterThanOrEqual(3);
    expect(body).toContain("<h3");
    expect([...body.matchAll(/<nav aria-label="([^"]+)"/g)].length).toBe(2);
    for (const id of ["top", t.idHow, "demo", t.idPrinciples, "kontakt", "inhalt"])
      expect(body).toContain(`id="${id}"`);
    expect(body).toContain(t.h1a);
    expect(body).toContain('data-testid="landing-login"');
    expect(body).toContain('data-testid="demo-noscript"');
    expect(body).toContain('data-testid="demo-preview"');
  });

  test("deterministisch, ohne externe Ressourcen", () => {
    expect(renderLandingBody(lang)).toBe(body);
    // Einzige erlaubte fremde Adresse: der Link zur Projektseite (lädt nichts nach)
    const withoutProjectLink = body.replace(`href="${t.aboutProjectUrl}"`, "");
    expect(withoutProjectLink).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
    expect(body).not.toContain("fonts.googleapis");
  });

  test("Demo in der Sprache der Seite, Verweise auf die andere Fassung", () => {
    expect(body).toContain(`data-lang="${lang}"`);
    expect(body).toMatch(
      new RegExp(`href="${t.otherPath}" hrefLang="${t.otherLang}" lang="${t.otherLang}"`, "i"),
    );
    expect(body).toContain(`href="${t.privacyPath}"`);
    expect(body).toContain(t.unofficial);
  });
});

describe.each(PAGES)("landing.html (Kopfdaten) $lang", ({ lang, t, head }) => {
  test("Titel, Beschreibung, canonical, OG, Twitter, JSON-LD", () => {
    expect(head).toContain(`<html lang="${lang}">`);
    expect(head).toContain(`<title>${LANDING_TITLES[lang]}</title>`);
    const desc = /name="description"\s+content="([^"]+)"/.exec(head)?.[1] ?? "";
    expect(desc.length).toBeGreaterThan(50);
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(head).toContain(`rel="canonical" href="__LANDING_ORIGIN__${t.path}"`);
    for (const k of ["og:title", "og:description", "og:url", "og:image"])
      expect(head).toContain(`property="${k}"`);
    expect(head).toContain(
      `content="__LANDING_ORIGIN__/${lang === "de" ? "og-light" : "og-en"}.png"`,
    );
    expect(head).toContain('name="twitter:card" content="summary_large_image"');
    const ld = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(head)?.[1] ?? "";
    const json = JSON.parse(ld);
    expect(json["@type"]).toBe("WebApplication");
    expect(json.inLanguage).toBe(lang);
    expect(json.url).toBe(`__LANDING_ORIGIN__${t.path}`);
    for (const [l, p] of [
      ["de", "/"],
      ["en", "/en"],
      ["x-default", "/en"],
    ])
      expect(head).toContain(
        `<link rel="alternate" hreflang="${l}" href="__LANDING_ORIGIN__${p}" />`,
      );
    expect(head).toContain("<!--LANDING_BODY-->");
  });
});

describe("LandingPage (ohne Vorlagenmodus)", () => {
  const sheets = makeSampleSheets("de");
  const render = (p: { contactUrl?: string; imprintUrl?: string }) =>
    renderToString(
      createElement(LandingPage, {
        lang: "de",
        origin: "https://x.example",
        contactLabel: "Zugang anfragen",
        demoMaxChars: 600,
        sheets,
        ...p,
      }),
    );
  test("ohne Kontakt/Impressum", () => {
    const h = render({});
    expect(h).toContain('data-testid="landing-no-contact"');
    expect(h).not.toContain("landing-cta-contact");
    expect(h).not.toContain("landing-imprint");
  });
  test("mit Kontakt/Impressum", () => {
    const h = render({ contactUrl: "mailto:a@b.de", imprintUrl: "https://x.example/impressum" });
    expect(h).not.toContain("landing-no-contact");
    expect(h).toContain('data-testid="landing-cta-contact"');
    expect(h).toContain("Zugang anfragen");
    expect(h).toContain('href="https://x.example/impressum"');
  });
});

describe("Link zur Projektseite", () => {
  test.each([
    ["de", "https://ludoo.dev/projects/eigenhand"],
    ["en", "https://ludoo.dev/en/projects/eigenhand"],
  ])("%s", (lang, url) => {
    expect(PAGES.find((p) => p.lang === lang)?.body).toContain(`href="${url}"`);
  });
});

describe("Englische Startseite", () => {
  const page = PAGES.find((p) => p.lang === "en");
  test("keine deutschen Reste außer dem Verweis auf die deutsche Fassung", () => {
    const text = `${page?.head} ${page?.body}`
      .replace(/<svg[\s\S]*?<\/svg>/g, " ")
      .replaceAll(">Deutsch<", "><");
    expect(
      text.match(
        /[äöüÄÖÜß„]|\b(und|oder|der|die|das|nicht|kein|keine|ist|für|mit|dein|deine|du|Anmelden|Datenschutz|Zeichen)\b/g,
      ),
    ).toBeNull();
  });
  test("Beispieltexte passen auf die Seite", () => {
    for (const lang of ["de", "en"] as const)
      for (const text of [landingTexts(lang).heroSample, landingTexts(lang).demoSample])
        expect(renderDemo(text, "lined").overflow).toBe(false);
  });
  test("Sprache aus data-lang, unbekannt = Deutsch", () => {
    expect(parseLang("en")).toBe("en");
    expect(parseLang("de")).toBe("de");
    expect(parseLang(undefined)).toBe("de");
  });
});

describe("Konfiguration", () => {
  test("safeUrl lässt nur https/mailto zu", () => {
    expect(safeUrl("https://a.de/x")).toBe("https://a.de/x");
    expect(safeUrl("mailto:a@b.de")).toBe("mailto:a@b.de");
    for (const bad of [
      "javascript:alert(1)",
      "http://a.de",
      "",
      "__LANDING_IMPRINT_URL__",
      undefined,
    ])
      expect(safeUrl(bad)).toBeUndefined();
  });
  test("readLandingConfig", () => {
    expect(readLandingConfig({}).showcase).toBe(false);
    const c = readLandingConfig({
      VITE_DEMO_MODE: "showcase",
      VITE_LANDING_CONTACT_URL: "mailto:a@b.de",
      VITE_DEMO_MAX_CHARS: "5000",
    });
    expect(c.showcase).toBe(true);
    expect(c.contactUrl).toBe("mailto:a@b.de");
    expect(c.contactLabel).toBe("Zugang anfragen");
    expect(c.demoMaxChars).toBe(2000);
  });
  test("Impressum aus VITE_LEGAL_IMPRINT_URL; Platzhalter zählt als nicht gesetzt", () => {
    expect(readLandingConfig({ VITE_LEGAL_IMPRINT_URL: "https://v.example" }).imprintUrl).toBe(
      "https://v.example",
    );
    expect(
      readLandingConfig({ VITE_LEGAL_IMPRINT_URL: "__LEGAL_IMPRINT_URL__" }).imprintUrl,
    ).toBeUndefined();
  });
});

describe("Demo-Logik", () => {
  test("Zähler und Begrenzung", () => {
    expect(parseMaxChars("abc")).toBe(600);
    expect(parseMaxChars("50")).toBe(100);
    expect(parseMaxChars(undefined)).toBe(600);
    expect(clampText("abcdef", 3)).toBe("abc");
    expect(DEMO_START_TEXT.length).toBeLessThan(600);
  });
  test("Papierwahl wirkt auf die Seite", () => {
    const blank = renderDemo("Hallo Welt", "blank");
    const lined = renderDemo("Hallo Welt", "lined");
    const grid = renderDemo("Hallo Welt", "grid");
    expect(blank.page.strokes.length).toBeGreaterThan(0);
    expect(blank.page.widthMm).toBe(148);
    expect(blank.page.heightMm).toBe(210);
    const bg = (r: ReturnType<typeof renderDemo>) => JSON.stringify(r.ink.pages[0]?.background);
    expect(new Set([bg(blank), bg(lined), bg(grid)]).size).toBe(3);
    expect(blank.overflow).toBe(false);
    expect(blank.ink.pages.length).toBe(1);
  });
  test("deterministisch", () => {
    expect(JSON.stringify(renderDemo("Hallo", "lined").page)).toBe(
      JSON.stringify(renderDemo("Hallo", "lined").page),
    );
  });
  test("Überlauf wird gemeldet und auf eine Seite abgeschnitten", () => {
    const long = Array.from({ length: 80 }, (_, i) => `Zeile ${i} mit etwas Text`).join("\n\n");
    const r = renderDemo(long, "lined");
    expect(r.overflow).toBe(true);
    expect(r.ink.pages.length).toBe(1);
  });
  test("PDF beginnt mit %PDF- und ist mit pdf-lib lesbar", async () => {
    const bytes = await createDemoPdf(renderDemo(DEMO_START_TEXT, "grid").ink);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
  });
});
