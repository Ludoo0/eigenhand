/** Reine Hilfen für den Ausfüllen-Modus: Fortschritt, Vorheriges/Nächstes Feld, gemerkter Hinweis. */

export const isFilled = (texts: Readonly<Record<string, string>>, id: string): boolean =>
  (texts[id] ?? "").trim() !== "";

/** Anzahl ausgefüllter Felder (nur Felder, die es gibt; Texte gelöschter Felder zählen nicht). */
export function filledCount(
  ordered: readonly { id: string }[],
  texts: Readonly<Record<string, string>>,
): number {
  let n = 0;
  for (const f of ordered) if (isFilled(texts, f.id)) n++;
  return n;
}

/** Nachbarfeld in Lesereihenfolge (`delta` -1/+1); `null` am Anfang/Ende oder bei unbekannter ID. */
export function neighborId(
  ordered: readonly { id: string }[],
  id: string,
  delta: number,
): string | null {
  const i = ordered.findIndex((f) => f.id === id);
  if (i < 0) return null;
  return ordered[i + delta]?.id ?? null;
}

export const progressLabel = (done: number, total: number): string =>
  `${done} von ${total} ${total === 1 ? "Feld" : "Feldern"} ausgefüllt`;

const HINT_KEY = "gng.ws.fillHintDismissed";

export function isFillHintDismissed(
  storage: Pick<Storage, "getItem"> | null = safeStorage(),
): boolean {
  try {
    return storage?.getItem(HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissFillHint(storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try {
    storage?.setItem(HINT_KEY, "1");
  } catch {
    /* Speicher gesperrt: Hinweis erscheint beim nächsten Mal wieder */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
