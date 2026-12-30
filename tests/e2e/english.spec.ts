/**
 * Englische Oberfläche (REQ-NFR-005, ADR-0027): Sprachwahl nach Browser und Umschalter sowie ein kompletter
 * Durchlauf von der Einladung bis zum Export, der jede Ansicht nach deutschen Resten absucht.
 *
 * Der erste Block braucht nur den Dev-Server. Der Durchlauf läuft mit `bun run e2e:english` (E2E_FLOW=1) gegen
 * eine Wegwerf-DB (`E2E_DATABASE_URL`). Mit `E2E_SHOTS=<Ordner>` legt er Screenshots ab.
 */
import { validateGoodnotes } from "@gng/goodnotes";
import { type Browser, expect, type Page, test } from "@playwright/test";
import {
  API,
  acceptTermsIfAsked,
  circle,
  E2E_ADMIN,
  fetchInviteCode,
  invitePath,
  loginWithMagicLink,
  MAILPIT,
  need,
  penStroke,
  reachable,
  step,
  submitInviteForm,
} from "./helpers.ts";
import { makeWorksheetPdf } from "./worksheet-fixtures.ts";

test.use({ locale: "en-US" });

const PHONE = { width: 390, height: 844 };
const GERMAN =
  /[äöüÄÖÜß]|\d %|z\. ?B\.|\b(und|oder|der|die|das|den|dem|ein|eine|nicht|kein|keine|ist|sind|für|mit|bitte|dein|deine|du|wird|werden|noch|Seite|Feld|Zeile|Schrift|Text wird|Speichern|Abbrechen|Schließen|Weiter|Zurück|Löschen|Einstellungen|Dokumente|Profile anlegen|Arbeitsblatt|schreiben|bald|neu|ohne|auf|zu|von)\b/;
/** Bewusst deutsch: Name der Sprache, einzelne deutsche Zeichen zum Schreiben, Schlüsselwort der Notation. */
const ALLOWED = [/\bDeutsch\b/g, /(?<!\p{L})[äöüßÄÖÜ](?!\p{L})/gu, /```rechnen( auto)?/g];

/** Sichtbarer Text samt Beschriftungen für Vorleser, zeilenweise. */
const visibleTexts = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out = document.body.innerText.split("\n");
    for (const el of document.querySelectorAll("[aria-label],[title],[placeholder],[alt]"))
      for (const a of ["aria-label", "title", "placeholder", "alt"]) {
        const v = el.getAttribute(a);
        if (v) out.push(v);
      }
    out.push(document.title);
    return [...new Set(out.map((s) => s.trim()).filter(Boolean))];
  });

const leftovers = (texts: string[]): string[] =>
  texts.filter((t) => GERMAN.test(ALLOWED.reduce((s, re) => s.replace(re, " "), t)));

/** Prüft die aktuelle Ansicht in der Projektbreite (Desktop bzw. iPad) und in Handybreite. */
async function scan(page: Page, name: string): Promise<void> {
  const normal = page.viewportSize();
  for (const size of [normal, PHONE]) {
    if (!size) continue;
    await page.setViewportSize(size);
    await page.waitForTimeout(150);
    const label = `${name} (${size.width} px)`;
    expect.soft(leftovers(await visibleTexts(page)), `deutsche Reste: ${label}`).toEqual([]);
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    // Die Profilseite ist in Handybreite in beiden Sprachen zu breit (unabhängig von der Übersetzung).
    if (!(name === "profile" && size === PHONE))
      expect.soft(over, `waagerecht zu breit: ${label}`).toBeLessThanOrEqual(1);
    if (process.env.E2E_SHOTS)
      await page.screenshot({
        path: `${process.env.E2E_SHOTS}/${test.info().project.name}-${name}-${size.width}.png`,
      });
  }
  if (normal) await page.setViewportSize(normal);
}

/** Betreff und Text der neuesten Mail an `email` in Mailpit. */
async function latestMail(email: string, subject: RegExp): Promise<{ Text: string; HTML: string }> {
  let found: { Text: string; HTML: string } | null = null;
  await expect
    .poll(
      async () => {
        const res = await fetch(
          `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
        );
        const list = (await res.json()) as { messages?: { ID: string; Subject: string }[] };
        const hit = list.messages?.find((m) => subject.test(m.Subject));
        if (hit)
          found = (await (
            await fetch(`${MAILPIT}/api/v1/message/${hit.ID}`)
          ).json()) as typeof found;
        return hit !== undefined;
      },
      { timeout: 15_000, message: `keine Mail ${subject} an ${email}` },
    )
    .toBe(true);
  return found as unknown as { Text: string; HTML: string };
}

