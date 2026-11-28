/**
 * Schrift & Layout pro Dokument und Markdown-Hinweis im Editor.
 *
 * Die Mock-Tests laufen ohne API (Endpunkte per `page.route`, der PATCH hält das Layout im Speicher, damit
 * auch „nach Reload erhalten“ prüfbar ist). Der Flow-Test (Export mit Layout, echte API) läuft nur mit
 * `E2E_FLOW=1` (`E2E_FLOW=1 playwright test -c tests/e2e/playwright.config.ts layout`, braucht `infra:up`) und nutzt eine eigene Datenbank per E2E_DATABASE_URL.
 */
import { validateGoodnotes } from "@gng/goodnotes";
import { expect, type Page, test } from "@playwright/test";
import {
  API,
  acceptTermsIfAsked,
  circle,
  fetchMagicLink,
  inviteOwner,
  MAILPIT,
  need,
  penStroke,
  reachable,
  step,
} from "./helpers.ts";

const ID = {
  account: "11111111-1111-4111-8111-111111111111",
  profile: "22222222-2222-4222-8222-222222222222",
  doc: "33333333-3333-4333-8333-333333333333",
  page: "44444444-4444-4444-8444-444444444444",
};
const NOW = "2026-11-27T10:00:00.000Z";

const profile = {
  id: ID.profile,
  displayName: "Layout-Kind",
  gradeLevel: 5,
  handedness: null,
  defaultPaper: { kind: "blank" },
  renderParams: { neatness: 0.7, sizeScale: 1, slantDeg: 0, spacingScale: 1, fatigue: 0 },
  activeLibraryId: null,
  activeLibraryVersion: null,
  createdAt: NOW,
  updatedAt: NOW,
  coverage: {
    libraryId: null,
    ratio: 0,
    missing: [],
    sparse: [],
    bySet: {
      basis: { captured: 0, required: 100, ratio: 0 },
      mathe: { captured: 0, required: 120, ratio: 0 },
      griechisch: { captured: 0, required: 24, ratio: 0 },
    },
  },
};

interface Patch {
  layout?: unknown;
  paper?: unknown;
  source?: string;
}

/** Mockt die Editor-Endpunkte; `patches` sammelt alle PATCH-Bodys, `state.layout` ist das „gespeicherte“ Layout. */
async function mockApi(page: Page, source: string) {
  const state = { layout: {} as unknown, revision: 1, source, paper: { kind: "blank" } as unknown };
  const patches: Patch[] = [];
  const json = (body: unknown, status = 200) => ({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
  const docBody = () => ({
    id: ID.doc,
    profileId: ID.profile,
    title: "Layout-Test",
    source: state.source,
    fieldTexts: {},
    seed: 42,
    pen: { color: "#1E3A8A", width: "medium" },
    layout: state.layout,
    libraryId: null,
    engineVersion: null,
    libraryVersion: null,
    revision: state.revision,
    pages: [
      {
        id: ID.page,
        position: 0,
        format: { size: "A4", orientation: "portrait", widthMm: 210, heightMm: 297 },
        background: { kind: "paper", paper: state.paper },
      },
    ],
    createdAt: NOW,
    updatedAt: NOW,
  });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (p === "/api/v1/me")
      return route.fulfill(
        json({
          userId: "u1",
          email: "e2e@example.test",
          displayName: "E2E",
          locale: "de",
          theme: "light",
          accountId: ID.account,
          role: "owner",
          consents: [],
          isAdmin: false,
          freshUntil: null,
        }),
      );
    if (p === `/api/v1/profiles/${ID.profile}/glyph-library`)
      return route.fulfill(
        json({ type: "about:blank", title: "Nicht gefunden", status: 404 }, 404),
      );
    if (p === `/api/v1/profiles/${ID.profile}`) return route.fulfill(json(profile));
    if (p === "/api/v1/profiles") return route.fulfill(json({ items: [profile] }));
    if (p === `/api/v1/documents/${ID.doc}`) {
      if (req.method() === "PATCH") {
        const patch = req.postDataJSON() as Patch;
        patches.push(patch);
        // Vertrag: layout ersetzt als Ganzes, null/{} setzt zurück, fehlt = unverändert
        if (patch.layout !== undefined) state.layout = patch.layout ?? {};
        if (patch.paper !== undefined) state.paper = patch.paper;
        if (patch.source !== undefined) state.source = patch.source;
        state.revision += 1;
      }
      return route.fulfill(json(docBody()));
    }
    return route.fulfill(json({ type: "about:blank", title: "Nicht gemockt", status: 404 }, 404));
  });
  return { state, patches };
}

