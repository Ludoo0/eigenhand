import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

/**
 * Landingpage gegen einen laufenden Produktions-Stack bzw. ein Gateway (ADR-0025, docs/process/deploy.md):
 * Auslieferung, Platzhalter, Kopfdaten, robots/sitemap, X-Robots-Tag, ohne JavaScript, Demo unter der echten CSP.
 * Erwartungen per Umgebung (Standard: showcase ohne Kontakt/Impressum):
 *   STACK_URL (https://localhost:18443), STACK_DEMO_MODE (showcase|off), STACK_EXPECT_ORIGIN (Origin aus
 *   EIGENHAND_DOMAIN, ohne Schrägstrich), STACK_EXPECT_CONTACT, STACK_EXPECT_LABEL, STACK_EXPECT_IMPRINT,
 *   STACK_EXPECT_MAX (Standard 600).
 * Aufruf: bun run e2e:landing-stack
 */
const MODE = process.env.STACK_DEMO_MODE ?? "showcase";
const SHOWCASE = MODE === "showcase";
const ORIGIN = (process.env.STACK_EXPECT_ORIGIN ?? "").replace(/\/$/, "");
const CONTACT = process.env.STACK_EXPECT_CONTACT ?? "";
const LABEL = process.env.STACK_EXPECT_LABEL || "Zugang anfragen";
const IMPRINT = process.env.STACK_EXPECT_IMPRINT ?? "";
const MAX = process.env.STACK_EXPECT_MAX ?? "600";
const SESSION_COOKIE = "__Host-gng_session=e2e-dummy";

const meta = (html: string, attr: "name" | "property", key: string): string | undefined =>
  html.match(new RegExp(`<meta[^>]*${attr}="${key}"[^>]*content="([^"]*)"`, "i"))?.[1] ??
  html.match(new RegExp(`<meta[^>]*content="([^"]*)"[^>]*${attr}="${key}"`, "i"))?.[1];

test.describe(`Gateway DEMO_MODE=${MODE}`, () => {
  test("robots.txt und sitemap.xml passen zum Modus", async ({ request }) => {
    const robots = await request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    expect(robots.headers()["content-type"]).toContain("text/plain");
    const text = await robots.text();
    const sitemap = await request.get("/sitemap.xml");
    if (SHOWCASE) {
      expect(text).toMatch(/^Allow: \/\$?$/m);
      expect(text).toMatch(/^Allow: \/privacy$/m);
      expect(text).toMatch(/^Disallow: \/api\/$/m);
      expect(text).toMatch(/^Disallow: \/login$/m);
      expect(text).not.toMatch(/^Disallow: \/$/m);
      expect(text).toMatch(/^Sitemap: https?:\/\/\S+\/sitemap\.xml$/m);
      if (ORIGIN) expect(text).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
      expect(sitemap.status()).toBe(200);
      const xml = await sitemap.text();
      const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] ?? "");
      expect(locs).toHaveLength(2);
      expect(locs[0]).toMatch(/^https?:\/\/[^/]+\/$/);
      expect(locs[1]).toMatch(/^https?:\/\/[^/]+\/privacy$/);
      if (ORIGIN) expect(locs).toEqual([`${ORIGIN}/`, `${ORIGIN}/privacy`]);
    } else {
      expect(text).toMatch(/^Disallow: \/$/m);
      expect(text).not.toMatch(/Allow: \//);
      expect(sitemap.status()).toBe(404);
    }
  });

  test("X-Robots-Tag: noindex auf App und API, nicht auf Landingpage und /privacy", async ({
    request,
  }) => {
    for (const path of [
      "/login",
      "/settings",
      "/documents/x",
      "/favicon.svg",
      "/api/v1/me",
      "/healthz",
    ]) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.headers()["x-robots-tag"], path).toContain("noindex");
    }
    const home = await request.get("/");
    const privacy = await request.get("/privacy");
    if (SHOWCASE) {
      expect(home.headers()["x-robots-tag"]).toBeUndefined();
      expect(privacy.headers()["x-robots-tag"]).toBeUndefined();
    } else {
      expect(home.headers()["x-robots-tag"]).toContain("noindex");
      expect(privacy.headers()["x-robots-tag"]).toContain("noindex");
    }
  });

  test("Vorlage und Rohdatei der Landingpage sind nie öffentlich", async ({ request }) => {
    for (const path of [
      "/landing.html",
      "/landing.tpl.html",
      "/privacy.html",
      "/privacy.tpl.html",
    ]) {
      expect((await request.get(path)).status(), path).toBe(404);
    }
  });

  test("Sicherheits-Header bleiben auf der Startseite", async ({ request }) => {
    const res = await request.get("/");
    const h = res.headers();
    expect(h["content-security-policy"]).toContain("script-src 'self'");
    expect(h["content-security-policy"]).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["strict-transport-security"]).toBeTruthy();
  });

  test("Mit Session-Cookie liefert / die App, ohne die Landingpage", async ({ request }) => {
    const res = await request.get("/", { headers: { cookie: SESSION_COOKIE } });
    const html = await res.text();
    expect(res.status()).toBe(200);
    expect(html).toContain('id="root"');
    expect(html).not.toContain('data-testid="landing"');
    expect(res.headers()["x-robots-tag"]).toContain("noindex");
  });

  test("Ohne Cookie: Landingpage (showcase) bzw. App (off)", async ({ request }) => {
    const res = await request.get("/");
    const html = await res.text();
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/html");
    if (!SHOWCASE) {
      expect(html).toContain('id="root"');
      expect(html).not.toContain('data-testid="landing"');
      return;
    }
    expect(res.headers()["cache-control"]).toMatch(/public, max-age=\d+/);
    expect(res.headers().vary).toContain("Cookie");
    expect(html).toContain('data-testid="landing"');
    expect(html).not.toMatch(/__LANDING_|__DEMO_|LANDING:(IF|ENDIF)|@@\{|\}@@/);
    expect(html).not.toContain('id="root"');
  });
});

