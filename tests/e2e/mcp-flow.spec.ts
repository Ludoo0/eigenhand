/**
 * KI-Assistent verbinden (ADR-0026): OAuth-Anmeldung über `/connect`, Dokument per MCP anlegen, in der App
 * ansehen, Verbindung trennen. Läuft nur mit `E2E_FLOW=1` (`bun run e2e:mcp`); braucht API, Postgres und Mailpit.
 */
import { createHash, randomBytes } from "node:crypto";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import {
  API,
  acceptTermsIfAsked,
  fetchMagicLink,
  loginAsNewOwner,
  MAILPIT,
  need,
  reachable,
  step,
} from "./helpers.ts";

/** Dort lauscht nichts: Die Weiterleitung wird im Browser abgefangen. */
const REDIRECT = "http://localhost:33418/callback";

async function startOAuth(request: APIRequestContext, baseURL: string) {
  const reg = await request.post("/api/oauth/register", {
    data: { client_name: "E2E-Assistent", redirect_uris: [REDIRECT] },
  });
  expect(reg.status()).toBe(201);
  const { client_id } = (await reg.json()) as { client_id: string };
  const verifier = randomBytes(32).toString("base64url");
  const url = new URL("/api/oauth/authorize", baseURL);
  url.search = new URLSearchParams({
    client_id,
    response_type: "code",
    redirect_uri: REDIRECT,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "e2e",
    resource: `${baseURL}/mcp`,
  }).toString();
  return { clientId: client_id, verifier, url: url.href };
}

/** Fängt die Rückkehr zum Assistenten ab und liefert deren Parameter. */
async function catchRedirect(page: Page, click: () => Promise<void>): Promise<URLSearchParams> {
  await page.route(`${REDIRECT}**`, (r) => r.fulfill({ contentType: "text/html", body: "ok" }));
  await click();
  await page.waitForURL(`${REDIRECT}**`);
  return new URL(page.url()).searchParams;
}

test.describe("KI-Assistent verbinden", () => {
  test.skip(process.env.E2E_FLOW !== "1", "E2E_FLOW=1 nicht gesetzt");
  test.skip(process.env.E2E_RATE_LIMIT === "1", "Rate-Limit-Lauf");

  test.beforeAll(async () => {
    expect(await reachable(`${API}/healthz`), `API nicht erreichbar (${API}/healthz)`).toBe(true);
    expect(await reachable(`${MAILPIT}/api/v1/info`), `Mailpit nicht erreichbar`).toBe(true);
  });

  test("abgemeldet starten, per Magic Link zurück zur Freigabe, Dokument anlegen, trennen", async ({
    browser,
    request,
  }, testInfo) => {
    test.setTimeout(120_000);
    const baseURL = testInfo.project.use.baseURL ?? "https://localhost:5180";
    const email = `mcp-${Date.now()}-${testInfo.project.name}@example.test`;
    const first = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const setup = await first.newPage();
    await loginAsNewOwner(browser, baseURL, setup, email);
    await need(setup, "onboarding-profile-name");
    const prof = await setup.request.post("/api/v1/profiles", { data: { displayName: "Meine" } });
    expect(prof.status()).toBe(201);
    await first.close();

    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
    const page = await ctx.newPage();
    const oauth = await startOAuth(request, baseURL);
    await step("Ohne Anmeldung zur Login-Seite, Magic Link führt zurück", async () => {
      await page.goto(oauth.url);
      await (await need(page, "login-email", 15_000)).fill(email);
      await (await need(page, "login-submit")).click();
      await need(page, "login-sent");
      // Wie im Mailprogramm: neuer Tab
      const tab = await ctx.newPage();
      await tab.goto(await fetchMagicLink(email));
      await acceptTermsIfAsked(tab, "page-connect");
      await expect(await need(tab, "connect-title")).toContainText("E2E-Assistent");
      await expect(tab.getByTestId("connect-target")).toHaveText("localhost:33418");
      await tab.close();
    });

    let token = "";
    await step("Erlauben liefert einen Code, der ein Token ergibt", async () => {
      await page.goto(oauth.url);
      await need(page, "connect-title");
      await expect(page.getByTestId("connect-scope-write")).toBeChecked();
      const back = await catchRedirect(page, () => page.getByTestId("connect-allow").click());
      expect(back.get("state")).toBe("e2e");
      const res = await request.post("/api/oauth/token", {
        form: {
          grant_type: "authorization_code",
          client_id: oauth.clientId,
          code: back.get("code") ?? "",
          code_verifier: oauth.verifier,
          redirect_uri: REDIRECT,
        },
      });
      expect(res.status()).toBe(200);
      token = ((await res.json()) as { access_token: string }).access_token;
    });

    const rpc = () =>
      request.post("/mcp", {
        headers: {
          authorization: `Bearer ${token}`,
          accept: "application/json, text/event-stream",
        },
        data: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "create_document",
            arguments: { title: "Vom Assistenten", text: "# Hallo\n$\\frac{1}{2}$ und 3/4" },
          },
        },
      });
    await step("Dokument per MCP anlegen und in der App öffnen", async () => {
      const res = await rpc();
      expect(res.status()).toBe(200);
      const { result } = (await res.json()) as { result: { content: { text: string }[] } };
      const doc = JSON.parse(result.content[0]?.text ?? "{}") as { url: string };
      expect(doc.url.startsWith(`${baseURL}/documents/`)).toBe(true);
      await page.goto(doc.url);
      // Titel und Text stehen in Eingabefeldern
      await expect
        .poll(
          () =>
            page
              .locator("input, textarea")
              .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value).join("|")),
          { timeout: 15_000 },
        )
        .toMatch(/Vom Assistenten[\s\S]*# Hallo|# Hallo[\s\S]*Vom Assistenten/);
    });
    await step("Einstellungen: Verbindung gelistet, Trennen sperrt sofort", async () => {
      await page.goto("/settings");
      await expect(await need(page, "mcp-list", 15_000)).toContainText("E2E-Assistent");
      await page.getByTestId("mcp-disconnect").click();
      await need(page, "mcp-empty");
      expect((await rpc()).status()).toBe(401);
    });

    await step("Ablehnen meldet access_denied", async () => {
      const again = await startOAuth(request, baseURL);
      await page.goto(again.url);
      await need(page, "connect-title");
      const back = await catchRedirect(page, () => page.getByTestId("connect-deny").click());
      expect(back.get("error")).toBe("access_denied");
      expect(back.get("code")).toBeNull();
    });
    await step("Ungültige Anfrage wird erklärt", async () => {
      await page.goto("/connect?request=a.b");
      await need(page, "connect-invalid", 15_000);
    });
    await ctx.close();
  });
});