/** Wechselt auf die Vorschau, wenn Text und Vorschau Tabs sind (iPad hochkant). */
async function toPreview(page: Page) {
  await expect(page.getByTestId("editor-source")).toBeVisible();
  const tab = page.getByTestId("editor-tab-preview");
  if (await tab.isVisible()) await tab.click();
}

async function openPanel(page: Page) {
  await toPreview(page);
  await page.getByTestId("toolbar-layout").click();
  await expect(page.getByTestId("layout-panel")).toBeVisible();
}

/** Größe der gezeichneten Schrift (alle Striche der ersten Seite) in Pixeln. */
async function inkBox(page: Page): Promise<{ w: number; h: number }> {
  return page
    .getByTestId("preview-page")
    .first()
    .evaluate((svg) => {
      const g = svg.querySelector("g");
      const r = g?.getBoundingClientRect();
      return { w: r?.width ?? 0, h: r?.height ?? 0 };
    });
}

async function setNumber(page: Page, id: string, value: string) {
  const input = page.getByTestId(`layout-input-${id}`);
  await input.fill(value);
  await input.blur();
}

test.describe("Schrift & Layout", () => {
  test("Panel: Felder je Papier, Änderung wirkt in der Vorschau, Zurücksetzen, Reload", async ({
    page,
  }) => {
    const { patches, state } = await mockApi(page, "Hallo Welt, dies ist ein kurzer Test.");
    await page.goto(`/documents/${ID.doc}`);
    await expect(page.getByTestId("editor-source")).toBeVisible();
    const wide = !(await page.getByTestId("editor-tab-preview").isVisible());
    const pageWidth = async () =>
      (await page.getByTestId("preview-page").first().boundingBox())?.width ?? 0;
    const widthBefore = wide ? await pageWidth() : 0;
    await openPanel(page);

    if (wide)
      await test.step("Querformat: Panel liegt über dem Text, die Vorschau bleibt gleich groß", async () => {
        await expect(page.getByTestId("editor-source")).toBeHidden();
        await expect.poll(pageWidth).toBeCloseTo(widthBefore, 0);
      });

    await test.step("leeres Papier: x-Höhe und Zeilenabstand, keine Karo-Felder", async () => {
      await expect(page.getByTestId("layout-field-text.xHeightMm")).toBeVisible();
      await expect(page.getByTestId("layout-field-text.lineSpacing")).toBeVisible();
      await expect(page.getByTestId("layout-field-text.karoCells")).toHaveCount(0);
      // geerbter Wert als Platzhalter
      await expect(page.getByTestId("layout-hint-text-xHeightMm")).toContainText("Profil");
      for (const g of ["text", "spacing", "margins", "style"])
        await expect(page.getByTestId(`layout-group-${g}`)).toBeVisible();
    });

    const before = await inkBox(page);
    expect(before.w).toBeGreaterThan(20);

    await test.step("x-Höhe ändern: Vorschau-Geometrie ändert sich, Patch ersetzt das Layout", async () => {
      await setNumber(page, "text-xHeightMm", "6");
      await expect
        .poll(async () => (await inkBox(page)).h, { timeout: 10_000 })
        .toBeGreaterThan(before.h * 1.3);
      await expect(page.getByTestId("layout-customized")).toBeVisible();
      await expect.poll(() => patches.length, { timeout: 10_000 }).toBeGreaterThan(0);
      expect(patches.at(-1)?.layout).toMatchObject({ text: { xHeightMm: 6 } });
    });

    await test.step("Nach Reload ist der Wert erhalten", async () => {
      await expect(page.getByTestId("editor-save-status")).toContainText("Gespeichert");
      await page.reload();
      await expect(page.getByTestId("editor-source")).toBeVisible();
      await openPanel(page);
      await expect(page.getByTestId("layout-input-text-xHeightMm")).toHaveValue("6,0");
      await expect
        .poll(async () => (await inkBox(page)).h, { timeout: 10_000 })
        .toBeGreaterThan(before.h * 1.3);
    });

    await test.step("Feld zurücksetzen: Vorschau wie zuvor, leeres Layout wird als null gepatcht", async () => {
      await page.getByTestId("layout-reset-text-xHeightMm").click();
      await expect(page.getByTestId("layout-hint-text-xHeightMm")).toBeVisible();
      await expect
        .poll(async () => (await inkBox(page)).h, { timeout: 10_000 })
        .toBeCloseTo(before.h, 0);
      await expect(page.getByTestId("layout-customized")).toHaveCount(0);
      await expect.poll(() => patches.at(-1)?.layout, { timeout: 10_000 }).toBeNull();
      expect(state.layout).toEqual({});
    });

    await test.step("Mehrere Felder setzen, dann „Auf Profil-Standard zurücksetzen“", async () => {
      await setNumber(page, "margins-leftMm", "40");
      await setNumber(page, "spacing-wordScale", "2");
      await page.getByTestId("layout-connected-on").click();
      await expect
        .poll(() => patches.at(-1)?.layout, { timeout: 10_000 })
        .toMatchObject({
          margins: { leftMm: 40 },
          spacing: { wordScale: 2 },
          style: { connected: true },
        });
      await page.getByTestId("layout-reset-all").click();
      await expect(page.getByTestId("layout-reset-all")).toBeDisabled();
      await expect.poll(() => patches.at(-1)?.layout, { timeout: 10_000 }).toBeNull();
    });
  });

  test("Felder wechseln mit dem Papiertyp, Lineatur zeigt Hinweis", async ({ page }) => {
    await mockApi(page, "Test");
    await page.goto(`/documents/${ID.doc}`);
    await expect(page.getByTestId("editor-source")).toBeVisible();
    await openPanel(page);

    await page.getByTestId("toolbar-paper").selectOption("squared");
    await expect(page.getByTestId("layout-field-text.karoCells")).toBeVisible();
    await expect(page.getByTestId("layout-field-text.lineStep")).toBeVisible();
    await expect(page.getByTestId("layout-field-text.xHeightMm")).toHaveCount(0);

    await page.getByTestId("layout-karoCells-2").click();
    await expect(page.getByTestId("layout-karoCells-2")).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("toolbar-paper").selectOption("ruled");
    await expect(page.getByTestId("layout-field-text.lineStep")).toBeVisible();
    await expect(page.getByTestId("layout-field-text.karoCells")).toHaveCount(0);
    await expect(page.getByTestId("layout-text-hint")).toContainText("Lineatur");
  });

  test("Markdown-Hinweis erscheint unter dem Textfeld", async ({ page }) => {
    await mockApi(page, "");
    await page.goto(`/documents/${ID.doc}`);
    const source = page.getByTestId("editor-source");
    await expect(source).toBeVisible();
    await source.fill("Das ist **wichtig** und ein [Link](https://example.test).");
    const hint = page.getByTestId("markdown-hint");
    await expect(hint).toBeVisible({ timeout: 10_000 });
    await expect(hint).toContainText("Markdown-Formatierungen wurden umgewandelt");
    await expect(hint).toContainText("fett");
    await expect(hint).toContainText("Link");
    await expect(
      page.locator('[data-testid="editor-highlight"] mark[data-markdown]'),
    ).not.toHaveCount(0);
    await source.fill("Nur einfacher Text.");
    await expect(hint).toHaveCount(0);
  });
});

