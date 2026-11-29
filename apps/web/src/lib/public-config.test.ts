import { describe, expect, test } from "bun:test";
import { fallbackPublicConfig, parsePublicConfig } from "./public-config";

describe("parsePublicConfig", () => {
  test("gültige Antwort", () => {
    expect(
      parsePublicConfig({
        demoMode: "showcase",
        imprintUrl: "https://x.example/impressum",
        contactUrl: "mailto:a@b.de",
        contactLabel: "Melde dich",
      }),
    ).toEqual({
      demoMode: "showcase",
      imprintUrl: "https://x.example/impressum",
      contactUrl: "mailto:a@b.de",
      contactLabel: "Melde dich",
    });
  });

  test("unsichere URLs werden zu null, leeres Label zum Standard", () => {
    const c = parsePublicConfig({
      demoMode: "off",
      imprintUrl: "javascript:alert(1)",
      contactUrl: null,
      contactLabel: " ",
    });
    expect(c).toEqual({
      demoMode: "off",
      imprintUrl: null,
      contactUrl: null,
      contactLabel: "Zugang anfragen",
    });
  });

  test("ungültige Form → null", () => {
    expect(parsePublicConfig(null)).toBeNull();
    expect(parsePublicConfig([])).toBeNull();
    expect(parsePublicConfig({ demoMode: "x" })).toBeNull();
  });
});

describe("fallbackPublicConfig", () => {
  test("ohne VITE_-Werte: nicht gesetzt", () => {
    expect(fallbackPublicConfig({})).toEqual({
      demoMode: "off",
      imprintUrl: null,
      contactUrl: null,
      contactLabel: "Zugang anfragen",
    });
  });
  test("mit VITE_-Werten", () => {
    const c = fallbackPublicConfig({
      VITE_DEMO_MODE: "showcase",
      VITE_LEGAL_IMPRINT_URL: "https://x.example/i",
    });
    expect(c.demoMode).toBe("showcase");
    expect(c.imprintUrl).toBe("https://x.example/i");
  });
});
