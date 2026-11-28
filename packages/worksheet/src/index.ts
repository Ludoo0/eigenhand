/**
 * `@gng/worksheet` – Arbeitsblatt-Import, Entzerrung und Feldvorschläge (Spec 05 §4–7, ADR-0018).
 * Läuft nur im Worker (Bun); reine Funktionen auf Bytes. mm, Ursprung oben links, Konfidenz 0–1.
 *
 * - `sniffType(bytes)` – Magic Bytes
 * - `initCv()` – opencv-WASM einmal pro Prozess
 * - `normalizePdf(bytes, {maxPages})` – JS/Formulare/Anhänge entfernen, Seitenmaße
 * - `normalizePhotos(images)` – EXIF-Drehung, Metadaten weg, JPEG Q85, Bild-PDF
 * - `imagesToPdf(pages)` – Bild-PDF aus JPEG-Seiten (nach `rectify`)
 * - `rasterizePage(pdf, i, {dpi|widthPx, format})` – Seitenbild
 * - `suggestCorners(image)` / `rectify(image, corners, {target, scanLook})` – Fotos entzerren
 * - `analyzePage(pdf, i)` – Feldvorschläge + Snap-Kandidaten
 * - `orderFields`, `mergeSuggestions`, `iou` – Hilfsfunktionen
 */
export { analyzePage } from "./analyze.ts";
export { initCv } from "./cv.ts";
export { iou, mergeSuggestions, orderFields } from "./merge.ts";
export { imagesToPdf, normalizePdf, normalizePhotos } from "./normalize.ts";
export { rasterizePage } from "./rasterize.ts";
export { rectify, suggestCorners } from "./rectify.ts";
export { sniffType } from "./sniff.ts";
export {
  type CallOptions,
  createWorksheetThread,
  WorksheetAbortError,
  type WorksheetThread,
} from "./thread.ts";
export * from "./types.ts";
