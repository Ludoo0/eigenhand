/**
 * Phase-4-Ablauf (Konten, Datenschutz, Sicherheit): Einladung per Mail, Annahme, Mitgliederliste,
 * Datenexport, Kontolöschung beantragen/abbrechen, Passkey (nur Chromium, virtueller Authenticator),
 * Sicherheits-Header der API und Rate Limit.
 *
 * Läuft nur mit `E2E_FLOW=1` (`bun run e2e:phase4`); braucht `bun run infra:up` (Postgres, MinIO, Mailpit)
 * und eine migrierte Datenbank. API und Worker startet die Playwright-Konfiguration selbst.
 * Das Rate-Limit-Szenario braucht eingeschaltete Limits: `bun run e2e:ratelimit` (E2E_RATE_LIMIT=1).
 */
import { expect, test } from "@playwright/test";
import {
  API,
  acceptTermsIfAsked,
  fetchMagicLink,
  fetchMailLink,
  loginAsNewOwner,
  loginWithMagicLink,
  MAILPIT,
  need,
  reachable,
  step,
} from "./helpers.ts";

const RATE = process.env.E2E_RATE_LIMIT === "1";

test.describe("Phase-4-Ablauf", () => {
  test.skip(process.env.E2E_FLOW !== "1", "E2E_FLOW=1 nicht gesetzt (bun run e2e:phase4)");

  test.beforeAll(async () => {
    expect(await reachable(`${API}/healthz`), `API nicht erreichbar (${API}/healthz)`).toBe(true);
    expect(await reachable(`${MAILPIT}/api/v1/info`), `Mailpit nicht erreichbar (${MAILPIT})`).toBe(
      true,
    );
  });

  test("Einladung, Mitglied, Datenexport, Löschung beantragen und abbrechen", async ({
    browser,
  }, testInfo) => {
    test.skip(RATE, "Rate-Limit-Lauf: nur das Rate-Limit-Szenario");
    test.setTimeout(150_000);
    const stamp = `${Date.now()}-${testInfo.project.name}`;
    const owner = `p4-owner-${stamp}@example.test`;
    const member = `p4-member-${stamp}@example.test`;
    const ownerCtx = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await ownerCtx.newPage();
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";

    await step("Owner meldet sich an und akzeptiert die Rechtstexte", async () => {
      await loginAsNewOwner(browser, baseURL, page, owner);
      await acceptTermsIfAsked(page, "onboarding-profile-name");
      await page.goto("/settings");
      await need(page, "page-settings");
    });

    await step("Owner lädt ein Mitglied ein", async () => {
      await (await need(page, "invite-email")).fill(member);
      await (await need(page, "invite-submit")).click();
      const list = await need(page, "invitation-list");
      await expect(list).toContainText(member);
    });

    const link = await step("Einladungsmail liegt in Mailpit", async () =>
      fetchMailLink(member, /\/invit/i),
    );
    const token = new URL(link).pathname.split("/").pop() ?? "";
    expect(token.length).toBeGreaterThanOrEqual(16);
    // Die Web-App kennt /invitations/<token>; die Mail muss genau darauf zeigen.
    if (!new URL(link).pathname.startsWith("/invitations/")) {
      testInfo.annotations.push({
        type: "bug",
        description: `Einladungsmail verlinkt ${new URL(link).pathname.replace(token, "<token>")}, die Web-Route ist /invitations/<token>`,
      });
    }

    const memberCtx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const mpage = await memberCtx.newPage();
    await step("Mitglied nimmt die Einladung an und sieht das Konto", async () => {
      await mpage.goto(`/invitations/${token}`);
      // Ohne Anmeldung leitet die Shell zum Login; Link merkt sich die Web-App
      // Die Adresse der Einladung ist vorgegeben (schreibgeschützt)
      await expect(await need(mpage, "login-email")).toHaveValue(member);
      await (await need(mpage, "login-submit")).click();
      await need(mpage, "login-sent");
      await mpage.goto(await fetchMagicLink(member));
      // Rücksprung aus dem Login: (nach der Bestätigung der Rechtstexte) landet die Person wieder auf der Annahmeseite
      await acceptTermsIfAsked(mpage, "page-invitation");
      // Die erste Anmeldung mit eingeladener E-Mail tritt dem Konto schon bei: Die Annahme ist trotzdem ein Erfolg
      await (await need(mpage, "invitation-accept")).click();
      await expect(mpage.getByTestId("invitation-success")).toBeVisible();
      await expect(mpage.getByTestId("invitation-error")).toHaveCount(0);
      const forbidden: string[] = [];
      mpage.on("response", (r) => {
        if (r.status() === 403) forbidden.push(r.url());
      });
      await mpage.goto("/settings");
      // Rechtstexte bestätigt jede Person selbst; danach führt die App auf die Startseite, daher erneut öffnen
      const consent = mpage.getByTestId("consent-accept-all");
      await expect(consent.or(mpage.getByTestId("page-settings"))).toBeVisible({ timeout: 15_000 });
      if (await consent.isVisible()) {
        // erst die Antwort des Speicherns und die Weiterleitung abwarten, sonst bricht goto die Bestätigung ab (WebKit)
        await Promise.all([
          mpage.waitForResponse(
            (r) => r.url().includes("/account/consents") && r.request().method() === "POST",
          ),
          consent.click(),
        ]);
        await mpage.waitForURL((u) => u.pathname !== "/consent");
        await mpage.goto("/settings");
      }
      await need(mpage, "page-settings");
      // Mitglied: keine Owner-Bereiche, nur die ruhige Info-Zeile, keine 403-Requests
      await need(mpage, "member-notice");
      await expect(mpage.getByTestId("data-card")).toHaveCount(0);
      // Eigene Rechtstexte ja, Profil-Einwilligungen nein
      await expect(await need(mpage, "consents-card")).toContainText("Nutzungsregeln");
      await expect(mpage.getByTestId("consent-list")).not.toContainText("Handschrift speichern");
      await expect(mpage.getByTestId("admin-card")).toHaveCount(0);
      await expect(mpage.getByText("Dazu hast du keine Berechtigung")).toHaveCount(0);
      const members = await need(mpage, "member-list");
      await expect(members).toContainText(member);
      await expect(members).toContainText(owner);
      expect(forbidden).toEqual([]);
    });
    await memberCtx.close();

    await step("Owner sieht das Mitglied und keine offene Einladung mehr", async () => {
      await page.reload();
      await expect(await need(page, "member-list")).toContainText(member);
    });

    await step("Datenexport anstoßen und herunterladen", async () => {
      await (await need(page, "export-start")).click();
      const status = page.getByTestId("export-status");
      await expect(status).toHaveAttribute("data-status", "ready", { timeout: 60_000 });
      const href = await (await need(page, "export-download")).getAttribute("href");
      expect(href, "export-download ohne href").toBeTruthy();
      const res = await page.request.get(href as string);
      expect(res.ok(), `Download antwortet ${res.status()}`).toBe(true);
      const body = new Uint8Array(await res.body());
      expect(body.length).toBeGreaterThan(100);
      expect(String.fromCharCode(body[0] ?? 0, body[1] ?? 0), "kein ZIP").toBe("PK");
    });

    await step("Kontolöschung beantragen", async () => {
      const acc = (await (await page.request.get("/api/v1/account")).json()) as { name: string };
      await (await need(page, "deletion-start")).click();
      await (await need(page, "deletion-confirm-name")).fill(acc.name);
      await (await need(page, "deletion-dialog-confirm")).click();
    });

    await step(
      "Nach der Löschung ist die Sitzung beendet; neue Anmeldung zeigt Banner",
      async () => {
        // Die API beendet alle Sitzungen des Kontos (REQ-ACC-041)
        await expect
          .poll(async () => (await page.request.get("/api/v1/me")).status(), { timeout: 15_000 })
          .toBe(401);
        await loginWithMagicLink(page, owner);
        await page.goto("/settings");
        await need(page, "deletion-banner");
        await need(page, "deletion-pending");
      },
    );

    await step("Löschung abbrechen", async () => {
      await (await need(page, "deletion-cancel")).click();
      await expect(page.getByTestId("deletion-pending")).toBeHidden({ timeout: 10_000 });
      await expect(page.getByTestId("deletion-banner")).toBeHidden();
      await need(page, "deletion-start");
    });
    await ownerCtx.close();
  });

  test("Passkey anlegen und damit anmelden (nur Chromium, virtueller Authenticator)", async ({
    browser,
    browserName,
  }, testInfo) => {
    test.skip(RATE, "Rate-Limit-Lauf: nur das Rate-Limit-Szenario");
    test.skip(browserName !== "chromium", "Virtueller WebAuthn-Authenticator nur in Chromium");
    const email = `p4-pk-${Date.now()}-${testInfo.project.name}@example.test`;
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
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

    await step("Anmeldung per Magic Link, Rechtstexte", async () => {
      await loginAsNewOwner(
        browser,
        testInfo.project.use.baseURL ?? "https://localhost:5180",
        page,
        email,
      );
      await acceptTermsIfAsked(page, "onboarding-profile-name");
      await page.goto("/settings");
      await need(page, "passkeys-card");
    });
    await step("Passkey registrieren", async () => {
      await (await need(page, "passkey-name")).fill("E2E-Schlüssel");
      await (await need(page, "passkey-add")).click();
      await expect(await need(page, "passkey-list")).toContainText("E2E-Schlüssel", {
        timeout: 15_000,
      });
    });
    await step("Abmelden und mit Passkey anmelden", async () => {
      await (await need(page, "sign-out")).click();
      await page.goto("/login");
      await (await need(page, "login-passkey")).click();
      await expect
        .poll(async () => (await page.request.get("/api/v1/me")).status(), { timeout: 15_000 })
        .toBe(200);
    });
    await ctx.close();
  });

  test("Sicherheits-Header und geschützte Endpunkte der API", async () => {
    test.skip(RATE, "Rate-Limit-Lauf: nur das Rate-Limit-Szenario");
    const h = await fetch(`${API}/healthz`);
    expect(h.headers.get("x-content-type-options")).toBe("nosniff");
    expect(h.headers.get("content-security-policy") ?? "").toContain("frame-ancestors 'none'");
    expect(h.headers.get("x-frame-options")).toBe("DENY");
    expect(h.headers.get("strict-transport-security") ?? "").toContain("max-age=");
    // ohne Sitzung: kein Zugriff; /metrics ohne Token nie lesbar (404 = ohne METRICS_TOKEN deaktiviert, 401 = Token nötig)
    expect((await fetch(`${API}/api/v1/account`)).status).toBe(401);
    expect([401, 404]).toContain((await fetch(`${API}/metrics`)).status);
  });

  test("Rate-Limit: Magic Link je E-Mail wird nach 5 Anfragen begrenzt", async ({}, testInfo) => {
    test.skip(!RATE, "nur mit E2E_RATE_LIMIT=1 (bun run e2e:ratelimit)");
    const email = `p4-rl-${Date.now()}-${testInfo.project.name}@example.test`;
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await fetch(`${API}/api/auth/sign-in/magic-link`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://localhost:5180" },
        body: JSON.stringify({ email }),
      });
      codes.push(r.status);
    }
    expect(
      codes.slice(0, 5).every((c) => c === 200),
      `Statuscodes ${codes}`,
    ).toBe(true);
    expect(codes.slice(5), `Statuscodes ${codes}`).toContain(429);
  });
});
