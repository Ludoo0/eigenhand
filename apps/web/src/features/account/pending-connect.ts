/**
 * Zugriffsanfrage eines KI-Assistenten (`/connect?request=…`, ADR-0026) über Anmeldung und Einwilligung
 * hinweg merken. localStorage statt sessionStorage, weil der Magic Link oft einen neuen Tab öffnet.
 */
const KEY = "gng.pendingConnect";
/** So lange gilt die signierte Anfrage auf dem Server. */
export const PENDING_CONNECT_TTL_MS = 15 * 60_000;

export function savePendingConnect(request: string, now = Date.now()): void {
  try {
    // Beim erneuten Öffnen derselben Anfrage läuft die Frist weiter.
    if (readPendingConnect(now) === request) return;
    localStorage.setItem(KEY, JSON.stringify({ request, at: now }));
  } catch {
    /* Speicher gesperrt: dann im Assistenten neu starten. */
  }
}

export function readPendingConnect(now = Date.now()): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as {
      request?: unknown;
      at?: unknown;
    } | null;
    if (typeof v?.request !== "string" || typeof v.at !== "number") return null;
    return now - v.at < PENDING_CONNECT_TTL_MS ? v.request : null;
  } catch {
    return null;
  }
}

export function clearPendingConnect(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* egal */
  }
}

/** Ziel nach Anmeldung oder Einwilligung: die offene Freigabe, sonst die Startseite. */
export function afterSignIn(): { to: "/"; search?: never } {
  const request = readPendingConnect();
  // Cast: Shell ist Teil des Router-Typs (zirkuläre Typableitung der Pfade).
  return (request ? { to: "/connect", search: { request } } : { to: "/" }) as { to: "/" };
}
