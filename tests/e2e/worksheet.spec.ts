/**
 * Arbeitsblatt-Modus (Phase 3), gemockte Variante: läuft in `bun run e2e` ohne API (Endpunkte per `page.route`).
 * Der echte Ablauf steht in `worksheet-flow.spec.ts` (E2E_FLOW=1).
 * Bedienkonzept (Ausfüllen / Felder anpassen): docs/specs/01-ux-ui.md §5.5.
 * data-testids: docs/specs/01-ux-ui.md „Umsetzungsstand Phase 3“.
 */
import { expect, type Page, test } from "@playwright/test";
import { need } from "./helpers.ts";
import { makePhotoPng, makeWorksheetPdf } from "./worksheet-fixtures.ts";

const ID = {
  account: "11111111-1111-4111-8111-111111111111",
  profile: "22222222-2222-4222-8222-222222222222",
  doc: "33333333-3333-4333-8333-333333333333",
  page: "44444444-4444-4444-8444-444444444444",
  ws: "55555555-5555-4555-8555-555555555555",
  job: "66666666-6666-4666-8666-666666666666",
  f1: "77777777-7777-4777-8777-777777777771",
  f2: "77777777-7777-4777-8777-777777777772",
  f3: "77777777-7777-4777-8777-777777777773",
};
const NOW = "2026-11-28T10:00:00.000Z";
// 1×1-PNG als Seitenvorschau
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const profile = {
  id: ID.profile,
  displayName: "Mock-Kind",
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

type FieldRow = {
  id: string;
  worksheetId: string;
  pageIndex: number;
  kind: string;
  rect: { x: number; y: number; w: number; h: number };
  linePitchMm: number | null;
  source: string;
  status: string;
  confidence: number | null;
  orderIndex: number;
};

const mkField = (
  id: string,
  kind: string,
  rect: FieldRow["rect"],
  confidence: number,
  orderIndex: number,
): FieldRow => ({
  id,
  worksheetId: ID.ws,
  pageIndex: 0,
  kind,
  rect,
  linePitchMm: null,
  source: "detected",
  status: "suggested",
  confidence,
  orderIndex,
});

interface MockOptions {
  photo?: boolean;
  /** Keine erkannten Felder (Analyse fertig) */
  noFields?: boolean;
  /** Upload antwortet mit diesem Problem statt 202 */
  uploadError?: { status: number; code: string; title: string };
}

async function mockApi(page: Page, opts: MockOptions = {}) {
  const fields: FieldRow[] = opts.noFields
    ? []
    : [
        mkField(ID.f1, "line", { x: 25, y: 30, w: 165, h: 9 }, 0.9, 0),
        mkField(ID.f2, "box", { x: 25, y: 105, w: 10, h: 10 }, 0.3, 1),
        mkField(ID.f3, "free", { x: 25, y: 160, w: 120, h: 40 }, 0.7, 2),
      ];
  const calls = {
    fieldPatches: [] as { id: string; body: Record<string, unknown> }[],
    rectify: [] as unknown[],
    documents: [] as unknown[],
    uploads: 0,
    analyze: 0,
    docPatches: [] as Record<string, unknown>[],
  };
  const json = (body: unknown, status = 200) => ({
    status,
    contentType: status >= 400 ? "application/problem+json" : "application/json",
    body: JSON.stringify(body),
  });
  const job = (kind: string, status: string) => ({
    id: ID.job,
    kind,
    status,
    progress: status === "succeeded" ? 1 : null,
    resultRef: null,
    error: null,
  });
  const worksheet = () => ({
    id: ID.ws,
    originalName: opts.photo ? "foto.png" : "blatt.pdf",
    mime: opts.photo ? "image/png" : "application/pdf",
    sizeBytes: 12345,
    pageCount: 1,
    pages: [
      {
        widthMm: 210,
        heightMm: 297,
        hasVectorLines: !opts.photo,
        ...(opts.photo
          ? {
              isPhoto: true,
              suggestedCorners: {
                corners: [
                  { x: 0.07, y: 0.05 },
                  { x: 0.93, y: 0.05 },
                  { x: 0.93, y: 0.95 },
                  { x: 0.07, y: 0.95 },
                ],
                confidence: 0.8,
              },
            }
          : {}),
      },
    ],
    analysisStatus: "done",
    usedByDocuments: 0,
    createdAt: NOW,
  });
  const doc = () => ({
    id: ID.doc,
    profileId: ID.profile,
    title: "blatt",
    source: "",
    fieldTexts: {},
    fieldOptions: {},
    seed: 42,
    pen: { color: "#1E3A8A", width: "medium" },
    layout: {},
    libraryId: null,
    engineVersion: null,
    libraryVersion: null,
    revision: 1,
    pages: [
      {
        id: ID.page,
        position: 0,
        format: { size: "A4", orientation: "portrait", widthMm: 210, heightMm: 297 },
        background: { kind: "worksheet", worksheetId: ID.ws, pageIndex: 0 },
      },
    ],
    createdAt: NOW,
    updatedAt: NOW,
  });
  const notFound = { type: "about:blank", title: "Nicht gemockt", status: 404, code: "not_found" };
  const fieldUrl = new RegExp(`^/api/v1/worksheets/${ID.ws}/fields/([0-9a-f-]+)$`);

  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const m = req.method();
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
    if (p === "/api/v1/profiles") return route.fulfill(json({ items: [profile] }));
    if (p === `/api/v1/profiles/${ID.profile}`) return route.fulfill(json(profile));
    if (p === "/api/v1/documents" && m === "GET")
      return route.fulfill(json({ items: [], nextCursor: null }));
    if (p === "/api/v1/documents" && m === "POST") {
      calls.documents.push(req.postDataJSON());
      return route.fulfill(json(doc(), 201));
    }
    if (p === `/api/v1/documents/${ID.doc}` && m === "PATCH") {
      const body = req.postDataJSON() as Record<string, unknown>;
      calls.docPatches.push(body);
      return route.fulfill(json({ ...doc(), ...body, revision: 2 }));
    }
    if (p === `/api/v1/documents/${ID.doc}`) return route.fulfill(json(doc()));
    if (p === "/api/v1/worksheets" && m === "POST") {
      calls.uploads++;
      if (opts.uploadError)
        return route.fulfill(
          json(
            { type: "https://gng.invalid/problems/x", ...opts.uploadError },
            opts.uploadError.status,
          ),
        );
      return route.fulfill(
        json({ worksheet: { ...worksheet(), analysisStatus: "pending" }, jobId: ID.job }, 202),
      );
    }
    if (p === "/api/v1/worksheets" && m === "GET")
      return route.fulfill(json({ items: [], nextCursor: null }));
    if (p === `/api/v1/jobs/${ID.job}`)
      return route.fulfill(json(job("worksheet.analyze", "succeeded")));
    if (p === `/api/v1/worksheets/${ID.ws}`) return route.fulfill(json(worksheet()));
    if (p === `/api/v1/worksheets/${ID.ws}/analyze` && m === "POST") {
      calls.analyze++;
      return route.fulfill(json({ job: job("worksheet.analyze", "queued") }, 202));
    }
    if (p === `/api/v1/worksheets/${ID.ws}/rectify` && m === "POST") {
      calls.rectify.push(req.postDataJSON());
      return route.fulfill(json({ job: job("worksheet.rectify", "queued") }, 202));
    }
    if (p === `/api/v1/worksheets/${ID.ws}/fields` && m === "GET")
      return route.fulfill(json({ items: fields }));
    const fm = p.match(fieldUrl);
    if (fm && m === "PATCH") {
      const f = fields.find((x) => x.id === fm[1]);
      if (!f) return route.fulfill(json(notFound, 404));
      const body = req.postDataJSON() as Record<string, unknown>;
      calls.fieldPatches.push({ id: f.id, body });
      Object.assign(f, body);
      return route.fulfill(json(f));
    }
    if (p.startsWith(`/api/v1/worksheets/${ID.ws}/pages/`))
      return route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
    return route.fulfill(json(notFound, 404));
  });
  return { calls, fields };
}

