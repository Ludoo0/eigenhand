/** Kalibrierung px -> mm pro Gerät (REQ-SMP-005). Browser kennen die physische Pixelgröße nicht. */

/** Lange Seite einer Scheckkarte (ISO/IEC 7810 ID-1) in mm. */
export const CARD_MM = 85.6;
/** Vorschlag: 11"-iPad mit 264 ppi bei DPR 2, also 132 CSS-px pro Zoll. */
export const DEFAULT_MM_PER_CSS_PX = 25.4 / 132;
const STORAGE_KEY = "gng:recorder:calibration";
const LAB_KEY = "pencil-lab:mmPerCssPx";

export interface DeviceInfo {
  devicePixelRatio: number;
  screenWidth: number;
  screenHeight: number;
}

export const deviceKey = (d: DeviceInfo): string =>
  `dpr${d.devicePixelRatio}-${d.screenWidth}x${d.screenHeight}`;

export function currentDevice(): DeviceInfo {
  return {
    devicePixelRatio: window.devicePixelRatio || 1,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
  };
}

/** Balkenbreite (CSS-px), die der Scheckkartenlänge entspricht, ergibt mm pro CSS-px. */
export const mmPerPxFromBar = (barCssPx: number): number => CARD_MM / barCssPx;
export const barFromMmPerPx = (mmPerCssPx: number): number => CARD_MM / mmPerCssPx;

export const isValidMmPerPx = (v: number): boolean => Number.isFinite(v) && v > 0.05 && v < 0.5;

type Store = Record<string, number>;

function readAll(storage: Storage): Store {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object") return {};
    const out: Store = {};
    for (const [k, v] of Object.entries(parsed))
      if (typeof v === "number" && isValidMmPerPx(v)) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/** Gespeicherter Wert für dieses Gerät oder `null` (dann muss kalibriert werden). */
export function loadCalibration(storage: Storage, key: string): number | null {
  return readAll(storage)[key] ?? null;
}

export function saveCalibration(storage: Storage, key: string, mmPerCssPx: number): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ ...readAll(storage), [key]: mmPerCssPx }));
  } catch {
    // Speicher blockiert: Wert gilt nur für diese Sitzung.
  }
}

/** Startwert für den Dialog: früherer Wert (auch aus dem Pencil-Lab), sonst der iPad-Standard. */
export function suggestedMmPerPx(storage: Storage, key: string): number {
  const own = loadCalibration(storage, key);
  if (own) return own;
  try {
    const lab = Number(storage.getItem(LAB_KEY));
    if (isValidMmPerPx(lab)) return lab;
  } catch {
    // ignorieren
  }
  return DEFAULT_MM_PER_CSS_PX;
}
