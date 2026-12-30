/**
 * Hilfen für die E2E-Tests: schrittweise Fehlermeldungen, Mailpit-Zugriff, synthetische Pen-Events.
 */
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";

export const MAILPIT = process.env.MAILPIT_URL ?? "http://localhost:8025";
export const API = process.env.E2E_API_URL ?? "http://localhost:3100";

/** Führt einen benannten Schritt aus. Fehler nennen den Schritt, damit fehlende Features klar sichtbar sind. */
export async function step<T>(name: string, fn: () => Promise<T>): Promise<T> {
  return test.step(name, async () => {
    try {
      return await fn();
    } catch (e) {
      const msg = e instanceof Error ? (e.message.split("\n")[0] ?? "") : String(e);
      throw new Error(
        `E2E-Flow, Schritt „${name}“ fehlgeschlagen oder noch nicht umgesetzt: ${msg}`,
      );
    }
  });
}

/** Wartet auf ein Element über data-testid (kurzer Timeout, damit fehlende Features schnell auffallen). */
export async function need(page: Page, testId: string, timeout = 8000): Promise<Locator> {
  const loc = page.getByTestId(testId);
  await expect(loc, `data-testid="${testId}" nicht sichtbar`).toBeVisible({ timeout });
  return loc;
}

export async function reachable(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

/** Holt den Magic Link der neuesten Mail an `email` aus Mailpit (HTTP-API v1). */
export async function fetchMagicLink(email: string, timeoutMs = 15000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const list = (await res.json()) as { messages?: { ID: string }[] };
    const id = list.messages?.[0]?.ID;
    if (id) {
      const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()) as {
        Text?: string;
        HTML?: string;
      };
      const body = `${msg.Text ?? ""}\n${msg.HTML ?? ""}`;
      const link = body
        .match(/https?:\/\/[^\s"'<>)]+/g)
        ?.find((u) => /magic|verify|token/i.test(u));
      if (link) return link.replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`keine Magic-Link-Mail an ${email} in Mailpit (${MAILPIT})`);
}

export interface PenPoint {
  x: number;
  y: number;
}

/**
 * Zeichnet einen Strich mit synthetischen Pen-PointerEvents (pointerType "pen", Druck 0,5).
 * Koordinaten relativ zur Box des Elements (0..1 von Breite/Höhe).
 */
export async function penStroke(target: Locator, pts: PenPoint[]): Promise<void> {
  await target.evaluate(
    async (el, { points }) => {
      const r = el.getBoundingClientRect();
      const fire = (type: string, p: { x: number; y: number }, pressure: number) =>
        el.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: 7,
            pointerType: "pen",
            isPrimary: true,
            pressure,
            tiltX: 10,
            tiltY: 5,
            clientX: r.left + p.x * r.width,
            clientY: r.top + p.y * r.height,
            buttons: type === "pointerup" ? 0 : 1,
          }),
        );
      const [first, ...rest] = points;
      if (!first) return;
      fire("pointerdown", first, 0.5);
      // Zeit vergehen lassen: WebKit hat gröbere Zeitstempel, ein Strich mit Dauer 0 gilt sonst als ungültig
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
      await sleep(8);
      for (const p of rest) {
        fire("pointermove", p, 0.5);
        await sleep(8);
      }
      fire("pointerup", rest.at(-1) ?? first, 0);
    },
    { points: pts },
  );
}

/** Ein einfaches „o“ aus 25 Punkten. */
export function circle(cx = 0.5, cy = 0.5, r = 0.2): PenPoint[] {
  return Array.from({ length: 25 }, (_, i) => ({
    x: cx + r * Math.cos((i / 24) * Math.PI * 2),
    y: cy + r * Math.sin((i / 24) * Math.PI * 2),
  }));
}

/**
 * Seit Phase 4 verlangt die API vor der ersten Nutzung die Einwilligung in Nutzungsbedingungen und
 * Datenschutz (REQ-ACC-030, Seite /consent). Klickt „alle akzeptieren“, falls die Seite erscheint;
 * `next` ist die erwartete Folgeseite (data-testid), die sonst direkt sichtbar wäre.
 */
export async function acceptTermsIfAsked(page: Page, next: string): Promise<void> {
  const nextEl = page.getByTestId(next);
  const consent = page.getByTestId("consent-accept-all");
  await expect(nextEl.or(consent), "weder Folgeseite noch Einwilligungsseite sichtbar").toBeVisible(
    {
      timeout: 15_000,
    },
  );
  if (await consent.isVisible()) {
    await consent.click();
    await expect(nextEl, `nach der Einwilligung fehlt ${next}`).toBeVisible({ timeout: 15_000 });
  }
}