test.describe("Schrift & Layout: Export (echte API)", () => {
  test.skip(
    process.env.E2E_FLOW !== "1",
    "E2E_FLOW=1 nicht gesetzt (E2E_FLOW=1, Datei layout.spec.ts)",
  );

  test.beforeAll(async () => {
    expect(await reachable(`${API}/healthz`), `API nicht erreichbar (${API}/healthz)`).toBe(true);
    expect(await reachable(`${MAILPIT}/api/v1/info`), `Mailpit nicht erreichbar (${MAILPIT})`).toBe(
      true,
    );
  });

  test("Layout setzen, speichern, exportieren, validieren", async ({ page, browser }, testInfo) => {
    test.setTimeout(150_000);
    const email = `e2e-layout-${Date.now()}-${testInfo.project.name}@example.test`;
    await step("Konto per Einladung anlegen und anmelden", async () => {
      await inviteOwner(browser, testInfo.project.use.baseURL ?? "https://localhost:5180", email);
      await page.goto("/login");
      await (await need(page, "login-email")).fill(email);
      await (await need(page, "login-submit")).click();
      await need(page, "login-sent");
      await page.goto(await fetchMagicLink(email));
    });
    await step("Profil anlegen", async () => {
      await acceptTermsIfAsked(page, "onboarding-profile-name");
      await (await need(page, "onboarding-profile-name")).fill("Layout Kind");
      await (await need(page, "onboarding-continue")).click();
      await (await need(page, "consent-accept")).click();
    });
    const written: string[] = [];
    await step("Proben schreiben", async () => {
      for (let i = 0; i < 4; i++) {
        const prompt = await need(page, "recorder-prompt");
        written.push((await prompt.innerText()).replace(/^[^:]*:/, "").trim());
        await penStroke(await need(page, "recorder-cell"), circle());
        await (await need(page, "recorder-next")).click();
      }
      await (await need(page, "recorder-finish")).click();
    });
    await step("Bibliothek wird gebaut", async () => {
      await expect
        .poll(
          async () => {
            const res = await page.request.get("/api/v1/profiles", {
              headers: { "X-Requested-With": "gng" },
            });
            const body = (await res.json()) as { items?: { activeLibraryId: string | null }[] };
            return body.items?.some((p) => p.activeLibraryId) ?? false;
          },
          { timeout: 30_000 },
        )
        .toBe(true);
    });
    await step("Dokument anlegen, Layout setzen", async () => {
      await (await need(page, "nav-documents")).click();
      await (await need(page, "new-document")).click();
      await (await need(page, "editor-source")).fill(written.join(" "));
      await openPanel(page);
      await setNumber(page, "margins-leftMm", "30");
      await setNumber(page, "spacing-paragraphMm", "6");
      await setNumber(page, "text-lineSpacing", "1,5");
      await expect(page.getByTestId("editor-save-status")).toContainText("Gespeichert", {
        timeout: 15_000,
      });
    });
    await step("Nach Reload erhalten", async () => {
      await page.reload();
      await openPanel(page);
      await expect(page.getByTestId("layout-input-margins-leftMm")).toHaveValue("30");
    });
    const file = await step("Export als .goodnotes", async () => {
      await (await need(page, "export-open")).click();
      await (await need(page, "export-format-goodnotes")).click();
      await (await need(page, "export-start")).click();
      await need(page, "export-ready", 60_000);
      const link = await need(page, "export-download");
      const href = await link.getAttribute("href");
      expect(href, "export-download hat keinen href").toBeTruthy();
      let res = await page.request.get(href as string, { timeout: 15_000 }).catch(() => null);
      res ??= await page.request.get(href as string, { timeout: 30_000 });
      expect(res.ok(), `Download-URL antwortet ${res.status()}`).toBe(true);
      return new Uint8Array(await res.body());
    });
    await step("Datei validiert", async () => {
      const result = validateGoodnotes(file);
      expect(result.issues, result.issues.join("; ")).toEqual([]);
      expect(result.ok).toBe(true);
      expect(result.strokes).toBeGreaterThan(0);
    });
  });
});
