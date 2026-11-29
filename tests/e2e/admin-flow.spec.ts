/**
 * Admin-Bereich und geschlossene Registrierung (Konten nur per Einladungslink).
 *
 * Läuft nur mit `E2E_FLOW=1` (`bun run e2e:admin`); braucht `bun run infra:up` und eine migrierte Datenbank.
 * Die E2E-API läuft mit `OPEN_SIGNUP=false` und `ADMIN_EMAILS=e2e-admin@example.test`.
 * Empfohlen: `E2E_DATABASE_URL` auf eine Wegwerf-Datenbank setzen.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  API,
  acceptTermsIfAsked,
  adminLogin,
  createInvite,
  fetchMagicLink,
  loginAsNewOwner,
  loginWithMagicLink,
  MAILPIT,
  need,
  reachable,
  step,
} from "./helpers.ts";

const RATE = process.env.E2E_RATE_LIMIT === "1";

async function mailCount(email: string): Promise<number> {
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
  return ((await res.json()) as { messages?: unknown[] }).messages?.length ?? 0;
}

const me = async (page: Page) => page.request.get("/api/v1/me");

test.describe("Admin-Bereich", () => {
  test.skip(process.env.E2E_FLOW !== "1", "E2E_FLOW=1 nicht gesetzt (bun run e2e:admin)");
  test.skip(RATE, "Rate-Limit-Lauf: nur das Rate-Limit-Szenario");

  test.beforeAll(async () => {
    expect(await reachable(`${API}/healthz`), `API nicht erreichbar (${API}/healthz)`).toBe(true);
    expect(await reachable(`${MAILPIT}/api/v1/info`), `Mailpit nicht erreichbar (${MAILPIT})`).toBe(
      true,
    );
  });

  test("Admin-Link (neuer Nutzer): erzeugen, einlösen, Rücksprung, einmalig", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const person = `adm-new-${Date.now()}-${testInfo.project.name}@example.test`;
    const admin = await adminLogin(browser, baseURL);

    const link = await step(
      "Admin erzeugt in der Oberfläche einen Link (neuer Nutzer)",
      async () => {
        await admin.page.goto("/admin");
        await need(admin.page, "page-admin");
        await (await need(admin.page, "admin-tab-invitations")).click();
        await (await need(admin.page, "admin-invite-submit")).click();
        const text = await (await need(admin.page, "admin-invite-link")).innerText();
        expect(text).toContain("/invitations/");
        return text.trim();
      },
    );

    const pctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const page = await pctx.newPage();
    await step(
      "Person öffnet den Link, sieht den Hinweis und fordert den Magic Link an",
      async () => {
        await page.goto(new URL(link).pathname);
        await need(page, "login-invite-hint");
        await (await need(page, "login-email")).fill(person);
        await (await need(page, "login-submit")).click();
        await need(page, "login-sent");
      },
    );
    await step("Magic Link, Rechtstexte, Rücksprung zur Annahme, Erfolg", async () => {
      await page.goto(await fetchMagicLink(person));
      await acceptTermsIfAsked(page, "page-invitation");
      await (await need(page, "invitation-accept")).click();
      await expect(await need(page, "invitation-success")).toContainText("Dein Zugang");
      expect((await me(page)).status()).toBe(200);
    });
    await pctx.close();

    await step("Der Link ist verbraucht: weder Info noch Einlösen durch andere", async () => {
      const token = new URL(link).pathname.split("/").pop() ?? "";
      expect((await admin.page.request.get(`/api/v1/invitations/${token}`)).status()).toBe(404);
      const list = (await (await admin.page.request.get("/api/v1/admin/invitations")).json()) as {
        items: { email: string | null }[];
      };
      expect(list.items.some((i) => i.email === person)).toBe(false);
      const other = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
      const op = await other.newPage();
      await op.goto(new URL(link).pathname);
      await need(op, "login-invite-invalid");
      await other.close();
    });
    await admin.ctx.close();
  });

  test("Jeder Nutzer für sich: zweiter Nutzer per Admin-Einladung sieht keine fremden Profile", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const stamp = `${Date.now()}-${testInfo.project.name}`;
    const first = `adm-one-${stamp}@example.test`;
    const second = `adm-two-${stamp}@example.test`;
    const ctx1 = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const p1 = await ctx1.newPage();
    await loginAsNewOwner(browser, baseURL, p1, first);
    await acceptTermsIfAsked(p1, "onboarding-profile-name");
    const created = await p1.request.post("/api/v1/profiles", {
      data: { displayName: "Nur Eins" },
    });
    expect(created.status(), "Profil des ersten Nutzers").toBe(201);

    const ctx2 = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const p2 = await ctx2.newPage();
    await loginAsNewOwner(browser, baseURL, p2, second);
    await acceptTermsIfAsked(p2, "onboarding-profile-name");
    await step("Zweiter Nutzer sieht die Profile des ersten nicht", async () => {
      const list = (await (await p2.request.get("/api/v1/profiles")).json()) as {
        items: { displayName: string }[];
      };
      expect(list.items.some((p) => p.displayName === "Nur Eins")).toBe(false);
      const a1 = (await (await p1.request.get("/api/v1/account")).json()) as { id: string };
      const a2 = (await (await p2.request.get("/api/v1/account")).json()) as { id: string };
      expect(a1.id).not.toBe(a2.id);
    });
    await step(
      "Entfernte Endpunkte (Mitglieder, Owner-Einladungen, Admin-Konten): 404",
      async () => {
        for (const path of ["/account/members", "/account/invitations"]) {
          expect((await p1.request.get(`/api/v1${path}`)).status(), path).toBe(404);
        }
        const admin = await adminLogin(browser, baseURL);
        expect((await admin.page.request.get("/api/v1/admin/accounts")).status()).toBe(404);
        await admin.ctx.close();
      },
    );
    await step("Wer schon ein Konto hat, kann keine weitere Einladung annehmen (409)", async () => {
      const admin = await adminLogin(browser, baseURL);
      const inv = await createInvite(admin.page, {});
      const token = new URL(inv.link).pathname.split("/").pop() ?? "";
      const res = await p2.request.post(`/api/v1/invitations/${token}/accept`, { data: {} });
      expect(res.status()).toBe(409);
      expect(((await res.json()) as { code: string }).code).toBe("invitation.already_member");
      await admin.ctx.close();
    });
    await ctx1.close();
    await ctx2.close();
  });

  test("Admin löscht einen Nutzer mit Karenzzeit und bricht die Löschung ab", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const person = `adm-del-${Date.now()}-${testInfo.project.name}@example.test`;
    const pctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const ppage = await pctx.newPage();
    await loginAsNewOwner(browser, baseURL, ppage, person);
    await acceptTermsIfAsked(ppage, "onboarding-profile-name");
    expect((await me(ppage)).status()).toBe(200);

    const admin = await adminLogin(browser, baseURL);
    const rowOf = () =>
      admin.page.locator('li[data-testid^="admin-user-"]', { hasText: person }).first();
    await step("Admin beantragt die Löschung im Nutzer-Tab (E-Mail-Bestätigung)", async () => {
      await admin.page.goto("/admin");
      await (await need(admin.page, "admin-users-search")).fill(person);
      await expect(rowOf()).toBeVisible();
      await rowOf().getByRole("button", { name: "Löschen" }).click();
      await need(admin.page, "admin-delete-dialog");
      const confirm = admin.page.getByTestId("admin-delete-dialog-confirm");
      await expect(confirm).toBeDisabled();
      await (await need(admin.page, "admin-delete-email")).fill(person.toUpperCase());
      await expect(confirm).toBeEnabled();
      await confirm.click();
      await expect(rowOf().getByTestId("status-deletion")).toBeVisible({ timeout: 15_000 });
      await expect(rowOf().getByRole("button", { name: "Löschung abbrechen" })).toBeVisible();
    });
    await step("Die Sitzung des Nutzers ist beendet", async () => {
      await expect.poll(async () => (await me(ppage)).status(), { timeout: 15_000 }).toBe(401);
    });
    await step("Admin bricht die Löschung ab", async () => {
      await rowOf().getByRole("button", { name: "Löschung abbrechen" }).click();
      await expect(rowOf().getByTestId("status-deletion")).toHaveCount(0, { timeout: 15_000 });
      await expect(rowOf().getByRole("button", { name: "Löschen" })).toBeVisible();
    });
    await step("Danach ist die Anmeldung wieder möglich", async () => {
      await loginWithMagicLink(ppage, person);
      await expect.poll(async () => (await me(ppage)).status(), { timeout: 15_000 }).toBe(200);
    });
    await pctx.close();
    await admin.ctx.close();
  });

  test("Einmal-Code: Anmeldung ohne frische Authentifizierung, nur einmal gültig", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const person = `adm-code-${Date.now()}-${testInfo.project.name}@example.test`;
    const pctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const ppage = await pctx.newPage();
    await loginAsNewOwner(browser, baseURL, ppage, person);
    await acceptTermsIfAsked(ppage, "onboarding-profile-name");

    const admin = await adminLogin(browser, baseURL);
    const { code, link } = await step("Admin erzeugt einen Code für die Person", async () => {
      await admin.page.goto("/admin");
      await (await need(admin.page, "admin-tab-users")).click();
      await (await need(admin.page, "admin-users-search")).fill(person);
      const row = admin.page.locator('li[data-testid^="admin-user-"]', { hasText: person }).first();
      await row.getByRole("button", { name: "Anmelde-Code" }).click();
      const code = (await (await need(admin.page, "admin-code-value")).innerText()).trim();
      expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      const link = (await (await need(admin.page, "admin-code-link")).innerText()).trim();
      await (await need(admin.page, "admin-code-close")).click();
      return { code, link };
    });

    const nctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const npage = await nctx.newPage();
    await step("Neues Gerät: „Code eingeben“ auf der Login-Seite", async () => {
      await npage.goto("/login");
      await (await need(npage, "login-code-open")).click();
      await (await need(npage, "login-code-input")).fill(code.toLowerCase());
      await (await need(npage, "login-code-submit")).click();
      await expect.poll(async () => (await me(npage)).status(), { timeout: 15_000 }).toBe(200);
    });
    await step("Die Sitzung ist nicht frisch: Datenexport verlangt erneute Anmeldung", async () => {
      const body = (await (await me(npage)).json()) as { freshUntil: string | null };
      expect(body.freshUntil).toBeNull();
      const res = await npage.request.post("/api/v1/account/data-export", { data: {} });
      expect(res.status()).toBe(403);
      expect(((await res.json()) as { code: string }).code).toBe("auth.reauth_required");
    });
    await step("Der Code ist verbraucht; auch der Link funktioniert nicht mehr", async () => {
      const other = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
      const op = await other.newPage();
      await op.goto(new URL(link).pathname + new URL(link).search);
      await expect(op.getByTestId("login-code-input")).toHaveValue(code.replace("-", ""));
      await (await need(op, "login-code-submit")).click();
      await need(op, "login-code-error");
      expect((await me(op)).status()).toBe(401);
      await other.close();
    });
    await nctx.close();
    await pctx.close();
    await admin.ctx.close();
  });

  test("Nutzer sperren: Sitzung endet sofort, keine Anmeldung, entsperren", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const person = `adm-lock-${Date.now()}-${testInfo.project.name}@example.test`;
    const pctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const ppage = await pctx.newPage();
    await loginAsNewOwner(browser, baseURL, ppage, person);
    await acceptTermsIfAsked(ppage, "onboarding-profile-name");
    expect((await me(ppage)).status()).toBe(200);

    const admin = await adminLogin(browser, baseURL);
    await step("Admin sperrt den Nutzer", async () => {
      await admin.page.goto("/admin");
      await (await need(admin.page, "admin-tab-users")).click();
      await (await need(admin.page, "admin-users-search")).fill(person);
      const row = admin.page.locator('li[data-testid^="admin-user-"]', { hasText: person }).first();
      await row.getByRole("button", { name: "Sperren" }).click();
      await (await need(admin.page, "admin-user-disable-dialog-confirm")).click();
      await expect(admin.page.getByTestId("status-disabled").first()).toBeVisible();
    });
    await step("Sitzung beendet; Anmeldung per Link scheitert", async () => {
      await expect.poll(async () => (await me(ppage)).status(), { timeout: 15_000 }).toBe(401);
      await ppage.context().clearCookies();
      const before = await mailCount(person);
      await ppage.goto("/login");
      await (await need(ppage, "login-email")).fill(person);
      await (await need(ppage, "login-submit")).click();
      // Die Oberfläche antwortet neutral; an Gesperrte geht still kein Link raus
      await need(ppage, "login-sent");
      await new Promise((r) => setTimeout(r, 2500));
      expect(await mailCount(person)).toBe(before);
      expect((await me(ppage)).status()).toBe(401);
    });
    await step("Nach dem Entsperren geht die Anmeldung wieder", async () => {
      const row = admin.page.locator('li[data-testid^="admin-user-"]', { hasText: person }).first();
      await row.getByRole("button", { name: "Entsperren" }).click();
      await expect(row.getByTestId("status-disabled")).toHaveCount(0);
      await loginWithMagicLink(ppage, person);
      await expect.poll(async () => (await me(ppage)).status(), { timeout: 15_000 }).toBe(200);
    });
    await pctx.close();
    await admin.ctx.close();
  });

  test("Geschlossene Registrierung: unbekannte Adresse bekommt keine Mail und kein Konto", async ({
    page,
  }, testInfo) => {
    const unknown = `adm-unknown-${Date.now()}-${testInfo.project.name}@example.test`;
    await step("Login mit unbekannter Adresse zeigt die neutrale Meldung", async () => {
      await page.goto("/login");
      await (await need(page, "login-email")).fill(unknown);
      await (await need(page, "login-submit")).click();
      const sent = await need(page, "login-sent");
      await expect(sent).toContainText("nur mit Einladung");
      await expect(sent).toContainText("Falls");
    });
    await step("Es geht keine Mail raus", async () => {
      await new Promise((r) => setTimeout(r, 2500));
      expect(await mailCount(unknown)).toBe(0);
    });
    await step("API antwortet gleich wie bei einer bekannten Adresse", async () => {
      const known = await fetch(`${API}/api/auth/sign-in/magic-link`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://localhost:5180" },
        body: JSON.stringify({ email: "e2e-admin@example.test" }),
      });
      const unk = await fetch(`${API}/api/auth/sign-in/magic-link`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://localhost:5180" },
        body: JSON.stringify({ email: unknown }),
      });
      expect(unk.status).toBe(known.status);
      expect(await unk.text()).toBe(await known.text());
    });
  });
});
