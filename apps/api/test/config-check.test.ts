import { describe, expect, test } from "bun:test";
import { createApp } from "../src/app.ts";
import { checkProductionConfig } from "../src/config-check.ts";
import { parseEnv } from "../src/env.ts";
import { smtpTransportOptions } from "../src/mailer.ts";
import { clientIp } from "../src/middleware/rate-limit.ts";

const KEY = "Z25nLWUyZS10ZXN0LW1hc3Rlci1rZXktMzJieXRlcyE=";
const good = {
  NODE_ENV: "production",
  DATA_MASTER_KEY: KEY,
  S3_SECRET_KEY: "a-real-secret-value",
  BETTER_AUTH_SECRET: "x".repeat(40),
  API_ORIGIN: "https://app.example.org",
  APP_ORIGIN: "https://app.example.org",
  PASSKEY_RP_ID: "example.org",
  SMTP_HOST: "smtp.example.org",
  ADMIN_EMAILS: "a@example.org",
  METRICS_TOKEN: "t",
};
const api = (o: Record<string, string | undefined> = {}) =>
  checkProductionConfig({ ...good, ...o }, { role: "api" });

describe("Produktions-Konfigurationsprüfung", () => {
  test("gültige Konfiguration: keine Fehler, keine Warnungen", () => {
    expect(api()).toEqual({ errors: [], warnings: [] });
  });
  test("außerhalb von Produktion immer leer", () => {
    expect(checkProductionConfig({}, { role: "api" })).toEqual({ errors: [], warnings: [] });
  });
  test.each([
    ["kurzes Secret", { BETTER_AUTH_SECRET: "short" }, "BETTER_AUTH_SECRET"],
    ["change-me", { BETTER_AUTH_SECRET: `change-me${"x".repeat(40)}` }, "BETTER_AUTH_SECRET"],
    ["Secret fehlt", { BETTER_AUTH_SECRET: undefined }, "BETTER_AUTH_SECRET"],
    ["Master-Key fehlt", { DATA_MASTER_KEY: undefined }, "DATA_MASTER_KEY"],
    ["Master-Key ungültig", { DATA_MASTER_KEY: "abc" }, "DATA_MASTER_KEY"],
    ["API_ORIGIN http", { API_ORIGIN: "http://app.example.org" }, "API_ORIGIN"],
    [
      "APP_ORIGIN http",
      { APP_ORIGIN: "https://app.example.org,http://x.example.org" },
      "APP_ORIGIN",
    ],
    ["RP-ID passt nicht", { PASSKEY_RP_ID: "other.org" }, "PASSKEY_RP_ID"],
    ["offene Registrierung", { OPEN_SIGNUP: "true" }, "OPEN_SIGNUP"],
    ["Rate Limit aus", { RATE_LIMIT_ENABLED: "false" }, "RATE_LIMIT_ENABLED"],
    ["SMTP_HOST fehlt", { SMTP_HOST: undefined }, "SMTP_HOST"],
    ["SMTP_IGNORE_TLS", { SMTP_IGNORE_TLS: "true" }, "SMTP_IGNORE_TLS"],
    ["nur SMTP_USER", { SMTP_USER: "u" }, "SMTP_USER"],
    ["S3 Dev-Secret", { S3_SECRET_KEY: "gng-dev-secret" }, "S3_SECRET_KEY"],
  ])("Fehler: %s", (_n, override, needle) => {
    expect(api(override).errors.some((e) => e.includes(needle))).toBe(true);
  });
  test("RP-ID darf Elterndomain des Hosts sein", () => {
    expect(
      api({ APP_ORIGIN: "https://eigenhand.example.org", PASSKEY_RP_ID: "example.org" }).errors,
    ).toEqual([]);
  });
  test("leere ADMIN_EMAILS: nur Warnung", () => {
    const r = api({ ADMIN_EMAILS: "" });
    expect(r.errors).toEqual([]);
    expect(r.warnings.length).toBe(1);
  });
  test("Worker ohne SMTP-Bedarf (Sandbox) braucht keinen SMTP_HOST", () => {
    const s = { ...good, SMTP_HOST: undefined };
    expect(checkProductionConfig(s, { role: "worker", needsSmtp: false }).errors).toEqual([]);
    expect(checkProductionConfig(s, { role: "worker", needsSmtp: true }).errors.length).toBe(1);
  });
  test("Worker prüft keine API-only-Werte", () => {
    const s = {
      ...good,
      BETTER_AUTH_SECRET: undefined,
      API_ORIGIN: undefined,
      OPEN_SIGNUP: "true",
    };
    expect(checkProductionConfig(s, { role: "worker", needsSmtp: true }).errors).toEqual([]);
  });
});

describe("SMTP-Transport", () => {
  const base = parseEnv({ DATA_MASTER_KEY: KEY });
  test("Dev-Standard: kein Login, kein TLS-Zwang, ignoreTLS aus", () => {
    const o = smtpTransportOptions(base);
    expect(o).toMatchObject({ secure: false, ignoreTLS: false, requireTLS: false });
    expect("auth" in o).toBe(false);
    expect(o.connectionTimeout).toBeGreaterThan(0);
  });
  test("Auth nur mit User und Passwort; SECURE/REQUIRE_TLS", () => {
    const o = smtpTransportOptions(
      parseEnv({
        DATA_MASTER_KEY: KEY,
        SMTP_USER: "u",
        SMTP_PASSWORD: "p",
        SMTP_SECURE: "true",
        SMTP_REQUIRE_TLS: "1",
        SMTP_PORT: "465",
      }),
    );
    expect(o).toMatchObject({
      secure: true,
      requireTLS: true,
      port: 465,
      auth: { user: "u", pass: "p" },
    });
    expect("auth" in smtpTransportOptions({ ...base, SMTP_USER: "u" })).toBe(false);
  });
});

describe("Client-IP hinter Proxys", () => {
  const ip = async (
    xff: string | undefined,
    cfg: { trustProxy: boolean; trustProxyHops?: number },
  ) => {
    let got = "";
    const app = createApp({ config: cfg } as never);
    app.get("/ip", (c) => {
      got = clientIp(c as never);
      return c.text("ok");
    });
    await app.request("/ip", { headers: xff ? { "x-forwarded-for": xff } : {} });
    return got;
  };
  test("1 Hop: letzter Eintrag, Client-Präfix wird ignoriert", async () => {
    expect(await ip("6.6.6.6, 1.2.3.4", { trustProxy: true })).toBe("1.2.3.4");
  });
  test("2 Hops (Traefik -> Caddy): vorletzter Eintrag", async () => {
    expect(await ip("6.6.6.6, 1.2.3.4, 10.0.0.2", { trustProxy: true, trustProxyHops: 2 })).toBe(
      "1.2.3.4",
    );
  });
  test("weniger Einträge als Hops: erster", async () => {
    expect(await ip("1.2.3.4", { trustProxy: true, trustProxyHops: 3 })).toBe("1.2.3.4");
  });
  test("ohne TRUST_PROXY wird XFF ignoriert", async () => {
    expect(await ip("1.2.3.4", { trustProxy: false })).not.toBe("1.2.3.4");
  });
});
