import type { Stroke } from "@gng/ink-core";
import type { CellInput } from "./store.ts";

export const DEMO_VARIANTS = 4;
export const DEMO_GUIDE = { widthMm: 24, heightMm: 24, baselineMm: 16, xHeightMm: 4 } as const;

const LOWER = "abcdefghijklmnopqrstuvwxyz";
const UPPER = LOWER.toUpperCase();
const UMLAUT = "äöüß";
const DIGITS = "0123456789";

/** Lokale Zellliste für den Demo-/Offline-Modus: a–z, A–Z, ä ö ü ß, 0–9, je 4 Varianten. */
export function demoCells(stored: Record<string, Stroke[]> = {}): CellInput[] {
  const cells: CellInput[] = [];
  for (const ch of Array.from(LOWER + UPPER + UMLAUT + DIGITS)) {
    for (let v = 0; v < DEMO_VARIANTS; v++) {
      const cellKey = `basis.${ch}:${v}`;
      cells.push({ cellKey, label: ch, guide: { ...DEMO_GUIDE }, strokes: stored[cellKey] ?? [] });
    }
  }
  return cells;
}

const demoKey = (profileId: string, set: string): string => `gng:recorder:demo:${profileId}:${set}`;

export function loadDemoStrokes(
  storage: Storage,
  profileId: string,
  set: string,
): Record<string, Stroke[]> {
  try {
    const raw = storage.getItem(demoKey(profileId, set));
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? (parsed as Record<string, Stroke[]>) : {};
  } catch {
    return {};
  }
}

export function saveDemoStrokes(
  storage: Storage,
  profileId: string,
  set: string,
  cellKey: string,
  strokes: Stroke[] | null,
): void {
  const all = loadDemoStrokes(storage, profileId, set);
  if (strokes && strokes.length > 0) all[cellKey] = strokes;
  else delete all[cellKey];
  storage.setItem(demoKey(profileId, set), JSON.stringify(all));
}
