import { defineConfig, devices } from "@playwright/test";

/**
 * E2E gegen einen laufenden Produktions-Stack (docker-compose.prod.yml), ohne eigene Dev-Server.
 * Aufruf (siehe docs/process/deploy.md, Abschnitt Stack-Test):
 *   STACK_URL=https://localhost:18443 E2E_API_URL=$STACK_URL MAILPIT_URL=http://127.0.0.1:18025 \
 *   NODE_TLS_REJECT_UNAUTHORIZED=0 E2E_FLOW=1 \
 *   bunx playwright test -c tests/e2e/playwright.stack.config.ts
 * Der Stack braucht ADMIN_EMAILS=e2e-admin@example.test und ein Test-Mailpit (nie in Produktion).
 */
const URL = process.env.STACK_URL ?? "https://localhost:18443";

export default defineConfig({
  testDir: ".",
  testMatch: ["phase1-flow.spec.ts", "worksheet-flow.spec.ts"],
  outputDir: "./results-stack",
  reporter: [["list"]],
  fullyParallel: false,
  workers: 1,
  use: { baseURL: URL, ignoreHTTPSErrors: true, locale: "de-DE", trace: "retain-on-failure" },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit-ipad", use: { ...devices["iPad (gen 7)"] } },
  ],
});
