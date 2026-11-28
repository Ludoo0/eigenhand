/**
 * Phase-3-Hauptablauf mit echter API: Arbeitsblatt (synthetisches PDF und Foto) hochladen, Felder prüfen,
 * Text eintragen, `.goodnotes` exportieren und validieren, dazu Upload-Fehler (413/415/HEIC/zu viele Seiten).
 *
 * Läuft nur mit `E2E_FLOW=1` (`bun run e2e:worksheet`, braucht `infra:up`, eine migrierte Wegwerf-DB
 * (`E2E_DATABASE_URL`, Migration bis 0006) und den Worker, den Playwright startet). Objekte landen im Bucket
 * `E2E_S3_BUCKET` (Standard `gng-e2e`). Stand: an das Bedienkonzept „Ausfüllen / Felder anpassen“ angepasst (Spec 01 §5.5).
 */
import { readFile } from "node:fs/promises";
import { validateGoodnotes } from "@gng/goodnotes";
import { expect, type Page, test } from "@playwright/test";
import {
  API,
  acceptTermsIfAsked,
  circle,
  inviteOwner,
  loginWithMagicLink,
  MAILPIT,
  need,
  penStroke,
  reachable,
  step,
} from "./helpers.ts";
import { fakeHeic, makePhotoPng, makeWorksheetPdf } from "./worksheet-fixtures.ts";

const CSRF = { "X-Requested-With": "gng" };

async function upload(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await page.request.post("/api/v1/worksheets", {
    headers: CSRF,
    multipart: { file },
    timeout: 60_000,
  });
  return {
    status: res.status(),
    body: (await res.json().catch(() => ({}))) as Record<string, unknown>,
  };
}

/** Feldliste gibt es nur in „Felder anpassen“; im schmalen Layout liegt sie hinter dem Tab „Felder“. */
async function openList(page: Page) {
  await page.getByTestId("ws-mode-edit").click();
  const tab = page.getByTestId("ws-view-list");
  if (await tab.isVisible()) await tab.click();
  await need(page, "ws-field-list");
}

async function download(page: Page): Promise<Uint8Array> {
  const link = await need(page, "export-download");
  const href = await link.getAttribute("href");
  const downloaded = page
    .waitForEvent("download", { timeout: 10_000 })
    .then((d) => d)
    .catch(() => null);
  await link.click();
  const d = await downloaded;
  if (d) return new Uint8Array(await readFile(await d.path()));
  expect(href, "export-download hat keinen href").toBeTruthy();
  let res = await page.request.get(href as string, { timeout: 15_000 }).catch(() => null);
  res ??= await page.request.get(href as string, { timeout: 30_000 });
  expect(res.ok(), `Download-URL antwortet ${res.status()}`).toBe(true);
  return new Uint8Array(await res.body());
}