const pdfFile = async () => ({
  name: "blatt.pdf",
  mimeType: "application/pdf",
  buffer: await makeWorksheetPdf(),
});

/** Import: genau eine Datei startet sofort (kein extra „Hochladen“). */
async function startUpload(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.goto("/");
  await (await need(page, "new-worksheet")).click();
  await need(page, "new-worksheet-flow");
  await page.getByTestId("ws-input-file").setInputFiles(file);
}

async function openEditor(page: Page) {
  await page.goto(`/documents/${ID.doc}/worksheet`);
  await need(page, "worksheet-editor", 20_000);
}

const sheetText = (page: Page) => page.getByTestId("ws-text-sheet").locator("textarea").first();
const tapField = (page: Page, id: string) =>
  page.getByTestId(`ws-field-${id}`).dispatchEvent("click");

test.describe("Arbeitsblatt (gemockt)", () => {
  test("PDF: eine Datei startet sofort, Ausfüllen ist Standard, kein Bestätigen mehr", async ({
    page,
  }) => {
    const { calls } = await mockApi(page);
    await startUpload(page, await pdfFile());
    await need(page, "worksheet-editor", 20_000);
    expect(calls.uploads).toBe(1);
    expect(calls.documents[0]).toMatchObject({
      background: { kind: "worksheet", worksheetId: ID.ws },
    });
    await expect(page.getByTestId("ws-mode-fill")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("ws-progress-count")).toHaveText("0 von 3 Feldern ausgefüllt");
    // Konfidenz unter 0,5 bleibt als gestrichelter Rahmen erkennbar (REQ-PAP-021)
    await expect(page.getByTestId(`ws-field-${ID.f2}`)).toHaveAttribute(
      "data-low-confidence",
      /true|1/,
    );
    await expect(page.getByTestId(`ws-field-${ID.f1}`)).not.toHaveAttribute(
      "data-low-confidence",
      /true|1/,
    );
    // Kein Fachjargon: nirgends „Bestätigen“, „Vorschlag“ oder „unsicher“
    const body = page.locator("body");
    for (const word of ["Bestätigen", "bestätigen", "Vorschlag", "Vorschläge", "unsicher"])
      await expect(body).not.toContainText(word);
    await expect(page.getByTestId("ws-confirm-all")).toHaveCount(0);
    await expect(page.getByTestId("ws-confirm")).toHaveCount(0);
  });

  test("Mehrere Dateien: Liste mit „Weiter“, Upload erst danach", async ({ page }) => {
    const { calls } = await mockApi(page, { photo: true });
    await page.goto("/");
    await (await need(page, "new-worksheet")).click();
    await page.getByTestId("ws-input-file").setInputFiles([
      { name: "a.png", mimeType: "image/png", buffer: makePhotoPng() },
      { name: "b.png", mimeType: "image/png", buffer: makePhotoPng() },
    ]);
    await need(page, "ws-selected");
    await expect(page.getByTestId("ws-selected").locator("li")).toHaveCount(2);
    expect(calls.uploads).toBe(0);
    await expect(page.getByTestId("ws-upload")).toHaveText(/Weiter/);
  });

  test("Kamera: nach dem Foto fragt die Liste nach weiteren Seiten", async ({ page }) => {
    const { calls } = await mockApi(page, { photo: true });
    await page.goto("/");
    await (await need(page, "new-worksheet")).click();
    await page
      .getByTestId("ws-input-camera")
      .setInputFiles({ name: "k.png", mimeType: "image/png", buffer: makePhotoPng() });
    await need(page, "ws-selected");
    expect(calls.uploads).toBe(0);
    await expect(page.getByTestId("ws-pick-camera")).toHaveText(/Weitere Seite fotografieren/);
    await (await need(page, "ws-upload")).click();
    await need(page, "rectify-editor", 20_000);
  });

  test("Ausfüllen: Tipp öffnet Text, Nächstes, Enter, Fortschritt, Hervorhebung", async ({
    page,
  }) => {
    const { calls } = await mockApi(page);
    await openEditor(page);

    // Tipp auf Feld 1 öffnet sofort die Texteingabe, ohne Zwischenleiste; Fokus liegt im Textfeld
    await tapField(page, ID.f1);
    await need(page, "ws-text-sheet");
    await expect(page.getByTestId("ws-selection-bar")).toHaveCount(0);
    await expect(page.getByTestId("ws-text-title")).toContainText("Feld 1");
    await expect(sheetText(page)).toBeFocused();
    await expect(page.getByTestId(`ws-field-${ID.f1}`)).toHaveAttribute("data-selected", /true|1/);
    await expect(page.getByTestId("ws-text-prev")).toBeDisabled();

    // Einzeilig (Linie): Enter springt zum nächsten Feld, kein Zeilenumbruch
    await sheetText(page).fill("Paris");
    await expect(page.getByTestId("ws-progress-count")).toHaveText("1 von 3 Feldern ausgefüllt");
    await sheetText(page).press("Enter");
    await expect(page.getByTestId("ws-text-title")).toContainText("Feld 2");
    await expect(sheetText(page)).toBeFocused();
    await expect(page.getByTestId(`ws-field-${ID.f2}`)).toHaveAttribute("data-selected", /true|1/);
    await expect(page.getByTestId(`ws-field-${ID.f1}`)).not.toHaveAttribute(
      "data-selected",
      /true|1/,
    );

    // Feld 2 ist ein Kasten (mehrzeilig): Enter bleibt Zeilenumbruch
    await sheetText(page).fill("eins");
    await sheetText(page).press("Enter");
    await expect(page.getByTestId("ws-text-title")).toContainText("Feld 2");
    await expect(sheetText(page)).toHaveValue("eins\n");

    // Nächstes / Vorheriges
    await (await need(page, "ws-text-next")).click();
    await expect(page.getByTestId("ws-text-title")).toContainText("Feld 3");
    await expect(page.getByTestId("ws-text-next")).toBeDisabled();
    await (await need(page, "ws-text-prev")).click();
    await expect(page.getByTestId("ws-text-title")).toContainText("Feld 2");

    await expect(page.getByTestId("ws-progress-count")).toHaveText("2 von 3 Feldern ausgefüllt");
    await (await need(page, "ws-text-close")).click();
    await expect(page.getByTestId("ws-text-sheet")).toHaveCount(0);

    // Texte laufen über den Autosave
    await expect.poll(() => calls.docPatches.length, { timeout: 10_000 }).toBeGreaterThan(0);
    expect(calls.docPatches.at(-1)).toMatchObject({ fieldTexts: { [ID.f1]: "Paris" } });
  });

  test("Hinweis beim ersten Besuch lässt sich wegklicken und bleibt weg", async ({ page }) => {
    await mockApi(page);
    await openEditor(page);
    await need(page, "ws-first-hint");
    await (await need(page, "ws-first-hint-close")).click();
    await expect(page.getByTestId("ws-first-hint")).toHaveCount(0);
    await page.reload();
    await need(page, "worksheet-editor", 20_000);
    await expect(page.getByTestId("ws-first-hint")).toHaveCount(0);
  });

  test("Felder anpassen: Umschalter, Art im Menü, Löschen, kein Verschieben im Ausfüllen", async ({
    page,
  }) => {
    const { calls } = await mockApi(page);
    await openEditor(page);

    // Im Ausfüllen-Modus gibt es keine Griffe und keinen Zeichenknopf
    await tapField(page, ID.f2);
    await expect(page.getByTestId("ws-handle-nw")).toHaveCount(0);
    await expect(page.getByTestId("ws-draw-toggle")).toHaveCount(0);

    await (await need(page, "ws-mode-edit")).click();
    await expect(page.getByTestId("ws-text-sheet")).toHaveCount(0);
    await need(page, "ws-edit-hint");
    await tapField(page, ID.f2);
    await need(page, "ws-selection-bar");
    await need(page, "ws-handle-nw");

    // Feldart nur im „⋯“-Menü, mit verständlichem Namen
    await (await need(page, "ws-kind-menu")).click();
    await expect(page.getByTestId("ws-kind-gap")).toContainText("Lücke im Text");
    await expect(page.getByTestId("ws-kind-grid_area")).toContainText("Kästchenraster");
    await page.getByTestId("ws-kind-line").click();
    await expect
      .poll(() => calls.fieldPatches.some((c) => c.id === ID.f2 && c.body.kind === "line"))
      .toBe(true);

    // Löschen = status rejected (umkehrbar), Liste „Gelöschte Felder“
    await (await need(page, "ws-delete")).click();
    await expect
      .poll(() => calls.fieldPatches.some((c) => c.id === ID.f2 && c.body.status === "rejected"))
      .toBe(true);
    if (await page.getByTestId("ws-view-list").isVisible())
      await page.getByTestId("ws-view-list").click();
    await need(page, "ws-rejected");

    // Zurück zum Ausfüllen: nur noch zwei Felder
    await page.getByTestId("ws-mode-fill").click();
    await expect(page.getByTestId("ws-progress-count")).toHaveText("0 von 2 Feldern ausgefüllt");
  });

  test("Felder neu erkennen fragt vorher nach", async ({ page }) => {
    const { calls } = await mockApi(page);
    await openEditor(page);
    await (await need(page, "ws-mode-edit")).click();
    if (await page.getByTestId("ws-view-list").isVisible())
      await page.getByTestId("ws-view-list").click();
    await (await need(page, "ws-reload")).click();
    const dlg = await need(page, "ws-reload-dialog");
    await expect(dlg).toContainText("Felder neu erkennen?");
    await (await need(page, "ws-reload-cancel")).click();
    await expect(page.getByTestId("ws-reload-dialog")).toHaveCount(0);
    expect(calls.analyze).toBe(0);

    await page.getByTestId("ws-reload").click();
    await (await need(page, "ws-reload-confirm")).click();
    await expect.poll(() => calls.analyze).toBe(1);
  });

  test("Keine Felder erkannt: gleich Felder anpassen mit Zeichenmodus und Hinweis", async ({
    page,
  }) => {
    await mockApi(page, { noFields: true });
    await openEditor(page);
    await expect(page.getByTestId("ws-mode-edit")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("ws-draw-toggle")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("ws-draw-hint")).toContainText(
      "Zieh mit Finger oder Stift ein Rechteck dort auf, wo du schreiben willst.",
    );
  });

  test("Kopfzeile passt auf 810 px Breite in einer Zeile ohne Überlauf", async ({ page }) => {
    await page.setViewportSize({ width: 810, height: 1080 });
    await mockApi(page);
    await openEditor(page);
    const header = page.locator('[data-testid="worksheet-editor"] > header');
    const box = await header.boundingBox();
    expect(box?.height ?? 999).toBeLessThan(76);
    for (const id of ["ws-export", "ws-more", "ws-mode"]) {
      const b = await page.getByTestId(id).boundingBox();
      expect(b, id).not.toBeNull();
      expect((b?.x ?? 0) + (b?.width ?? 0), id).toBeLessThanOrEqual(810);
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    // Zusatzseiten liegen im „⋯“-Menü
    await (await need(page, "ws-more")).click();
    await need(page, "ws-extra-ruled");
    await need(page, "ws-extra-squared");
  });

  test("Foto: Entzerren mit normierten Ecken, danach Arbeitsblatt-Modus", async ({ page }) => {
    const { calls } = await mockApi(page, { photo: true });
    await startUpload(page, { name: "foto.png", mimeType: "image/png", buffer: makePhotoPng() });
    await need(page, "rectify-editor", 20_000);
    await expect(page.getByTestId("rectify-hint")).toContainText(
      "Zieh die vier Punkte auf die Ecken des Blatts.",
    );
    for (const i of [0, 1, 2, 3])
      await expect(page.getByTestId(`rectify-corner-${i}`)).toBeVisible();
    // Format steht auf „Automatisch“, die Optionen sind eingeklappt
    await expect(page.getByTestId("rectify-target-a4")).toBeHidden();
    await page.getByTestId("rectify-options").locator("summary").click();
    await expect(page.getByTestId("rectify-target-auto")).toBeChecked();
    await expect(page.getByTestId("rectify-scanlook")).not.toBeChecked();
    await expect(page.getByTestId("rectify-apply")).toHaveText("Passt so – weiter");
    await expect(page.getByTestId("rectify-skip")).toHaveText("Foto unverändert verwenden");
    await page.getByTestId("rectify-apply").click();
    await expect.poll(() => calls.rectify.length).toBe(1);
    const body = calls.rectify[0] as {
      corners: { x: number; y: number }[];
      target: string;
    };
    expect(body.target).toBe("auto");
    expect(body.corners).toHaveLength(4);
    for (const c of body.corners) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(1);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeLessThanOrEqual(1);
    }
    await need(page, "worksheet-editor", 20_000);
  });

  test("Entzerren im Editor: über „⋯“, mit „Abbrechen“", async ({ page }) => {
    await mockApi(page, { photo: true });
    await openEditor(page);
    await (await need(page, "ws-more")).click();
    await (await need(page, "ws-rectify-open")).click();
    await need(page, "rectify-editor");
    await expect(page.getByTestId("rectify-skip")).toHaveText("Abbrechen");
    await page.getByTestId("rectify-skip").click();
    await expect(page.getByTestId("rectify-editor")).toHaveCount(0);
  });

  test("Upload zu groß (413): Fehlermeldung mit nächstem Schritt, Zurück möglich", async ({
    page,
  }) => {
    await mockApi(page, {
      uploadError: { status: 413, code: "upload.too_large", title: "Datei zu groß" },
    });
    await startUpload(page, await pdfFile());
    const err = await need(page, "ws-error");
    await expect(err).not.toBeEmpty();
    await (await need(page, "ws-error-back")).click();
    await need(page, "ws-pick-file");
  });
});
