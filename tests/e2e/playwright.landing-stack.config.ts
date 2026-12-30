import { defineConfig, devices } from "@playwright/test";

/**
 * Landingpage-Test gegen einen laufenden Produktions-Stack oder ein Gateway (landing-stack.spec.ts).
 * Aufruf (siehe docs/process/deploy.md, Abschnitt „Startseite und Demo“):
 *   STACK_URL=https://localhost:18443 STACK_DEMO_MODE=showcase STACK_EXPECT_ORIGIN=https://localhost \
 *   bun run e2e:landing-stack
 * Läuft ohne Datenbank und ohne Anmeldung; die Erwartungen (Kontakt, Impressum, Modus) stehen im Spec.
 */
const URL = process.env.STACK_URL ?? "https://localhost:18443";

export default defineConfig({
  testDir: ".",
  testMatch: "landing-stack.spec.ts",
  outputDir: "./results-landing-stack",
  reporter: [["list"]],
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: URL,
    ignoreHTTPSErrors: true,
    locale: "de-DE",
    trace: "retain-on-failure",
    acceptDownloads: true,
  },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit-ipad", use: { ...devices["iPad (gen 7)"] } },
  ],
});
