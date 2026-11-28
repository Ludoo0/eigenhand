/**
 * Phase-1-Hauptablauf: Magic-Link-Login → Profil → Proben (Pen-Events) → Text → Export → Validierung.
 *
 * Läuft nur mit `E2E_FLOW=1` (`bun run e2e:flow`) und wenn API (:3000), Postgres und Mailpit (:8025) laufen
 * (`bun run infra:up`). Sonst wird er übersprungen bzw. meldet, was fehlt.
 *
 * ANNAHMEN zu data-testid (Frontend liefert; bei Abweichung hier anpassen):
 *   login-email, login-submit, login-sent              Anmeldeformular, Bestätigung „Mail gesendet“
 *   onboarding-profile-name, onboarding-continue       Profil anlegen (Onboarding Schritt 2)
 *   consent-accept                                     Einwilligung (Schritt 3)
 *   recorder-cell                                      aktives Schreibfeld (erhält die Pointer-Events)
 *   recorder-next / recorder-finish                    „Weiter“ / Sitzung abschließen
 *   nav-documents, new-document, editor-source, editor-preview        Dokument anlegen, Quelltext-Textarea, Vorschau
 *   export-open, export-format-goodnotes, export-start Export-Dialog
 *   export-ready, export-download                      fertiger Export, Download-Link/-Button
 */
import { readFile } from "node:fs/promises";
import { validateGoodnotes } from "@gng/goodnotes";
import { expect, test } from "@playwright/test";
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

test.describe("Phase-1-Hauptablauf", () => {
  test.skip(process.env.E2E_FLOW !== "1", "E2E_FLOW=1 nicht gesetzt (bun run e2e:flow)");

  test.beforeAll(async () => {
    expect(await reachable(`${API}/healthz`), `API nicht erreichbar (${API}/healthz)`).toBe(true);
    expect(await reachable(`${MAILPIT}/api/v1/info`), `Mailpit nicht erreichbar (${MAILPIT})`).toBe(
      true,
    );
  });

  test("Anmeldung bis validierter .goodnotes-Export", async ({ page, browser }, testInfo) => {
    // Admin-Einladung, Glyphen-Build, Export und der WebKit-Download-Fallback (bis 10 s + 15 s) passen nicht in 30 s.
    test.setTimeout(150_000);
    const email = `e2e-${Date.now()}-${testInfo.project.name}@example.test`;

    // Registrierung ist geschlossen (OPEN_SIGNUP=false): Der Admin lädt die Adresse als neuen Inhaber ein.
    await step("Admin lädt die Test-Adresse ein", async () => {
      await inviteOwner(browser, testInfo.project.use.baseURL ?? "https://localhost:5180", email);
    });

    await step("Anmeldung per Magic Link anfordern", async () => {
      await page.goto("/login");
      await (await need(page, "login-email")).fill(email);
      await (await need(page, "login-submit")).click();
      await need(page, "login-sent");
    });

    await step("Magic Link aus Mailpit öffnen", async () => {
      await page.goto(await fetchMagicLink(email));
    });

    await step("Profil anlegen (Onboarding)", async () => {
      await acceptTermsIfAsked(page, "onboarding-profile-name");
      await (await need(page, "onboarding-profile-name")).fill("E2E Kind");
      await (await need(page, "onboarding-continue")).click();
      await (await need(page, "consent-accept")).click();
    });

    const written: string[] = [];
    await step("Proben mit synthetischen Pen-Events schreiben", async () => {
      for (let i = 0; i < 4; i++) {
        const prompt = await need(page, "recorder-prompt");
        const label = (await prompt.innerText()).replace(/^[^:]*:/, "").trim();
        await penStroke(await need(page, "recorder-cell"), circle());
        written.push(label);
        await (await need(page, "recorder-next")).click();
      }
      await (await need(page, "recorder-finish")).click();
    });

    await step("Glyphenbibliothek wird gebaut (Job glyphs.build)", async () => {
      // Der Export braucht eine aktive Bibliothek: per API (Session-Cookie der Seite) abwarten
      await expect
        .poll(
          async () => {
            const res = await page.request.get("/api/v1/profiles", {
              headers: { "X-Requested-With": "gng" },
            });
            const body = (await res.json()) as { items?: { activeLibraryId: string | null }[] };
            return body.items?.some((p) => p.activeLibraryId) ?? false;
          },
          { timeout: 30_000, message: "keine aktive Bibliothek nach Abschluss der Proben" },
        )
        .toBe(true);
    });

    await step("Dokument anlegen und Text eingeben", async () => {
      await (await need(page, "nav-documents")).click();
      await (await need(page, "new-document")).click();
      await (await need(page, "editor-source")).fill(written.join(" "));
      // Schmale Viewports (iPad hoch): Text und Vorschau sind Tabs
      const tab = page.getByTestId("editor-tab-preview");
      if (await tab.isVisible()) await tab.click();
      await need(page, "editor-preview");
    });

    const file = await step("Export als .goodnotes herunterladen", async () => {
      await (await need(page, "export-open")).click();
      await (await need(page, "export-format-goodnotes")).click();
      await (await need(page, "export-start")).click();
      await need(page, "export-ready", 60_000);
      const link = await need(page, "export-download");
      const href = await link.getAttribute("href"); // data-testid sitzt direkt am <a>
      const downloaded = page
        .waitForEvent("download", { timeout: 10_000 })
        .then((d) => d)
        .catch(() => null);
      await link.click();
      const download = await downloaded;
      if (download) {
        expect(download.suggestedFilename()).toMatch(/.goodnotes$/);
        return new Uint8Array(await readFile(await download.path()));
      }
      // WebKit (Playwright) meldet Downloads über <a download> nicht immer: Datei dann per API holen
      expect(href, "export-download hat keinen href").toBeTruthy();
      // Retry: ein hängender <a download>-Request von WebKit kann den ersten API-Request blockieren
      let res = await page.request.get(href as string, { timeout: 15_000 }).catch(() => null);
      res ??= await page.request.get(href as string, { timeout: 30_000 });
      expect(res.ok(), `Download-URL antwortet ${res.status()}`).toBe(true);
      expect(res.headers()["content-disposition"] ?? "").toMatch(/.goodnotes/);
      return new Uint8Array(await res.body());
    });

    await step("Datei mit validateGoodnotes prüfen", async () => {
      const result = validateGoodnotes(file);
      expect(result.issues, result.issues.join("; ")).toEqual([]);
      expect(result.ok).toBe(true);
      expect(result.strokes).toBeGreaterThan(0);
    });
  });
});
