/**
 * Hilfen für die E2E-Tests: schrittweise Fehlermeldungen, Mailpit-Zugriff, synthetische Pen-Events.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";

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
        `Phase-1-Hauptablauf, Schritt „${name}“ fehlgeschlagen oder noch nicht umgesetzt: ${msg}`,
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