test.describe("Datenschutzseite /privacy", () => {
  test("Mit Session-Cookie liefert /privacy die App", async ({ request }) => {
    const res = await request.get("/privacy", { headers: { cookie: SESSION_COOKIE } });
    const html = await res.text();
    expect(res.status()).toBe(200);
    expect(html).toContain('id="root"');
    expect(res.headers().vary ?? "").toContain("Cookie");
  });

  test("Ohne Cookie: vorgerendert (showcase) bzw. App (off)", async ({ request }) => {
    const res = await request.get("/privacy");
    const html = await res.text();
    expect(res.status()).toBe(200);
    if (!SHOWCASE) {
      expect(html).toContain('id="root"');
      expect(res.headers()["x-robots-tag"]).toContain("noindex");
      return;
    }
    const h = res.headers();
    expect(h["content-type"]).toContain("text/html");
    expect(h["cache-control"]).toMatch(/public, max-age=\d+/);
    expect(h.vary).toContain("Cookie");
    expect(h["x-robots-tag"]).toBeUndefined();
    expect(html).not.toMatch(/__LANDING_|__DEMO_|LANDING:(IF|ENDIF)|@@\{|\}@@/);
    expect(html).not.toContain('id="root"');
    expect(html).toMatch(/<html[^>]*lang="de"/);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1] ?? "";
    const home = (await (await request.get("/")).text()).match(/<title>([^<]+)<\/title>/)?.[1];
    expect(title).toMatch(/Datenschutz/i);
    expect(title).not.toBe(home);
    expect(title.length).toBeLessThanOrEqual(70);
    expect((meta(html, "name", "description") ?? "").length).toBeGreaterThan(50);
    const canonical = html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/)?.[1] ?? "";
    expect(canonical).toMatch(/^https?:\/\/[^/]+\/privacy$/);
    if (ORIGIN) expect(canonical).toBe(`${ORIGIN}/privacy`);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    // Impressum-Link nur mit Variable
    if (IMPRINT) expect(html).toContain(IMPRINT.replace(/&/g, "&amp;"));
    else expect(html).not.toMatch(/Impressum/);
  });

  test("Lesbar ohne JavaScript", async ({ browser, baseURL }) => {
    test.skip(!SHOWCASE, "DEMO_MODE=off: App");
    const context = await browser.newContext({
      javaScriptEnabled: false,
      ignoreHTTPSErrors: true,
      baseURL,
    });
    const page = await context.newPage();
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect((await page.locator("body").innerText()).length).toBeGreaterThan(500);
    await expect(page.getByRole("link", { name: "Impressum" })).toHaveCount(IMPRINT ? 1 : 0);
    await context.close();
  });
});

test.describe("GET /api/v1/public/config", () => {
  test("liefert die gesetzten Werte (noindex auf der API ist ok)", async ({ request }) => {
    const res = await request.get("/api/v1/public/config");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/json");
    expect(res.headers()["cache-control"]).toMatch(/public, max-age=\d+/);
    expect(await res.json()).toEqual({
      demoMode: MODE,
      imprintUrl: IMPRINT || null,
      contactUrl: CONTACT || null,
      contactLabel: LABEL,
    });
  });
});

