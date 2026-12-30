import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { landingTexts } from "@/features/landing/texts";
import { PrivacyContent } from "./PrivacyContent";
import { renderPrivacyBody } from "./prerender";

const PAGES = (["de", "en"] as const).map((lang) => ({
  lang,
  t: landingTexts(lang),
  body: renderPrivacyBody(lang),
  head: readFileSync(
    new URL(`../../../privacy${lang === "en" ? "-en" : ""}.html`, import.meta.url),
    "utf8",
  ),
}));

describe.each(PAGES)("privacy.html (Body) $lang", ({ lang, t, body }) => {
  test("Platzhalter und genau ein IMPRINT-Block", () => {
    expect(body.match(/<!--LANDING:IF:IMPRINT-->/g)?.length).toBe(1);
    expect(body.match(/<!--LANDING:ENDIF:IMPRINT-->/g)?.length).toBe(1);
    expect(body.indexOf("<!--LANDING:IF:IMPRINT-->")).toBeLessThan(
      body.indexOf("<!--LANDING:ENDIF:IMPRINT-->"),
    );
    expect(body.match(/__[A-Z_]+__/g)).toEqual(["__LANDING_IMPRINT_URL__"]);
    expect(body).not.toMatch(/<!--LANDING:(?!(?:END)?IF:IMPRINT-->)/);
    expect(body).not.toContain("data-landing-marker");
  });

  test("genau eine h1, Kopf und Fuß, Inhalt wie die SPA-Seite", () => {
    expect(body.match(/<h1[ >]/g)?.length).toBe(1);
    expect(body).toContain(t.home);
    expect(body).toContain(`href="${t.path}"`);
    expect(body).toContain(`href="${t.otherPrivacyPath}"`);
    // Die Übersetzung nennt die deutsche Fassung als maßgeblich.
    expect(body.includes("The German version is authoritative.")).toBe(lang === "en");
    expect(body).toContain('href="/login"');
    expect(body).toContain(t.signIn);
    // Gleiche Quelle: der Inhalt der gemeinsamen Komponente steckt vollständig im Body.
    const content = renderToString(createElement(PrivacyContent, { lang }));
    expect(body).toContain(content);
  });

  test("ohne JavaScript, deterministisch, ohne externe Ressourcen", () => {
    expect(body).not.toContain("<script");
    expect(body).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
    expect(renderPrivacyBody(lang)).toBe(body);
  });
});

describe.each(PAGES)("privacy.html (Kopfdaten) $lang", ({ lang, t, head }) => {
  test("lang, Titel, Beschreibung, canonical, OG, Twitter", () => {
    expect(head).toContain(`<html lang="${lang}">`);
    expect(head).toContain(`<title>${t.privacy} – Eigenhand</title>`);
    const desc = /name="description"\s+content="([^"]+)"/.exec(head)?.[1] ?? "";
    expect(desc.length).toBeGreaterThan(50);
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(head).toContain(`rel="canonical" href="__LANDING_ORIGIN__${t.privacyPath}"`);
    for (const k of ["og:title", "og:description", "og:url", "og:image"])
      expect(head).toContain(`property="${k}"`);
    expect(head).toContain(`property="og:url" content="__LANDING_ORIGIN__${t.privacyPath}"`);
    expect(head).toContain('name="twitter:card" content="summary_large_image"');
    expect(head).toContain("<!--PRIVACY_BODY-->");
  });

  test("nur erlaubte Platzhalter im Kopf", () => {
    const found = new Set(head.match(/__[A-Z_]+__/g));
    expect([...found]).toEqual(["__LANDING_ORIGIN__"]);
  });
});
