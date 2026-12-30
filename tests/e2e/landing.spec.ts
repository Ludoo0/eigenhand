import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

/**
 * Landingpage und Demo (ADR-0025) im Vite-Dev-Server mit VITE_DEMO_MODE=showcase.
 * Läuft nur über tests/e2e/playwright.landing.config.ts (bun run e2e:landing): Projekte "*-contact" starten die
 * SPA mit Kontakt- und Impressum-URL, Projekte "*-nocontact" ohne. Die API wird nicht gebraucht: /api/v1/me wird
 * für Besucher (401) bzw. angemeldete Nutzer (Me-Objekt) im Browser beantwortet.
 */
const CONTACT_URL = "mailto:kontakt@example.test";
const CONTACT_LABEL = "Zugang anfragen";
const IMPRINT_URL = "https://example.test/impressum";

async function asVisitor(page: Page): Promise<void> {
  await page.route("**/api/v1/me", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/problem+json",
      body: JSON.stringify({
        type: "about:blank",
        title: "Unauthorized",
        status: 401,
        code: "unauthenticated",
      }),
    }),
  );
}

async function asMember(page: Page): Promise<void> {
  // übrige API-Aufrufe der App: leere Antworten (kein Backend im Landing-Lauf); /me unten hat Vorrang
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  await page.route("**/api/v1/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        userId: "u1",
        email: "mitglied@example.test",
        displayName: "Mitglied",
        locale: "de",
        theme: "system",
        accountId: "00000000-0000-4000-8000-000000000001",
        consents: [],
        isAdmin: false,
        freshUntil: null,
      }),
    }),
  );
}

test.describe("Landingpage und Demo", () => {
  test("Besucher sehen die Landingpage ohne Anmeldung", async ({ page }) => {
    await asVisitor(page);
    await page.goto("/");
    await expect(page.getByTestId("landing")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByTestId("landing-cta-demo")).toBeVisible();
    await expect(page.getByTestId("landing-login")).toHaveAttribute("href", "/login");
    expect(page.url()).not.toContain("/login");
  });

  test("Demo: Text tippen, Papier wählen, Vorschau ändert sich, PDF-Download", async ({
    page,
  }, testInfo) => {
    await asVisitor(page);
    await page.goto("/");
    await page.getByTestId("landing-cta-demo").click();
    const text = page.getByTestId("demo-text");
    await expect(text).toBeVisible({ timeout: 30_000 });
    const preview = page.getByTestId("demo-preview").last();
    await expect(preview.locator("svg")).toBeVisible();

    await text.fill("Hallo Welt, das ist meine Demo.");
    await expect(page.getByTestId("demo-count")).toContainText("31 /");
    const before = await preview.innerHTML();
    await text.fill("Ganz anderer Text für die Vorschau.");
    await expect.poll(async () => preview.innerHTML()).not.toBe(before);

    for (const id of ["blank", "lined", "grid"] as const) {
      await page.getByTestId(`demo-paper-${id}`).click();
      await expect(page.getByTestId(`demo-paper-${id}`)).toHaveAttribute("aria-pressed", "true");
    }

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("demo-download").click();
    const download = await downloadPromise;
    const path = testInfo.outputPath("demo.pdf");
    await download.saveAs(path);
    const bytes = await readFile(path);
    expect(bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1000);
  });

  test("/en: englische Startseite, Demo und Wechsel der Sprache", async ({ page }) => {
    await asVisitor(page);
    await page.goto("/en");
    await expect(page.getByTestId("landing")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page).toHaveTitle(/typed text in your handwriting/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("In your handwriting.");
    await expect(page.getByTestId("landing-unofficial")).toContainText("not affiliated");
    await page.getByTestId("landing-cta-demo").click();
    await expect(page.getByTestId("demo-text")).toHaveValue(/^Dear Grandma,/, { timeout: 30_000 });
    await expect(page.getByTestId("demo-count")).toContainText("characters");
    await page.getByTestId("landing-other-lang").click();
    await expect(page).toHaveURL(/:\d+\/$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    // volles Neuladen: WebKit braucht am ungebündelten Dev-Server länger als 5 s
    await expect(page.getByRole("heading", { level: 1 })).toContainText("In deiner Handschrift.", {
      timeout: 30_000,
    });
  });

  test("Angemeldete landen von /en in der App", async ({ page }) => {
    await asMember(page);
    await page.goto("/en");
    await expect(page.getByTestId("app-shell")).toBeVisible();
    await expect(page).toHaveURL(/:\d+\/$/);
    await expect(page.getByTestId("landing")).toHaveCount(0);
  });

  test("Kontakt und Impressum nur mit Variable", async ({ page }, testInfo) => {
    await asVisitor(page);
    await page.goto("/");
    await expect(page.getByTestId("landing")).toBeVisible();
    if (testInfo.project.name.endsWith("-nocontact")) {
      await expect(page.getByTestId("landing-cta-contact")).toHaveCount(0);
      await expect(page.getByTestId("landing-imprint")).toHaveCount(0);
      await expect(page.getByTestId("landing-no-contact")).toBeVisible();
      await expect(page.getByTestId("landing-no-contact")).toContainText("nur mit Einladung");
    } else {
      const cta = page.getByTestId("landing-cta-contact");
      await expect(cta).toHaveAttribute("href", CONTACT_URL);
      await expect(cta).toHaveText(CONTACT_LABEL);
      await expect(page.getByTestId("landing-imprint")).toHaveAttribute("href", IMPRINT_URL);
      await expect(page.getByTestId("landing-no-contact")).toHaveCount(0);
    }
  });

  test("Angemeldete Nutzer sehen die App statt der Landingpage", async ({ page }) => {
    await asMember(page);
    await page.goto("/");
    await expect(page.getByTestId("app-shell")).toBeVisible();
    await expect(page.getByTestId("landing")).toHaveCount(0);
  });

  test("/login bleibt die Anmeldeseite", async ({ page }) => {
    await asVisitor(page);
    await page.goto("/login");
    await expect(page.getByTestId("landing")).toHaveCount(0);
    await expect(page.getByTestId("app-shell")).toBeVisible();
  });
});
