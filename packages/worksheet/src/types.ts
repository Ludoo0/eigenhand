/**
 * Öffentliche Typen von `@gng/worksheet` (Spec 05 §4–7, ADR-0018).
 * Alle Geometrie in mm im Seitenkoordinatensystem: Ursprung oben links, y nach unten.
 * Die Typen sind strukturell identisch mit `@gng/api-contract` (`FieldKind`, `RectMm`, `SnapLine`, `PageSnap`).
 */

/** Ergebnis von `sniffType` (Magic Bytes, nie Endung/Content-Type). */
export type SniffedType = "pdf" | "jpeg" | "png" | "webp" | "heic" | "unknown";

/** = `FieldKind` in `@gng/api-contract` (DB-Enum `worksheet_fields.kind`). */
export type FieldKind = "line" | "box" | "gap" | "grid_area" | "free";

/** Rechteck in mm (x/y = linke obere Ecke). */
export interface RectMm {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Horizontale Linie als Einrastkandidat, mm. */
export interface SnapLine {
  y: number;
  x1: number;
  x2: number;
}

/** Einrastkandidaten einer Seite (REQ-PAP-033). */
export interface PageSnap {
  lines: SnapLine[];
  boxes: RectMm[];
}

/** Seitengröße in mm. */
export interface PageSizeMm {
  widthMm: number;
  heightMm: number;
}

/** Normierter Punkt 0–1 relativ zum (EXIF-gedrehten) Bild, Ursprung oben links. */
export interface NormPoint {
  x: number;
  y: number;
}

/** Reihenfolge: oben links, oben rechts, unten rechts, unten links (wie `RectifyBody.corners`). */
export type Corners = [NormPoint, NormPoint, NormPoint, NormPoint];

/**
 * Ein erkannter Feldvorschlag (Spec 05 §5, bereits auf `FieldKind` abgebildet).
 * `source` ist nur intern/diagnostisch; in der DB wird daraus `source: "detected"`.
 */
export interface FieldSuggestion {
  pageIndex: number;
  kind: FieldKind;
  rect: RectMm;
  /** Rasterabstand bei `grid_area`, sonst null */
  linePitchMm: number | null;
  /** 0..1; < 0,5 zeigt der Editor gestrichelt */
  confidence: number;
  source: "vector" | "raster";
  /** Kästchen < 8 mm, nebeneinander (Ankreuz-/Ziffernkästchen); wird nicht gespeichert */
  singleChar?: boolean;
}

export interface NormalizedPdf {
  /** Bereinigtes PDF (ohne JavaScript, Formulare/AcroForm, Anhänge, OpenAction, AA) */
  pdf: Uint8Array;
  pages: PageSizeMm[];
}

export interface NormalizePhotosOptions {
  /** Höchstens so viele Pixel je Bild nach Drehung (Default 40 MP, `UPLOAD_LIMITS.image.maxPixels`) */
  maxPixels?: number;
  /** Kooperativer Abbruch: geprüft zwischen den Schritten (wirft `WorksheetError("aborted")`). Nur im Prozess, nicht über `WorksheetThread` (dort `CallOptions.signal`). */
  signal?: AbortSignal;
}

export interface NormalizedPhoto {
  /** Gedreht (EXIF angewandt), ohne Metadaten, JPEG Q85, volle Auflösung: das „Original“ für `rectify` */
  jpeg: Uint8Array;
  widthPx: number;
  heightPx: number;
}

export interface NormalizedPhotos {
  /** Bild-PDF, eine Seite je Foto (Seitenbreite 210 mm, Höhe nach Seitenverhältnis) */
  pdf: Uint8Array;
  pages: PageSizeMm[];
  photos: NormalizedPhoto[];
}

export type RasterFormat = "png" | "webp" | "jpeg";

export interface RasterizeOptions {
  /** Entweder dpi (Default 150) oder Zielbreite in Pixeln (hat Vorrang) */
  dpi?: number;
  widthPx?: number;
  /** Default "webp" */
  format?: RasterFormat;
  /** Qualität für webp/jpeg (Default 80) */
  quality?: number;
}

export interface RasterImage {
  bytes: Uint8Array;
  format: RasterFormat;
  widthPx: number;
  heightPx: number;
}

export interface CornerSuggestion {
  corners: Corners;
  /** 0..1; 0 = keine Kontur gefunden, `corners` ist dann das volle Bild */
  confidence: number;
}

export interface RectifyOptions {
  /** Kooperativer Abbruch: geprüft zwischen den Schritten (wirft `WorksheetError("aborted")`). Nur im Prozess, nicht über `WorksheetThread` (dort `CallOptions.signal`). */
  signal?: AbortSignal;
  /** Default "a4"; "auto" übernimmt das Seitenverhältnis der Ecken (Breite 210 mm) */
  target?: "a4" | "a4_landscape" | "auto";
  /** Adaptive Schwelle für den Hintergrund (Scan-Look) */
  scanLook?: boolean;
}

export interface RectifiedImage {
  /** JPEG Q85, 300 dpi, Beleuchtungsausgleich angewandt */
  jpeg: Uint8Array;
  widthPx: number;
  heightPx: number;
  widthMm: number;
  heightMm: number;
}

/** Eine Bildseite für `imagesToPdf` (z. B. nach `rectify`). */
export interface ImagePage {
  jpeg: Uint8Array;
  widthMm: number;
  heightMm: number;
}

export interface AnalyzeOptions {
  /** Kooperativer Abbruch: geprüft zwischen den Schritten (wirft `WorksheetError("aborted")`). Nur im Prozess, nicht über `WorksheetThread` (dort `CallOptions.signal`). */
  signal?: AbortSignal;
  /** Rasterpfad erzwingen/abschalten; Default: Rasterpfad nur ohne Vektorlinien (Scan/Foto) */
  raster?: "auto" | "always" | "never";
  /** Rasterauflösung für den Rasterpfad (Default 200 dpi) */
  dpi?: number;
}

export interface AnalyzeTimings {
  totalMs: number;
  vectorMs: number;
  rasterMs: number;
}

export interface PageAnalysis {
  pageIndex: number;
  size: PageSizeMm;
  /** true, wenn der Vektorpfad Linien/Rechtecke gefunden hat (`WorksheetPageMeta.hasVectorLines`) */
  hasVectorLines: boolean;
  /** Bereits gemergt (IoU > 0,6) und in Lesereihenfolge */
  fields: FieldSuggestion[];
  snap: PageSnap;
  timings: AnalyzeTimings;
}

export type WorksheetErrorCode =
  | "unsupported_type"
  | "heic_unsupported"
  | "pdf_invalid"
  | "pdf_encrypted"
  | "pdf_too_many_pages"
  | "image_invalid"
  | "image_too_large"
  | "page_out_of_range"
  | "aborted";

export class WorksheetError extends Error {
  readonly code: WorksheetErrorCode;
  constructor(code: WorksheetErrorCode, message: string) {
    super(message);
    this.name = "WorksheetError";
    this.code = code;
  }
}

/** Wirft `WorksheetError("aborted")`, wenn das Signal abgebrochen wurde. */
export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new WorksheetError("aborted", "operation aborted");
}
