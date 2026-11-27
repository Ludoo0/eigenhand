/**
 * Phase 2 (Mathe) im Frontend, ohne laufende API: Die Endpunkte werden per `page.route` gemockt,
 * die Handschrift kommt aus der Demo-Bibliothek (kein Profil ohne Proben nötig). Geprüft werden
 * Mathe-Hilfe und Hervorhebung im Editor, Live-Vorschau mit Strichen, die Stil-Vorschau im Profil
 * sowie die Mathe-Vorlage im Recorder (Übungsmodus).
 */
import { expect, type Page, test } from "@playwright/test";

const ID = {
  account: "11111111-1111-4111-8111-111111111111",
  profile: "22222222-2222-4222-8222-222222222222",
  doc: "33333333-3333-4333-8333-333333333333",
  page: "44444444-4444-4444-8444-444444444444",
};
const NOW = "2026-11-27T10:00:00.000Z";

const profile = {
  id: ID.profile,
  displayName: "Mathe-Kind",
  gradeLevel: 5,
  handedness: null,
  defaultPaper: { kind: "squared", cellMm: 5, marginMm: 0 },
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
      mathe: { captured: 30, required: 120, ratio: 0.25 },
      griechisch: { captured: 0, required: 24, ratio: 0 },
    },
  },
};

const doc = {
  id: ID.doc,
  profileId: ID.profile,
  title: "Mathe-Test",
  source: "",
  fieldTexts: {},
  seed: 42,
  pen: { color: "#1E3A8A", width: "medium" },
  libraryId: null,
  engineVersion: null,
  libraryVersion: null,
  revision: 1,
  pages: [
    {
      id: ID.page,
      position: 0,
      format: { size: "A4", orientation: "portrait", widthMm: 210, heightMm: 297 },
      background: { kind: "paper", paper: { kind: "squared", cellMm: 5, marginMm: 0 } },
    },
  ],
  createdAt: NOW,
  updatedAt: NOW,
};

const templates = {
  items: [
    {
      key: "basis",
      version: 1,
      title: "Basis",
      description: "Buchstaben und Ziffern",
      cellCount: 100,
    },
    {
      key: "mathe",
      version: 1,
      title: "Mathe",
      description: "Rechenzeichen und Symbole",
      cellCount: 120,
    },
    {
      key: "griechisch",
      version: 1,
      title: "Griechisch & Extra",
      description: "Griechische Buchstaben",
      cellCount: 24,
    },
  ],
};