test.describe("Landingpage Inhalt (nur showcase)", () => {
  test.skip(!SHOWCASE, "DEMO_MODE=off: keine Landingpage");

  test("Kopfdaten: title, description, canonical, Open Graph, JSON-LD", async ({ request }) => {
    const html = await (await request.get("/")).text();
    expect(html).toMatch(/<html[^>]*lang="de"/);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1] ?? "";
    expect(title.length).toBeGreaterThan(10);
    expect(title.length).toBeLessThanOrEqual(70);
    const description = meta(html, "name", "description") ?? "";
    expect(description.length).toBeGreaterThan(50);
    expect(description.length).toBeLessThanOrEqual(170);
    const canonical = html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/)?.[1] ?? "";
    expect(canonical).toMatch(/^https?:\/\/[^/]+\/$/);
    if (ORIGIN) expect(canonical).toBe(`${ORIGIN}/`);
    for (const key of ["og:title", "og:description", "og:image", "og:url", "og:type"]) {
      expect(meta(html, "property", key), key).toBeTruthy();
    }
    expect(meta(html, "property", "og:image")).toMatch(/^https?:\/\//);
    expect(meta(html, "property", "og:url")).toBe(canonical);
    expect(meta(html, "name", "twitter:card")).toBeTruthy();
    const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    expect(ld, "JSON-LD").toBeTruthy();
    const data = JSON.parse(ld ?? "{}") as Record<string, unknown>;
    expect(data["@type"]).toBe("WebApplication");
    expect(String(data.url ?? "")).toMatch(/^https?:\/\//);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    // jedes Bild hat einen Alternativtext (auch leer bei Dekoration)
    for (const img of html.match(/<img\b[^>]*>/g) ?? []) expect(img).toMatch(/\balt=/);
  });

  test("Kontakt und Impressum erscheinen nur mit Variable", async ({ request }) => {
    const html = await (await request.get("/")).text();
    if (CONTACT) {
      expect(html).toMatch(/data-testid="landing-cta-contact"/);
      expect(html).toContain(`>${LABEL}<`);
      expect(html).toContain(CONTACT.replace(/&/g, "&amp;"));
      expect(html).not.toContain('data-testid="landing-no-contact"');
    } else {
      expect(html).not.toContain('data-testid="landing-cta-contact"');
      expect(html).toContain('data-testid="landing-no-contact"');
    }
    if (IMPRINT) {
      expect(html).toContain('data-testid="landing-imprint"');
      expect(html).toContain(IMPRINT.replace(/&/g, "&amp;"));
    } else {
      expect(html).not.toContain('data-testid="landing-imprint"');
    }
  });

  test("Lesbar ohne JavaScript", async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      ignoreHTTPSErrors: true,
      baseURL,
    });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.getByTestId("landing")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("landing-cta-demo")).toBeVisible();
    await expect(page.getByTestId("landing-login")).toBeVisible();
    await expect(page.getByTestId("demo-noscript")).toBeVisible();
    await expect(page.getByTestId("demo-preview")).toBeVisible();
    await expect(page.getByTestId("landing-cta-contact")).toHaveCount(CONTACT ? 1 : 0);
    await expect(page.getByTestId("landing-imprint")).toHaveCount(IMPRINT ? 1 : 0);
    await expect(page.getByTestId("landing-no-contact")).toHaveCount(CONTACT ? 0 : 1);
    await context.close();
  });

  test("Demo unter der echten CSP: tippen, Vorschau, PDF", async ({ page }, testInfo) => {
    const violations: string[] = [];
    page.on("console", (m) => {
      if (/content security policy|refused to/i.test(m.text())) violations.push(m.text());
    });
    await page.goto("/");
    await page.getByTestId("landing-cta-demo").click();
    const text = page.getByTestId("demo-text");
    await expect(text).toBeVisible({ timeout: 30_000 });
    await expect(text).toHaveAttribute("maxlength", MAX);
    await text.fill("Hallo aus dem Produktions-Stack.");
    await expect(page.getByTestId("demo-preview").last().locator("svg")).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("demo-download").click();
    const path = testInfo.outputPath("demo.pdf");
    await (await downloadPromise).saveAs(path);
    expect((await readFile(path)).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(violations).toEqual([]);
  });
});
