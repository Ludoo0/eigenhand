/**
 * Einladung ohne Anmeldung (ADR-0024): Formular unter /invitations/<token>, danach Passkey-Schritt.
 *
 * Läuft nur mit `E2E_FLOW=1` (`E2E_FLOW=1 playwright test -c tests/e2e/playwright.config.ts invitation-flow`);
 * braucht API, Postgres und Mailpit. Empfohlen: `E2E_DATABASE_URL` auf eine Wegwerf-Datenbank setzen.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  API,
  adminLogin,
  createInvite,
  fetchInviteCode,
  invitePath,
  loginAsNewOwner,
  MAILPIT,
  need,
  reachable,
  step,
  submitInviteForm,
} from "./helpers.ts";

const RATE = process.env.E2E_RATE_LIMIT === "1";
const me = (page: Page) => page.request.get("/api/v1/me");

test.describe("Einladung annehmen (Formular)", () => {
  test.skip(process.env.E2E_FLOW !== "1", "E2E_FLOW=1 nicht gesetzt");
  test.skip(RATE, "Rate-Limit-Lauf: nur das Rate-Limit-Szenario");

  test.beforeAll(async () => {
    expect(await reachable(`${API}/healthz`), `API nicht erreichbar (${API}/healthz)`).toBe(true);
    expect(await reachable(`${MAILPIT}/api/v1/info`), `Mailpit nicht erreichbar (${MAILPIT})`).toBe(
      true,
    );
  });

  test("Einladung mit Adresse: Formular, Passkey anlegen (Chromium, virtueller Authenticator)", async ({
    browser,
    browserName,
  }, testInfo) => {
    test.skip(browserName !== "chromium", "Virtueller WebAuthn-Authenticator nur in Chromium");
    test.setTimeout(90_000);
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const email = `inv-pk-${Date.now()}-${testInfo.project.name}@example.test`;
    const admin = await adminLogin(browser, baseURL);
    const inv = await createInvite(admin.page, { email });
    await admin.ctx.close();

    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    await step("Formular zeigt die gesperrte Adresse; ohne Häkchen kein Absenden", async () => {
      await page.goto(invitePath(inv.link));
      await need(page, "invite-form");
      await expect(page.getByTestId("invite-email")).toHaveValue(email);
      await expect(page.getByTestId("invite-email")).toBeDisabled();
      await expect(page.getByTestId("invite-send-code")).toHaveCount(0);
      await expect(page.getByTestId("invite-submit")).toBeDisabled();
    });
    await step("Häkchen, „Zugang anlegen“, Passkey-Schritt sichtbar", async () => {
      await (await need(page, "invite-name")).fill("Einladung Test");
      await submitInviteForm(page);
      await need(page, "invite-passkey-step");
      expect((await me(page)).status()).toBe(200);
    });
    await step("Passkey anlegen, Startseite", async () => {
      await (await need(page, "invite-passkey-create")).click();
      await need(page, "onboarding-profile-name");
      await expect(page).not.toHaveURL(/\/invitations\//);
    });
    await step("Passkey ist in den Einstellungen gelistet", async () => {
      await page.goto("/settings");
      await need(page, "passkeys-card");
      await expect(page.getByTestId("passkey-list").locator("li")).toHaveCount(1);
    });
    await ctx.close();
  });

  test("Link ohne Adresse: falscher Code, dann richtiger Code legt den Zugang an", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const email = `inv-code-${Date.now()}-${testInfo.project.name}@example.test`;
    const admin = await adminLogin(browser, baseURL);
    const inv = await createInvite(admin.page, {});
    await admin.ctx.close();

    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const page = await ctx.newPage();
    await step("Adresse eingeben, Code senden", async () => {
      await page.goto(invitePath(inv.link));
      await need(page, "invite-form");
      await expect(page.getByTestId("invite-code")).toHaveCount(0);
      await (await need(page, "invite-email")).fill(email);
      await (await need(page, "invite-send-code")).click();
      await need(page, "invite-code-sent");
    });
    const real = await fetchInviteCode(email);
    const wrong = real === "000000" ? "111111" : "000000";
    await step("Falscher Code: deutsche Fehlermeldung, kein Zugang", async () => {
      await (await need(page, "invite-code")).fill(wrong);
      await submitInviteForm(page);
      await expect(await need(page, "invite-error")).toContainText("Der Code stimmt nicht");
      expect((await me(page)).status()).toBe(401);
    });
    await step(
      "Richtiger Code: Zugang angelegt, „Später“ führt angemeldet zur Startseite",
      async () => {
        await (await need(page, "invite-code")).fill(real);
        await (await need(page, "invite-submit")).click();
        await need(page, "invite-passkey-step");
        await (await need(page, "invite-passkey-later")).click();
        await need(page, "onboarding-profile-name");
        expect((await me(page)).status()).toBe(200);
      },
    );
    await step("Einladung ist verbraucht: Link zeigt „ungültig“", async () => {
      const other = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
      const op = await other.newPage();
      await op.goto(invitePath(inv.link));
      await expect(await need(op, "invitation-error")).toContainText("ungültig");
      await other.close();
    });
    await ctx.close();
  });

  test("Schon vorhandene Adresse: Hinweis „schon einen Zugang“", async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const email = `inv-dup-${Date.now()}-${testInfo.project.name}@example.test`;
    const first = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    await loginAsNewOwner(browser, baseURL, await first.newPage(), email);
    await first.close();

    const admin = await adminLogin(browser, baseURL);
    const inv = await createInvite(admin.page, {});
    await admin.ctx.close();

    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const page = await ctx.newPage();
    await page.goto(invitePath(inv.link));
    await need(page, "invite-form");
    await (await need(page, "invite-email")).fill(email);
    await (await need(page, "invite-send-code")).click();
    // Schon „Code senden“ meldet den Konflikt (409 invitation.already_member).
    await expect(await need(page, "invite-error")).toContainText("schon einen Zugang");
    expect((await me(page)).status()).toBe(401);
    await ctx.close();
  });

  test("Unbekannter Einladungslink: ungültig-Meldung", async ({ browser }, testInfo) => {
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const page = await ctx.newPage();
    await page.goto("/invitations/does-not-exist-token");
    await expect(await need(page, "invitation-error")).toContainText("ungültig");
    await ctx.close();
  });
});