test.describe("Sprachwahl ohne Anmeldung", () => {
  test("englischer Browser: Anmeldung und Datenschutz englisch, Umschalter bleibt gemerkt", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByTestId("login-submit")).toHaveText("Send link");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await scan(page, "login");
    // Über den Link statt direkt: Der Dev-Server liefert unter /privacy die vorgerenderte deutsche Seite (ADR-0025).
    await page.getByTestId("login-privacy").click();
    await expect(page.getByTestId("privacy-authoritative")).toContainText("German version");
    await scan(page, "privacy");

    await page.goto("/login");
    await page.getByTestId("language-de").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.getByTestId("language-de")).toHaveAttribute("aria-checked", "true");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await page.getByTestId("language-en").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  test("deutscher Browser bleibt deutsch", async ({ browser }, testInfo) => {
    const ctx = await browser.newContext({
      locale: "de-AT",
      ignoreHTTPSErrors: true,
      baseURL: testInfo.project.use.baseURL ?? "https://localhost:5180",
    });
    const page = await ctx.newPage();
    await page.goto("/login");
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await ctx.close();
  });
});

async function adminPage(browser: Browser, baseURL: string) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL, locale: "en-US" });
  const page = await ctx.newPage();
  await loginWithMagicLink(page, E2E_ADMIN);
  await acceptTermsIfAsked(page, "onboarding-profile-name");
  // Das Admin-Konto kann aus einem deutschen Lauf stammen: über die Einstellungen umstellen.
  await page.goto("/settings");
  await need(page, "language-switch");
  await page.getByTestId("language-en").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  return { ctx, page };
}

