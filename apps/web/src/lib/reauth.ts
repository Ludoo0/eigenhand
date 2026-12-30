import { ProblemCode } from "@gng/api-contract";
import { create } from "zustand";
import { tx } from "@/i18n";
import { isApiError } from "@/lib/api";

/**
 * Frische Authentifizierung (REQ-ACC-013): Meldet die API `auth.reauth_required`, öffnet `withReauth`
 * einen Dialog (Passkey oder Magic Link) und wiederholt die Aktion genau einmal.
 * Gleichzeitige Anfragen teilen sich denselben Dialog.
 */
interface ReauthState {
  open: boolean;
}

export const useReauthStore = create<ReauthState>(() => ({ open: false }));

let waiters: Array<(ok: boolean) => void> = [];

/** Öffnet den Dialog; löst mit true auf, wenn die Bestätigung gelang, sonst false. */
export function requestReauth(): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    waiters.push(resolve);
    useReauthStore.setState({ open: true });
  });
}

/** Vom Dialog aufgerufen: schließt ihn und gibt alle Wartenden frei. */
export function resolveReauth(ok: boolean): void {
  const pending = waiters;
  waiters = [];
  useReauthStore.setState({ open: false });
  for (const w of pending) w(ok);
}

export const isReauthRequired = (e: unknown): boolean =>
  isApiError(e) && e.code === ProblemCode.reauthRequired;

export class ReauthCancelledError extends Error {
  constructor() {
    super(tx.errors.reauthCancelled);
    this.name = "ReauthCancelledError";
  }
}

/** Führt `fn` aus; bei `auth.reauth_required` nach erfolgreicher Bestätigung einmal erneut. */
export async function withReauth<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!isReauthRequired(e)) throw e;
    const ok = await requestReauth();
    if (!ok) throw new ReauthCancelledError();
    return fn();
  }
}