/** Mockt alle API-Aufrufe, die Editor, Profil und Recorder (Übungsmodus) brauchen. */
async function mockApi(page: Page) {
  const json = (body: unknown, status = 200) => ({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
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
    if (p === "/api/v1/sample-templates") return route.fulfill(json(templates));
    if (p === `/api/v1/profiles/${ID.profile}/glyph-library`)
      return route.fulfill(
        json({ type: "about:blank", title: "Nicht gefunden", status: 404 }, 404),
      );
    if (p === `/api/v1/profiles/${ID.profile}`) return route.fulfill(json(profile));
    if (p === "/api/v1/profiles") return route.fulfill(json({ items: [profile] }));
    if (p === `/api/v1/documents/${ID.doc}`) {
      if (req.method() === "PATCH") {
        const patch = req.postDataJSON() as { source?: string };
        return route.fulfill(
          json({ ...doc, source: patch.source ?? doc.source, revision: doc.revision + 1 }),
        );
      }
      return route.fulfill(json(doc));
    }
    return route.fulfill(json({ type: "about:blank", title: "Nicht gemockt", status: 404 }, 404));
  });
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test("Editor: Mathe-Hilfe, Hervorhebung und Live-Vorschau mit Strichen", async ({ page }) => {
  await page.goto(`/documents/${ID.doc}`);
  const source = page.getByTestId("editor-source");
  await expect(source).toBeVisible();

  await test.step("Hilfe zeigt die Mathe-Schreibweise", async () => {
    await page.getByTestId("editor-help").click();
    await expect(page.getByTestId("math-help")).toContainText("```rechnen");
    await expect(page.getByTestId("math-help")).toContainText("sqrt(9)");
    await page.keyboard.press("Escape");
    await page.getByTestId("editor-help").click();
  });

  await test.step("Mathe tippen: Stellen werden erkannt, Doppelpunkt ist sichtbar", async () => {
    await source.fill("Rechne 3/4 + 2^3 aus.\n12 : 4 = 3");
    await expect(page.getByTestId("math-regions")).toContainText("2 Mathe-Stellen erkannt");
    await expect(page.getByTestId("math-colon-hint")).toBeVisible();
    await expect(
      page.locator('[data-testid="editor-highlight"] mark[data-math="colon"]'),
    ).toHaveCount(1);
  });

  await test.step("Einfüge-Knopf setzt das Snippet an den Cursor", async () => {
    await source.fill("Wurzel: ");
    await source.focus();
    await page.keyboard.press("End");
    await page.getByTestId("snippet-sqrt").click();
    await expect(source).toHaveValue("Wurzel: sqrt()");
  });

  await test.step("Live-Vorschau enthält handgeschriebene Striche", async () => {
    await source.fill("Aufgabe 1: 3/4 + 1/4 = 1\n$x^2 + y^2 = z^2$");
    const tab = page.getByTestId("editor-tab-preview");
    if (await tab.isVisible()) await tab.click();
    const pageSvg = page.getByTestId("preview-page").first();
    await expect(pageSvg).toBeVisible();
    await expect
      .poll(async () => pageSvg.locator("path").count(), { timeout: 10_000 })
      .toBeGreaterThan(5);
    // Mathe läuft über die Engine (MathJax nachgeladen), nicht als Text-Rückfall
    await expect(page.getByTestId("warning-tex")).toHaveCount(0);
  });

  await test.step("Schriftliches Rechnen erzeugt Striche", async () => {
    const textTab = page.getByTestId("editor-tab-text");
    if (await textTab.isVisible()) await textTab.click();
    await source.fill("```rechnen\n  345\n+ 128\n-----\n  473\n```");
    const previewTab = page.getByTestId("editor-tab-preview");
    if (await previewTab.isVisible()) await previewTab.click();
    const pageSvg = page.getByTestId("preview-page").first();
    await expect
      .poll(async () => pageSvg.locator("path").count(), { timeout: 10_000 })
      .toBeGreaterThan(8);
    await expect(page.getByTestId("warning-tex")).toHaveCount(0);
  });
});

test("Profil: Stil-Vorschau und Proben-Sets Mathe/Griechisch", async ({ page }) => {
  await page.goto(`/profiles/${ID.profile}`);
  await expect(page.getByTestId("style-preview")).toBeVisible();
  await expect
    .poll(async () => page.getByTestId("style-preview").locator("svg path").count(), {
      timeout: 10_000,
    })
    .toBeGreaterThan(5);

  const mathe = page.getByTestId("record-set-mathe");
  await expect(mathe).toBeVisible();
  await expect(page.getByTestId("record-set-griechisch")).toBeVisible();
  await expect(page.getByTestId("record-set-link-mathe")).toHaveAttribute("href", /set=mathe/);
});

test("Recorder: Mathe-Set im Übungsmodus", async ({ page }) => {
  await page.goto(`/profiles/${ID.profile}/record?set=mathe&demo=1`);
  await expect(page.getByTestId("recorder")).toBeVisible();
  await expect(page.getByTestId("recorder-demo")).toBeVisible();
  await expect(page.getByTestId("recorder")).toContainText("Mathe");
  await expect(page.getByTestId("recorder-prompt")).toContainText("Schreibe bitte:");
  await expect(page.getByTestId("recorder-progress")).toBeVisible();
});

test("Recorder: Kontrollsätze zeigen Nummern statt Satztext in der Zeichenleiste", async ({
  page,
}) => {
  await page.goto(`/profiles/${ID.profile}/record?set=saetze&demo=1`);
  await expect(page.getByTestId("recorder")).toBeVisible();
  const bar = page.getByTestId("recorder-charbar");
  await expect(bar.getByTestId("recorder-char-1")).toBeVisible();
  await expect(bar.getByTestId("recorder-char-8")).toBeVisible();
  await expect(bar).not.toContainText("Taxi");
});
