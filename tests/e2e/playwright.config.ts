import { existsSync, readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Eigener Port, damit kein evtl. laufender Dev-Server (z. B. Pencil-Lab auf 5173) getroffen wird.
const PORT = 5180;
// Eigener API-Port, damit eine evtl. laufende Dev-API (:3000, anderer APP_ORIGIN) nicht wiederverwendet wird.
const API_PORT = 3100;
const FLOW = process.env.E2E_FLOW === "1";
// Eigener S3-Bucket für E2E-API und -Worker, damit keine Testobjekte im Dev-Bucket `gng` landen.
// Angelegt wird er in global-setup.ts (S3-API, ensureBucket).
const E2E_BUCKET = process.env.E2E_S3_BUCKET || "gng-e2e";

// Master-Key (ADR-0017): E2E_DATA_MASTER_KEY > DATA_MASTER_KEY aus der Umgebung/.env (bestehende DEKs der
// Entwicklungs-DB sind damit umhüllt) > fester Testwert (nur für Wegwerf-DBs sinnvoll, nie ein echter Schlüssel).
function dataMasterKey(): string {
  if (process.env.E2E_DATA_MASTER_KEY) return process.env.E2E_DATA_MASTER_KEY;
  if (process.env.DATA_MASTER_KEY) return process.env.DATA_MASTER_KEY;
  const envFile = new URL("../../.env", import.meta.url);
  if (existsSync(envFile)) {
    const m = readFileSync(envFile, "utf8").match(/^DATA_MASTER_KEY=(.+)$/m);
    if (m?.[1]?.trim()) return m[1].trim();
  }
  return Buffer.from("gng-e2e-test-master-key-32bytes!").toString("base64");
}
const MASTER_KEY = dataMasterKey();

// E2E läuft gegen den Vite-Dev-Server (HTTPS mit selbstsigniertem Zertifikat).
export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  // Landingpage-Specs brauchen eigene Server und Stacks: playwright.landing.config.ts bzw. playwright.landing-stack.config.ts
  testIgnore: ["landing.spec.ts", "landing-stack.spec.ts"],
  outputDir: "./results",
  globalSetup: "./global-setup.ts",
  reporter: [["list"], ["html", { outputFolder: "./report", open: "never" }]],
  fullyParallel: false,
  // Flows teilen sich API, Datenbank und Mailpit: seriell (parallele Projekte ließen beforeAll sporadisch scheitern)
  workers: FLOW ? 1 : undefined,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: `https://localhost:${PORT}`,
    // Die Tests prüfen deutsche Texte; Englisch prüft english.spec.ts (REQ-NFR-005)
    locale: "de-DE",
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
            // ohne --watch: Dateiänderungen (parallele Entwicklung) dürfen die API mitten im Test nicht neu starten
            command: "bun --env-file=.env apps/api/src/index.ts",
            // Better Auth prüft den Origin: muss zum Web-Origin der E2E-Läufe passen
            env: {
              PORT: String(API_PORT),
              S3_BUCKET: E2E_BUCKET,
              DATA_MASTER_KEY: MASTER_KEY,
              APP_ORIGIN: `https://localhost:${PORT}`,
              API_ORIGIN: `https://localhost:${PORT}`,
              // Rate Limits würden wiederholte Flow-Läufe bremsen (20 Magic Links/h je IP); der gezielte
              // Rate-Limit-Test läuft mit E2E_RATE_LIMIT=1 (bun run e2e:ratelimit)
              RATE_LIMIT_ENABLED: process.env.E2E_RATE_LIMIT === "1" ? "true" : "false",
              TRUST_PROXY: "false",
              // Die .env des Inhabers hat seine echte Domain; Passkeys im E2E laufen auf localhost
              PASSKEY_RP_ID: "localhost",
              // Registrierung geschlossen wie im Betrieb; Konten entstehen über Admin-Einladungen
              OPEN_SIGNUP: "false",
              ADMIN_EMAILS: "e2e-admin@example.test",
              ...(process.env.E2E_DATABASE_URL
                ? { DATABASE_URL: process.env.E2E_DATABASE_URL }
                : {}),
            },
            url: `http://localhost:${API_PORT}/healthz`,
            reuseExistingServer: false,
            timeout: 60_000,
            cwd: "../..",
          },
          // Worker (Jobs: glyphs.build, Export, Datenexport) – im Test-Lauf nötig, hat keinen HTTP-Port
          {
            command: "bun --env-file=.env apps/worker/src/index.ts",
            env: {
              PORT: "0",
              S3_BUCKET: E2E_BUCKET,
              DATA_MASTER_KEY: MASTER_KEY,
              // Erinnerungsmails (account.inactivity) an Mailpit auf dem Host
              SMTP_HOST: "localhost",
              SMTP_PORT: "1025",
              APP_ORIGIN: `https://localhost:${PORT}`,
              ADMIN_EMAILS: "e2e-admin@example.test",
              ...(process.env.E2E_DATABASE_URL
                ? { DATABASE_URL: process.env.E2E_DATABASE_URL }
                : {}),
            },
            wait: { stdout: /worker started/ },
            reuseExistingServer: false,
            timeout: 60_000,
            cwd: "../..",
          },
        ]
      : []),
  ],
});
