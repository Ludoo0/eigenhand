import { describe, expect, test } from "bun:test";
import { PublicConfig } from "@gng/api-contract";
import { createApp } from "../src/app.ts";
import type { Deps } from "../src/deps.ts";
import { parseEnv } from "../src/env.ts";
import { publicConfigFromEnv, safeLinkUrl } from "../src/public-config.ts";

const baseEnv = { DATA_MASTER_KEY: Buffer.alloc(32, 1).toString("base64") };

describe("Env: Landing/Demo", () => {
  test("Standardwerte", () => {
    const e = parseEnv(baseEnv);
    expect(e.DEMO_MODE).toBe("off");
    expect(e.LANDING_CONTACT_LABEL).toBe("Zugang anfragen");
    expect(publicConfigFromEnv(e)).toEqual({
      demoMode: "off",
      imprintUrl: null,
      contactUrl: null,
      contactLabel: "Zugang anfragen",
    });
  });
  test("leere Werte (Compose) = Standard", () => {
    const e = parseEnv({ ...baseEnv, DEMO_MODE: "", LANDING_CONTACT_LABEL: "" });
    expect(e.DEMO_MODE).toBe("off");
    expect(e.LANDING_CONTACT_LABEL).toBe("Zugang anfragen");
  });
  test("gesetzte Werte", () => {
    const e = parseEnv({
      ...baseEnv,
      DEMO_MODE: "showcase",
      LANDING_CONTACT_URL: "mailto:kontakt@example.org",
      LANDING_CONTACT_LABEL: "Melde dich",
      LEGAL_IMPRINT_URL: "HTTPS://example.org/impressum",
    });
    expect(publicConfigFromEnv(e)).toEqual({
      demoMode: "showcase",
      imprintUrl: "HTTPS://example.org/impressum",
      contactUrl: "mailto:kontakt@example.org",
      contactLabel: "Melde dich",
    });
  });
  test("ungültiger DEMO_MODE = Startfehler", () => {
    expect(() => parseEnv({ ...baseEnv, DEMO_MODE: "on" })).toThrow();
  });
  test("ungültige URLs werden null", () => {
    for (const bad of [
      "http://example.org",
      "javascript:alert(1)",
      "https://a b",
      "example.org",
      "https://",
      " ",
    ])
      expect(safeLinkUrl(bad)).toBeNull();
    expect(safeLinkUrl("MAILTO:a@b.de")).toBe("MAILTO:a@b.de");
    expect(safeLinkUrl(undefined)).toBeNull();
  });
});

describe("GET /api/v1/public/config", () => {
  test("ohne Session, Standardwerte, Cache-Header", async () => {
    const app = createApp();
    const res = await app.request("/api/v1/public/config");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    expect(PublicConfig.parse(await res.json()).demoMode).toBe("off");
  });
  test("liefert gesetzte Konfiguration", async () => {
    const cfg = {
      demoMode: "showcase",
      imprintUrl: "https://example.org/impressum",
      contactUrl: null,
      contactLabel: "Zugang anfragen",
    } as const;
    const app = createApp({
      getSession: async () => null,
      config: { publicConfig: cfg },
    } as unknown as Deps);
    const res = await app.request("/api/v1/public/config");
    expect(await res.json()).toEqual(cfg);
  });
});