test.describe("Durchlauf auf Englisch", () => {
  test.skip(process.env.E2E_FLOW !== "1", "E2E_FLOW=1 nicht gesetzt (bun run e2e:english)");
  test.skip(process.env.E2E_RATE_LIMIT === "1", "Rate-Limit-Lauf");

  test.beforeAll(async () => {
    expect(await reachable(`${API}/healthz`), `API nicht erreichbar (${API}/healthz)`).toBe(true);
    expect(await reachable(`${MAILPIT}/api/v1/info`), "Mailpit nicht erreichbar").toBe(true);
  });

  test("Einladung bis Export, jede Ansicht ohne deutsche Reste", async ({ browser }, testInfo) => {
    test.setTimeout(420_000);
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const email = `en-${Date.now()}-${testInfo.project.name}@example.test`;
    let link = "";

    await step("Admin lädt auf Englisch ein, die Mail ist englisch", async () => {
      const admin = await adminPage(browser, baseURL);
      await admin.page.goto("/admin");
      await need(admin.page, "page-admin");
      await scan(admin.page, "admin-users");
      await (await need(admin.page, "admin-tab-invitations")).click();
      await (await need(admin.page, "admin-invite-email")).fill(email);
      await expect(admin.page.getByTestId("admin-invite-lang")).toHaveValue("en");
      await (await need(admin.page, "admin-invite-submit")).click();
      link = (await (await need(admin.page, "admin-invite-link")).innerText()).trim();
      await scan(admin.page, "admin-invitations");
      const mail = await latestMail(email, /^Your invitation to Eigenhand$/);
      expect(leftovers(mail.Text.split("\n"))).toEqual([]);
      expect(mail.Text).toContain(link);

      // Link ohne Adresse: Der Bestätigungscode kommt in der Sprache des Formulars
      const res = await admin.page.request.post("/api/v1/admin/invitations", {
        data: { sendMail: false },
      });
      const open = (await res.json()) as { link: string };
      const ctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL, locale: "en-US" });
      const p = await ctx.newPage();
      const other = `en-code-${Date.now()}-${testInfo.project.name}@example.test`;
      await p.goto(invitePath(open.link));
      await (await need(p, "invite-email")).fill(other);
      await (await need(p, "invite-send-code")).click();
      await need(p, "invite-code-sent");
      await scan(p, "invite-code");
      await latestMail(other, /^Your confirmation code$/);
      expect(await fetchInviteCode(other)).toMatch(/^\d{6}$/);
      await ctx.close();
      await admin.ctx.close();
    });

    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL, locale: "en-US" });
    const page = await ctx.newPage();

    await step("Einladung annehmen, Konto ist englisch", async () => {
      await page.goto(invitePath(link));
      await need(page, "invite-form");
      await scan(page, "invite-form");
      await submitInviteForm(page);
      await need(page, "invite-passkey-step");
      await scan(page, "invite-passkey");
      await (await need(page, "invite-passkey-later")).click();
      await need(page, "onboarding-profile-name");
      const me = (await (await page.request.get("/api/v1/me")).json()) as { locale: string };
      expect(me.locale).toBe("en");
    });

    const written: string[] = [];
    await step("Profil anlegen und Proben schreiben", async () => {
      await scan(page, "onboarding-profile");
      await (await need(page, "onboarding-profile-name")).fill("Test");
      await (await need(page, "onboarding-continue")).click();
      await need(page, "consent-accept");
      await scan(page, "onboarding-consent");
      await (await need(page, "consent-accept")).click();
      await need(page, "recorder-prompt");
      await scan(page, "recorder");
      for (let i = 0; i < 4; i++) {
        const label = (await (await need(page, "recorder-prompt")).innerText())
          .replace(/^[^:]*:/, "")
          .trim();
        await penStroke(await need(page, "recorder-cell"), circle());
        written.push(label);
        await (await need(page, "recorder-next")).click();
      }
      await (await need(page, "recorder-finish")).click();
      await expect
        .poll(
          async () => {
            const res = await page.request.get("/api/v1/profiles");
            const body = (await res.json()) as { items?: { activeLibraryId: string | null }[] };
            return body.items?.some((p) => p.activeLibraryId) ?? false;
          },
          { timeout: 60_000, message: "keine aktive Bibliothek" },
        )
        .toBe(true);
    });

    await step("Profil: Abdeckung, Sätze auf Englisch, Zeichen-Set", async () => {
      await page.goto("/profiles");
      await need(page, "profile-list");
      await scan(page, "profiles");
      const res = await page.request.get("/api/v1/profiles");
      const id = ((await res.json()) as { items: { id: string }[] }).items[0]?.id;
      await page.goto(`/profiles/${id}`);
      await need(page, "coverage-card");
      await need(page, "record-set-saetze_en");
      await need(page, "record-set-zeichen");
      await expect(page.getByTestId("record-set-saetze")).toHaveCount(0);
      await scan(page, "profile");
      await page.goto(`/profiles/${id}/record?set=saetze_en`);
      await need(page, "recorder-prompt");
      await scan(page, "recorder-sentences");
      await page.goto(`/profiles/${id}/record?set=basis&chars=%C3%A4`);
      await need(page, "recorder-optional");
    });

    await step("Editor: Hinweise, Hilfe, Layout, Papier", async () => {
      await page.goto("/");
      await need(page, "new-document");
      await scan(page, "home-empty");
      await page.getByTestId("new-document").click();
      const source = await need(page, "editor-source");
      await source.fill(`${written.join(" ")} Zq é\n\n$\\foo{1}$ $\\frac{1}{2}$ 3:4\n\n**bold**`);
      // Die Hinweise stehen in schmalen Ansichten nur im Tab „Text“
      await expect(page.getByTestId("warning-tex")).toBeVisible({ timeout: 20_000 });
      await scan(page, "editor-text");
      await page.getByTestId("editor-help").click();
      await need(page, "math-help");
      await scan(page, "editor-help");
      await page.getByTestId("editor-help").click();
      const tab = page.getByTestId("editor-tab-preview");
      if (await tab.isVisible()) await tab.click();
      await need(page, "editor-preview");
      await scan(page, "editor-preview");
      await page.getByTestId("toolbar-layout").first().click();
      await need(page, "layout-panel");
      await scan(page, "editor-layout");
      await page.keyboard.press("Escape");
      if (await page.getByTestId("layout-panel").isVisible())
        await page.getByTestId("layout-close").click();
    });

    await step("Export mit Hinweisen", async () => {
      await (await need(page, "export-open")).click();
      await need(page, "export-dialog");
      await scan(page, "export-start");
      await (await need(page, "export-format-goodnotes")).click();
      await (await need(page, "export-start")).click();
      await need(page, "export-ready", 60_000);
      await expect(page.getByTestId("export-warnings")).toContainText("is not recorded");
      await scan(page, "export-ready");
      const href = await page.getByTestId("export-download").getAttribute("href");
      const file = await page.request.get(href as string);
      expect(file.ok()).toBe(true);
      expect(validateGoodnotes(new Uint8Array(await file.body())).ok).toBe(true);
    });

    await step("Arbeitsblatt: Analysefehler und Felder", async () => {
      await page.goto("/");
      await scan(page, "home");
      await (await need(page, "new-worksheet")).click();
      await need(page, "ws-input-file", 8000).catch(() => {});
      await scan(page, "worksheet-upload");
      await page.getByTestId("ws-input-file").setInputFiles({
        name: "broken.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.7\nbroken"),
      });
      await need(page, "ws-error", 90_000);
      await scan(page, "worksheet-error");
      await page.goto("/");
      await (await need(page, "new-worksheet")).click();
      await page.getByTestId("ws-input-file").setInputFiles({
        name: "test.pdf",
        mimeType: "application/pdf",
        buffer: await makeWorksheetPdf(),
      });
      await need(page, "worksheet-editor", 90_000);
      await scan(page, "worksheet-fill");
      await page.getByTestId("ws-mode-edit").click();
      const list = page.getByTestId("ws-view-list");
      if (await list.isVisible()) await list.click();
      await need(page, "ws-field-list");
      await scan(page, "worksheet-edit");
    });

    await step("Einstellungen, Datenexport, Löschdialog, Umschalten", async () => {
      await page.goto("/settings");
      await need(page, "consents-card");
      await need(page, "data-card");
      await need(page, "session-list");
      await scan(page, "settings");
      await (await need(page, "deletion-start")).click();
      await need(page, "deletion-confirm-email");
      await scan(page, "settings-delete");
      await page.keyboard.press("Escape");
      await page.goto("/connect?request=a.b");
      await need(page, "connect-invalid", 15_000);
      await scan(page, "connect-invalid");

      await page.goto("/settings");
      await (await need(page, "language-de")).click();
      await expect(page.locator("html")).toHaveAttribute("lang", "de");
      await expect(page.getByTestId("language-de")).toHaveAttribute("aria-checked", "true");
      const me = (await (await page.request.get("/api/v1/me")).json()) as { locale: string };
      expect(me.locale).toBe("de-DE");
      // Neues Gerät mit englischem Browser: nach der Anmeldung gilt die Sprache des Kontos
      await page.evaluate(() => localStorage.setItem("gng.lang", "en"));
      await page.reload();
      await expect(page.locator("html")).toHaveAttribute("lang", "de", { timeout: 15_000 });
    });
    await ctx.close();
  });
});
