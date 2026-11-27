import { defineConfig, devices } from "@playwright/test";

// Eigener Port, damit kein evtl. laufender Dev-Server (z. B. Pencil-Lab auf 5173) getroffen wird.
const PORT = 5180;
// Eigener API-Port, damit eine evtl. laufende Dev-API (:3000, anderer APP_ORIGIN) nicht wiederverwendet wird.
const API_PORT = 3100;
const FLOW = process.env.E2E_FLOW === "1";

// E2E läuft gegen den Vite-Dev-Server (HTTPS mit selbstsigniertem Zertifikat).
export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  outputDir: "./results",
  reporter: [["list"], ["html", { outputFolder: "./report", open: "never" }]],
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `https://localhost:${PORT}`,
    ignoreHTTPSErrors: true,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit-ipad", use: { ...devices["iPad (gen 7)"] } },
  ],
  webServer: [
    {
      command: "bunx --bun vite --bypass-lock", // --bypass-lock: parallel zu einem laufenden Dev-Server (:5173) möglich
      env: { VITE_PORT: String(PORT), API_TARGET: `http://localhost:${API_PORT}` },
      url: `https://localhost:${PORT}`,
      ignoreHTTPSErrors: true,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      cwd: "../../apps/web",
    },
    // API nur für den Hauptablauf (braucht Postgres + Mailpit: bun run infra:up)
    ...(FLOW
      ? [
          {
            command: "bun run dev:api",
            // Better Auth prüft den Origin: muss zum Web-Origin der E2E-Läufe passen
            env: {
              PORT: String(API_PORT),
              APP_ORIGIN: `https://localhost:${PORT}`,
              API_ORIGIN: `https://localhost:${PORT}`,
            },
            url: `http://localhost:${API_PORT}/healthz`,
            reuseExistingServer: false,
            timeout: 60_000,
            cwd: "../..",
          },
        ]
      : []),
  ],
});
