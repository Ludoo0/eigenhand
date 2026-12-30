import { describe, expect, test } from "bun:test";
import { PRELUDE, toTemplate } from "./landing-template.ts";

const SAMPLE =
  '<!doctype html><link rel="canonical" href="__LANDING_ORIGIN__/">' +
  '<!--LANDING:IF:CONTACT--><a href="__LANDING_CONTACT_URL__">__LANDING_CONTACT_LABEL__</a><!--LANDING:ENDIF:CONTACT-->' +
  "<!--LANDING:IF:NOCONTACT-->nur Einladung<!--LANDING:ENDIF:NOCONTACT-->" +
  '<textarea maxlength="__DEMO_MAX_CHARS__"></textarea>' +
  '<!--LANDING:IF:IMPRINT--><a href="__LANDING_IMPRINT_URL__">Impressum</a><!--LANDING:ENDIF:IMPRINT-->';

describe("toTemplate", () => {
  test("ersetzt alle Platzhalter und Blockmarken", () => {
    const out = toTemplate(SAMPLE);
    expect(out).not.toMatch(/__LANDING_|__DEMO_|LANDING:/);
    expect(out.startsWith(PRELUDE)).toBe(true);
    expect(out).toContain("@@{html $contact}@@");
    expect(out).toContain("@@{if not $contact}@@");
    expect(out).toContain("@@{$max}@@");
    // jede geöffnete Aktion wird geschlossen: if/end ausgeglichen
    const body = out.slice(PRELUDE.length);
    expect(body.match(/@@\{if /g)).toHaveLength(3);
    expect(body.match(/@@\{end\}@@/g)).toHaveLength(3);
  });

  test("Prelude: Werte werden validiert (nur https/mailto, 100-2000)", () => {
    expect(PRELUDE).toContain("(?i:https://|mailto:)");
    expect(PRELUDE).toContain("(ge $n 100) (le $n 2000)");
    expect(PRELUDE).toContain('$label = "Zugang anfragen"');
  });

  test("bricht bei unbekanntem Platzhalter ab", () => {
    expect(() => toTemplate("<p>__LANDING_FOO__</p>")).toThrow(/unbekannter Platzhalter/);
    expect(() => toTemplate("<!--LANDING:IF:X-->")).toThrow(/unbekannter Platzhalter/);
  });

  test("Fehler nennen die englische Datei", () => {
    expect(() => toTemplate("<p>__LANDING_FOO__</p>", "landing", "landing-en.html")).toThrow(
      /landing-en\.html: unbekannter Platzhalter/,
    );
  });

  test("bricht ab, wenn die Landingpage den Delimiter enthält", () => {
    expect(() => toTemplate("<p>@@{ x }@@</p>")).toThrow(/Delimiter/);
  });

  test("privacy: nur Origin und Impressum-Block sind erlaubt", () => {
    const ok =
      '<!doctype html><link rel="canonical" href="__LANDING_ORIGIN__/privacy">' +
      '<!--LANDING:IF:IMPRINT--><a href="__LANDING_IMPRINT_URL__">Impressum</a><!--LANDING:ENDIF:IMPRINT-->';
    const out = toTemplate(ok, "privacy");
    expect(out).toContain("@@{if $imprint}@@");
    expect(out).toContain("@@{html $imprint}@@");
    expect(out).not.toMatch(/__LANDING_|LANDING:/);
    expect(() => toTemplate("<p>__LANDING_CONTACT_URL__</p>", "privacy")).toThrow(
      /privacy\.html: unbekannter Platzhalter __LANDING_CONTACT_URL__/,
    );
    expect(() => toTemplate("<p>__DEMO_MAX_CHARS__</p>", "privacy")).toThrow(/unbekannter/);
    expect(() =>
      toTemplate("<!--LANDING:IF:CONTACT-->x<!--LANDING:ENDIF:CONTACT-->", "privacy"),
    ).toThrow(/unbekannter/);
    expect(() => toTemplate("<!--LANDING:IF:FOO-->", "privacy")).toThrow(/unbekannter/);
    expect(() => toTemplate("<p>@@{ x }@@</p>", "privacy")).toThrow(/privacy\.html.*Delimiter/);
  });
});