test.describe("Phase 3: Arbeitsblätter", () => {
  test.skip(process.env.E2E_FLOW !== "1", "E2E_FLOW=1 nicht gesetzt (bun run e2e:worksheet)");

  test.beforeAll(async () => {
    expect(await reachable(`${API}/healthz`), `API nicht erreichbar (${API}/healthz)`).toBe(true);
    expect(await reachable(`${MAILPIT}/api/v1/info`), `Mailpit nicht erreichbar`).toBe(true);
  });

  test("PDF und Foto bis zum validierten Export, Upload-Fehler", async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const email = `e2e-ws-${Date.now()}-${testInfo.project.name}@example.test`;

    await step("Konto per Einladung anlegen und anmelden", async () => {
      await inviteOwner(browser, testInfo.project.use.baseURL ?? "https://localhost:5180", email);
      await loginWithMagicLink(page, email);
    });

    const written: string[] = [];
    await step("Profil anlegen und Proben schreiben", async () => {
      await acceptTermsIfAsked(page, "onboarding-profile-name");
      await (await need(page, "onboarding-profile-name")).fill("E2E Arbeitsblatt");
      await (await need(page, "onboarding-continue")).click();
      await (await need(page, "consent-accept")).click();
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
            const res = await page.request.get("/api/v1/profiles", { headers: CSRF });
            const body = (await res.json()) as { items?: { activeLibraryId: string | null }[] };
            return body.items?.some((p) => p.activeLibraryId) ?? false;
          },
          { timeout: 60_000, message: "keine aktive Bibliothek" },
        )
        .toBe(true);
    });

    await step("PDF hochladen, Analyse abwarten, Arbeitsblatt-Modus öffnen", async () => {
      await page.goto("/");
      await (await need(page, "new-worksheet")).click();
      await page.getByTestId("ws-input-file").setInputFiles({
        name: "test.pdf",
        mimeType: "application/pdf",
        buffer: await makeWorksheetPdf(),
      });
      // Genau eine Datei startet den Upload sofort (kein „Hochladen“-Knopf)
      await need(page, "worksheet-editor", 90_000);
    });

    await step("Erkannte Felder prüfen (mindestens 5 Linien, 3 Kästchen)", async () => {
      await openList(page);
      await expect
        .poll(async () => page.locator('[data-testid^="ws-row-"]').count(), { timeout: 30_000 })
        .toBeGreaterThanOrEqual(8);
    });

    await step("Zurück zu „Ausfüllen“, erstes Feld antippen und Text schreiben", async () => {
      await page.getByTestId("ws-mode-fill").click();
      await expect(page.getByTestId("ws-confirm-all")).toHaveCount(0);
      await page.locator('[data-testid^="ws-field-"]').first().dispatchEvent("click");
      const sheet = await need(page, "ws-text-sheet");
      await sheet.locator("textarea").first().fill(written.join(" "));
      await (await need(page, "ws-text-close")).click();
      await expect(page.getByTestId("ws-progress-count")).toContainText("1 von");
      await expect(page.getByTestId("ws-save-status")).toHaveText(/^\s*Gespeichert/, {
        timeout: 15_000,
      });
    });

    const file = await step("Export als .goodnotes", async () => {
      await (await need(page, "ws-export")).click();
      await (await need(page, "export-format-goodnotes")).click();
      await (await need(page, "export-start")).click();
      await need(page, "export-ready", 90_000);
      return download(page);
    });

    await step("Datei mit validateGoodnotes prüfen", async () => {
      const result = validateGoodnotes(file);
      expect(result.issues, result.issues.join("; ")).toEqual([]);
      expect(result.ok).toBe(true);
      expect(result.strokes).toBeGreaterThan(0);
    });

    await step("Foto hochladen und entzerren", async () => {
      await page.goto("/");
      await (await need(page, "new-worksheet")).click();
      await page.getByTestId("ws-input-file").setInputFiles({
        name: "foto.png",
        mimeType: "image/png",
        buffer: makePhotoPng(),
      });
      await need(page, "rectify-editor", 90_000);
      await (await need(page, "rectify-apply")).click();
      await need(page, "worksheet-editor", 90_000);
    });

    await step("Upload-Fehler: 415, HEIC 415, zu groß 413", async () => {
      const txt = await upload(page, {
        name: "x.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("das ist kein PDF"),
      });
      expect(txt.status).toBe(415);
      expect(txt.body.code).toBe("upload.unsupported_type");

      const heic = await upload(page, {
        name: "a.heic",
        mimeType: "image/heic",
        buffer: fakeHeic(),
      });
      expect(heic.status).toBe(415);
      expect(heic.body.code).toBe("upload.heic_unsupported");

      const big = await upload(page, {
        name: "big.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(26 * 1024 * 1024)]),
      });
      expect(big.status).toBe(413);
      expect(big.body.code).toBe("upload.too_large");
    });

    await step("21 Seiten: Upload 202, Analyse failed mit analysisError", async () => {
      const r = await upload(page, {
        name: "lang.pdf",
        mimeType: "application/pdf",
        buffer: await makeWorksheetPdf(21),
      });
      expect(r.status).toBe(202);
      const id = (r.body.worksheet as { id: string }).id;
      await expect
        .poll(
          async () => {
            const res = await page.request.get(`/api/v1/worksheets/${id}`, { headers: CSRF });
            return ((await res.json()) as { analysisStatus?: string }).analysisStatus;
          },
          { timeout: 60_000 },
        )
        .toBe("failed");
      const res = await page.request.get(`/api/v1/worksheets/${id}`, { headers: CSRF });
      expect(((await res.json()) as { analysisError?: string }).analysisError).toBeTruthy();
    });
  });
});
