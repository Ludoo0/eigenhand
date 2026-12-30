import { defineConfig, devices } from "@playwright/test";

/**
 * E2E der Landingpage und Demo (ADR-0025) gegen zwei eigene Vite-Dev-Server, beide mit VITE_DEMO_MODE=showcase:
 *   :5181 mit Kontakt- und Impressum-URL, :5182 ohne. Keine API, keine DB (landing.spec.ts mockt /api/v1/me).
 * Aufruf: bun run e2e:landing
 */
const WITH = 5181;
const WITHOUT = 5182;

const server = (port: number, contact: boolean) => ({
  command: "bunx --bun vite --bypass-lock",
  env: {
    VITE_PORT: String(port),
    API_TARGET: "http://localhost:3199",
    VITE_DEMO_MODE: "showcase",
    VITE_LANDING_CONTACT_URL: contact ? "mailto:kontakt@example.test" : "",
    VITE_LANDING_CONTACT_LABEL: contact ? "Zugang anfragen" : "",
    VITE_LEGAL_IMPRINT_URL: contact ? "https://example.test/impressum" : "",
  },
  url: `https://localhost:${port}`,
  ignoreHTTPSErrors: true,
  reuseExistingServer: false,
  timeout: 120_000,
  cwd: "../../apps/web",
});

export default defineConfig({
  testDir: ".",
  testMatch: "landing.spec.ts",
  outputDir: "./results-landing",
  reporter: [["list"]],
  fullyParallel: false,
  workers: 1,
  use: {
    ignoreHTTPSErrors: true,
    locale: "de-DE",
    trace: "retain-on-failure",
    acceptDownloads: true,
  },
  projects: [
    {
      name: "chromium-contact",
      use: { ...devices["Desktop Chrome"], baseURL: `https://localhost:${WITH}` },
    },
    {
      name: "webkit-ipad-contact",
      use: { ...devices["iPad (gen 7)"], baseURL: `https://localhost:${WITH}` },
    },
    {
      name: "chromium-nocontact",
      use: { ...devices["Desktop Chrome"], baseURL: `https://localhost:${WITHOUT}` },
    },
  ],
  webServer: [server(WITH, true), server(WITHOUT, false)],
});
