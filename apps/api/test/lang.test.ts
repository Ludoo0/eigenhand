import { describe, expect, test } from "bun:test";
import { langOf, localeOf, requestLang } from "../src/lang.ts";

const h = (v?: string) => new Headers(v === undefined ? {} : { "accept-language": v });

describe("Sprache einer Anfrage (ADR-0027)", () => {
  test.each([
    [undefined, "de"],
    ["", "de"],
    ["de", "de"],
    ["de-AT,de;q=0.9,en;q=0.8", "de"],
    ["en", "en"],
    ["en-US,en;q=0.9,de;q=0.8", "en"],
    ["fr-FR", "en"],
    ["*", "en"],
  ] as const)("%p ergibt %p", (value, want) => {
    expect(requestLang(h(value))).toBe(want);
  });
  test("accounts.locale hin und zurück", () => {
    for (const l of ["de", "en"] as const) expect(langOf(localeOf(l))).toBe(l);
    expect(langOf(undefined)).toBe("de");
  });
});
