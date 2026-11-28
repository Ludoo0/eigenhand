/** Koordinaten und Rechteck-Geometrie des Arbeitsblatt-Modus (mm ↔ px, normiert 0–1). */
import type { RectMm } from "@gng/api-contract";

export interface Pt {
  x: number;
  y: number;
}

/** Kleinste Feldgröße in mm. */
export const MIN_FIELD_SIZE_MM = 3;

/** Skalierung Seite (mm) → Bildschirm (px) bei gegebener Anzeigebreite. */
export const pxPerMm = (pxWidth: number, pageWidthMm: number): number => pxWidth / pageWidthMm;
export const mmToPx = (mm: number, scale: number): number => mm * scale;
export const pxToMm = (px: number, scale: number): number => px / scale;

export const rectMmToPx = (r: RectMm, scale: number): RectMm => ({
  x: r.x * scale,
  y: r.y * scale,
  w: r.w * scale,
  h: r.h * scale,
});

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Rechteck in die Seite schieben bzw. beschneiden. */
export function clampRect(
  r: RectMm,
  pageW: number,
  pageH: number,
  minSize = MIN_FIELD_SIZE_MM,
): RectMm {
  const w = clamp(r.w, minSize, pageW);
  const h = clamp(r.h, minSize, pageH);
  return { x: clamp(r.x, 0, pageW - w), y: clamp(r.y, 0, pageH - h), w, h };
}

/** Rechteck aus zwei Punkten (beliebige Zugrichtung). */
export function rectFromPoints(a: Pt, b: Pt): RectMm {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

export type Handle = "nw" | "ne" | "se" | "sw";

/** Größe ändern: die gegenüberliegende Ecke bleibt stehen, `to` ist die neue Position des Griffs. */
export function resizeRect(r: RectMm, handle: Handle, to: Pt, minSize = MIN_FIELD_SIZE_MM): RectMm {
  const right = r.x + r.w;
  const bottom = r.y + r.h;
  const west = handle === "nw" || handle === "sw";
  const north = handle === "nw" || handle === "ne";
  const anchorX = west ? right : r.x;
  const anchorY = north ? bottom : r.y;
  const w = Math.max(minSize, (to.x - anchorX) * (west ? -1 : 1));
  const h = Math.max(minSize, (to.y - anchorY) * (north ? -1 : 1));
  return { x: west ? anchorX - w : anchorX, y: north ? anchorY - h : anchorY, w, h };
}

// --- Entzerr-Ecken (normiert 0–1, Reihenfolge TL, TR, BR, BL) -------------------------------

export type Corners = [Pt, Pt, Pt, Pt];

export const defaultCorners = (inset = 0.06): Corners => [
  { x: inset, y: inset },
  { x: 1 - inset, y: inset },
  { x: 1 - inset, y: 1 - inset },
  { x: inset, y: 1 - inset },
];

export const toNormalized = (px: Pt, box: { width: number; height: number }): Pt => ({
  x: clamp(px.x / box.width, 0, 1),
  y: clamp(px.y / box.height, 0, 1),
});
export const fromNormalized = (n: Pt, box: { width: number; height: number }): Pt => ({
  x: n.x * box.width,
  y: n.y * box.height,
});

const cross = (a: Pt, b: Pt, c: Pt): number =>
  (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);

/** Konvexes Viereck mit Mindestfläche (Anteil des Bildes)? Sonst lässt sich nicht entzerren. */
export function isValidQuad(c: Corners, minArea = 0.04): boolean {
  const signs = [
    cross(c[0], c[1], c[2]),
    cross(c[1], c[2], c[3]),
    cross(c[2], c[3], c[0]),
    cross(c[3], c[0], c[1]),
  ];
  const same = signs.every((s) => s > 1e-9) || signs.every((s) => s < -1e-9);
  if (!same) return false;
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const p = c[i] as Pt;
    const q = c[(i + 1) % 4] as Pt;
    area += p.x * q.y - q.x * p.y;
  }
  return Math.abs(area) / 2 >= minArea;
}

/** Lupe: Quellquadrat im Originalbild (Bildpixel) um den Griff, `factor`-fach vergrößert. */
export function loupeSourceRect(
  handle: Pt,
  natural: { width: number; height: number },
  loupePx: number,
  factor: number,
): { sx: number; sy: number; sw: number; sh: number } {
  const sw = loupePx / factor;
  const sx = clamp(handle.x * natural.width - sw / 2, 0, Math.max(0, natural.width - sw));
  const sy = clamp(handle.y * natural.height - sw / 2, 0, Math.max(0, natural.height - sw));
  return { sx, sy, sw, sh: sw };
}

/** Platzierung der Lupe oben links vom Griff (der Finger verdeckt sie nicht), an Rändern gespiegelt. */
export function loupePlacement(
  handlePx: Pt,
  container: { width: number; height: number },
  loupePx: number,
  gap = 28,
): Pt {
  let x = handlePx.x - loupePx - gap;
  let y = handlePx.y - loupePx - gap;
  if (x < 0) x = handlePx.x + gap;
  if (y < 0) y = handlePx.y + gap;
  return {
    x: clamp(x, 0, Math.max(0, container.width - loupePx)),
    y: clamp(y, 0, Math.max(0, container.height - loupePx)),
  };
}