/** Holt den ersten Link aus der neuesten Mail an `email`, dessen URL `pattern` erfüllt (Mailpit). */
export async function fetchMailLink(
  email: string,
  pattern: RegExp,
  timeoutMs = 15000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const list = (await res.json()) as { messages?: { ID: string }[] };
    for (const m of list.messages ?? []) {
      const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as {
        Text?: string;
        HTML?: string;
      };
      const link = `${msg.Text ?? ""}\n${msg.HTML ?? ""}`
        .match(/https?:\/\/[^\s"'<>)]+/g)
        ?.find((u) => pattern.test(u));
      if (link) return link.replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`keine Mail an ${email} mit Link ${pattern} in Mailpit`);
}

/** Meldet `email` per Magic Link an (öffnet /login, holt den Link aus Mailpit). */
export async function loginWithMagicLink(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await (await need(page, "login-email")).fill(email);
  await (await need(page, "login-submit")).click();
  await need(page, "login-sent");
  await page.goto(await fetchMagicLink(email));
}

// ---------------------------------------------------------------------------
// Geschlossene Registrierung (OPEN_SIGNUP=false): Konten entstehen nur per Einladung.
// Die E2E-API läuft mit diesem Admin (ADMIN_EMAILS, siehe playwright.config.ts).
// ---------------------------------------------------------------------------

export const E2E_ADMIN = "e2e-admin@example.test";

/** Meldet den Test-Admin in einem frischen Browser-Kontext an (Bootstrap legt sein Konto an). */
export async function adminLogin(browser: Browser, baseURL: string) {
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
  const page = await ctx.newPage();
  await loginWithMagicLink(page, E2E_ADMIN);
  await acceptTermsIfAsked(page, "onboarding-profile-name");
  // english.spec.ts stellt dasselbe Admin-Konto auf Englisch; die übrigen Tests prüfen deutsche Texte.
  const locale = await page.request.patch("/api/v1/me", { data: { locale: "de-DE" } });
  expect(locale.status(), "Admin-Konto auf Deutsch stellen").toBe(200);
  return { ctx, page };
}

export interface CreatedInvite {
  id: string;
  link: string;
}

/** Erzeugt per Admin-API eine Einladung (ohne Mail-Versand). */
export async function createInvite(page: Page, body: { email?: string }): Promise<CreatedInvite> {
  const res = await page.request.post("/api/v1/admin/invitations", {
    data: { ...body, sendMail: false },
  });
  expect(res.status(), "Admin-Einladung erzeugen").toBe(201);
  return (await res.json()) as CreatedInvite;
}

/** Pfad (ohne Origin) eines Einladungslinks. */
export const invitePath = (link: string): string => new URL(link).pathname;

/** Holt den 6-stelligen Bestätigungscode aus der neuesten Code-Mail an `email` (Mailpit, ADR-0024). */
export async function fetchInviteCode(email: string, timeoutMs = 15000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const list = (await res.json()) as { messages?: { ID: string; Subject?: string }[] };
    for (const m of list.messages ?? []) {
      if (!/Bestätigungscode|confirmation code/i.test(m.Subject ?? "")) continue;
      const msg = (await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json()) as {
        Text?: string;
      };
      const code = (msg.Text ?? "").match(/(\d{6})/)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`keine Code-Mail an ${email} in Mailpit`);
}

/** Füllt Häkchen (Nutzungsregeln, Datenschutz, 18+) im Einladungsformular aus und klickt „Zugang anlegen“. */
export async function submitInviteForm(page: Page): Promise<void> {
  for (const id of ["invite-accept-terms", "invite-accept-privacy", "invite-adult"]) {
    await (await need(page, id)).check();
  }
  await (await need(page, "invite-submit")).click();
}

/** Nimmt eine Einladung mit gebundener Adresse über das Formular an und wählt „Später in den Einstellungen“. */
export async function acceptInviteViaForm(page: Page, link: string): Promise<void> {
  await page.goto(invitePath(link));
  await need(page, "invite-form");
  await submitInviteForm(page);
  await need(page, "invite-passkey-step");
  await (await need(page, "invite-passkey-later")).click();
}

/** Lädt `email` als neuen Nutzer ein (Admin-API, ADR-0022). Annehmen: `acceptInviteViaForm`. */
export async function inviteOwner(browser: Browser, baseURL: string, email: string) {
  const admin = await adminLogin(browser, baseURL);
  try {
    return await createInvite(admin.page, { email });
  } finally {
    await admin.ctx.close();
  }
}

/** Legt per Admin-Einladung und Formular (ADR-0024) ein Konto an; `page` ist danach angemeldet, Rechtstexte sind akzeptiert. */
export async function loginAsNewOwner(
  browser: Browser,
  baseURL: string,
  page: Page,
  email: string,
): Promise<void> {
  const inv = await inviteOwner(browser, baseURL, email);
  await acceptInviteViaForm(page, inv.link);
}
