import { describe, expect, test } from "bun:test";
import { de } from "./de";
import { en } from "./en";
import { detectLang, langOf, localeOf } from "./lang";

type Leaf = string | ((...a: string[]) => string);
const leaves = (ns: Record<string, Leaf | Record<string, unknown>>, path = ""): [string, Leaf][] =>
  Object.entries(ns).flatMap(([k, v]) =>
    typeof v === "object" && v !== null
      ? leaves(v as Record<string, Leaf>, `${path}${k}.`)
      : [[`${path}${k}`, v as Leaf] as [string, Leaf]],
  );
const render = (v: Leaf): string => (typeof v === "function" ? v("⟦1⟧", "⟦2⟧", "⟦3⟧", "⟦4⟧") : v);
const DE = new Map(leaves(de as never));
const EN = leaves(en as never);

describe("Sprachwahl", () => {
  test("Auswahl auf dem Gerät vor Browsersprache", () => {
    expect(detectLang("en", ["de-DE"])).toBe("en");
    expect(detectLang("de", ["en-US"])).toBe("de");
  });
  test("Browsersprache: de* ergibt Deutsch, sonst Englisch", () => {
    expect(detectLang(null, ["de-AT", "en"])).toBe("de");
    expect(detectLang(null, ["en-US", "de"])).toBe("en");
    expect(detectLang(null, ["fr"])).toBe("en");
    expect(detectLang("unsinn", ["de"])).toBe("de");
  });
  test("accounts.locale hin und zurück", () => {
    for (const l of ["de", "en"] as const) expect(langOf(localeOf(l))).toBe(l);
  });
});

describe("Englische Texte", () => {
  test("gleiche Platzhalter wie im Deutschen", () => {
    const ph = (s: string) => [...new Set(s.match(/⟦\d⟧/g) ?? [])].sort();
    const wrong = EN.filter(([k, v]) => {
      const d = DE.get(k);
      return d === undefined || ph(render(v)).join() !== ph(render(d)).join();
    }).map(([k]) => k);
    expect(wrong).toEqual([]);
  });
  test("keine deutschen Reste", () => {
    const rest = EN.map(([k, v]) => [k, render(v)] as const).filter(
      ([k, s]) =>
        // nennt die deutschen Zeichen absichtlich
        k !== "profiles.optionalGerman" &&
        /[äöüÄÖÜß]|\b(und|oder|der|die|das|nicht|kein|keine|ist|für|mit|bitte|dein|deine|du)\b/i.test(
          s,
        ),
    );
    expect(rest).toEqual([]);
  });
});
