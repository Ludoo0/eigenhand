/**
 * Vorbereitung des Arbeitsblatt-Uploads im Browser (REQ-PAP-010/011, ADR-0018): Grenzen vorab prüfen,
 * HEIC/HEIF in JPEG umwandeln. DOM-frei testbar: Decoder und Encoder sind injizierbar.
 */
import { UPLOAD_LIMITS } from "@gng/api-contract";

const MB = 1024 * 1024;
export const fmtMb = (bytes: number): string => `${(bytes / MB).toFixed(1).replace(".", ",")} MB`;

export type FileKind = "pdf" | "image" | "heic" | "unknown";

export interface FileLike {
  name: string;
  type: string;
  size: number;
}

const ext = (name: string): string => name.slice(name.lastIndexOf(".") + 1).toLowerCase();

/** Art der Datei nach MIME-Typ und Endung (die endgültige Prüfung macht der Server per Magic Bytes). */
export function classifyFile(f: Pick<FileLike, "name" | "type">): FileKind {
  const type = f.type.toLowerCase();
  const e = ext(f.name);
  if (type === "application/pdf" || e === "pdf") return "pdf";
  if (type === "image/heic" || type === "image/heif" || e === "heic" || e === "heif") return "heic";
  if ((UPLOAD_LIMITS.image.clientMime as readonly string[]).includes(type)) return "image";
  if (["jpg", "jpeg", "png", "webp"].includes(e)) return "image";
  return "unknown";
}

/** ftyp-Marke am Dateianfang (ISO-BMFF): HEIC/HEIF auch bei falschem MIME-Typ erkennen. */
export function isHeicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const s = (a: number, b: number) => String.fromCharCode(...bytes.slice(a, b));
  if (s(4, 8) !== "ftyp") return false;
  return (UPLOAD_LIMITS.image.heicBrands as readonly string[]).includes(s(8, 12));
}

export interface UploadIssue {
  code:
    | "empty"
    | "unsupported_type"
    | "pdf_mixed"
    | "too_many_pdfs"
    | "too_many_files"
    | "pdf_too_large"
    | "image_too_large"
    | "total_too_large";
  message: string;
  /** Betroffene Datei (Name), falls zuordenbar */
  file?: string;
}

/** Vorabprüfung der Auswahl gegen `UPLOAD_LIMITS` (der Server prüft erneut: 413/415/422). */
export function validateSelection(files: readonly FileLike[]): UploadIssue[] {
  const issues: UploadIssue[] = [];
  if (files.length === 0) return [{ code: "empty", message: "Wähle mindestens eine Datei aus." }];
  const kinds = files.map((f) => classifyFile(f));
  for (const [i, f] of files.entries()) {
    if (kinds[i] === "unknown")
      issues.push({
        code: "unsupported_type",
        file: f.name,
        message: `„${f.name}“ kann nicht verwendet werden. Erlaubt sind PDF, JPEG, PNG, WebP und HEIC.`,
      });
  }
  const pdfs = files.filter((_, i) => kinds[i] === "pdf");
  const images = files.filter((_, i) => kinds[i] === "image" || kinds[i] === "heic");
  if (pdfs.length > 1)
    issues.push({ code: "too_many_pdfs", message: "Wähle nur ein PDF pro Arbeitsblatt." });
  if (pdfs.length > 0 && images.length > 0)
    issues.push({
      code: "pdf_mixed",
      message: "PDF und Fotos lassen sich nicht mischen. Wähle entweder ein PDF oder Fotos.",
    });
  for (const f of pdfs)
    if (f.size > UPLOAD_LIMITS.pdf.maxBytes)
      issues.push({
        code: "pdf_too_large",
        file: f.name,
        message: `Das PDF ist zu groß (${fmtMb(f.size)}). Erlaubt sind ${fmtMb(UPLOAD_LIMITS.pdf.maxBytes)}.`,
      });
  if (images.length > UPLOAD_LIMITS.maxImagesPerUpload)
    issues.push({
      code: "too_many_files",
      message: `Zu viele Fotos (${images.length}). Erlaubt sind höchstens ${UPLOAD_LIMITS.maxImagesPerUpload}.`,
    });
  for (const f of images)
    if (f.size > UPLOAD_LIMITS.image.maxBytes)
      issues.push({
        code: "image_too_large",
        file: f.name,
        message: `„${f.name}“ ist zu groß (${fmtMb(f.size)}). Erlaubt sind ${fmtMb(UPLOAD_LIMITS.image.maxBytes)} pro Foto.`,
      });
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > UPLOAD_LIMITS.maxTotalBytes)
    issues.push({
      code: "total_too_large",
      message: `Alle Dateien zusammen sind zu groß (${fmtMb(total)}). Erlaubt sind ${fmtMb(UPLOAD_LIMITS.maxTotalBytes)}.`,
    });
  return issues;
}

/** Fehler bei der Aufbereitung (die Meldung ist direkt anzeigbar). */
export class UploadPrepError extends Error {
  constructor(
    message: string,
    readonly code: "heic_failed" | "too_many_pixels" | "image_too_large",
  ) {
    super(message);
    this.name = "UploadPrepError";
  }
}

export interface DecodedImage {
  width: number;
  height: number;
  close(): void;
}

export interface ImageDeps {
  decode(blob: Blob): Promise<DecodedImage>;
  /** Zeichnet das dekodierte Bild und liefert JPEG (null, wenn der Browser nicht kodieren kann) */
  encodeJpeg(image: DecodedImage, quality: number): Promise<Blob | null>;
}

export const browserImageDeps: ImageDeps = {
  decode: (blob) => createImageBitmap(blob),
  async encodeJpeg(image, quality) {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(image as unknown as ImageBitmap, 0, 0);
    return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  },
};

export const jpegName = (name: string): string =>
  `${name.replace(/\.[^./\\]+$/, "") || "foto"}.jpg`;

export const HEIC_FAILED_MESSAGE =
  "Dieses Foto (HEIC) kann dein Browser nicht umwandeln. Stelle die Kamera auf „Maximale Kompatibilität“ (Einstellungen > Kamera > Formate) oder wähle ein JPEG.";

const checkPixels = (img: DecodedImage, name: string): void => {
  if (img.width * img.height > UPLOAD_LIMITS.image.maxPixels)
    throw new UploadPrepError(
      `„${name}“ hat zu viele Pixel (mehr als ${UPLOAD_LIMITS.image.maxPixels / 1_000_000} Megapixel).`,
      "too_many_pixels",
    );
};

/** HEIC → JPEG (Qualität 0,9). Fehler ergeben eine verständliche Meldung. */
export async function convertHeicToJpeg(
  file: File,
  deps: ImageDeps = browserImageDeps,
): Promise<File> {
  let img: DecodedImage;
  try {
    img = await deps.decode(file);
  } catch {
    throw new UploadPrepError(HEIC_FAILED_MESSAGE, "heic_failed");
  }
  try {
    checkPixels(img, file.name);
    const blob = await deps.encodeJpeg(img, 0.9);
    if (!blob) throw new UploadPrepError(HEIC_FAILED_MESSAGE, "heic_failed");
    if (blob.size > UPLOAD_LIMITS.image.maxBytes)
      throw new UploadPrepError(
        `„${file.name}“ ist nach der Umwandlung zu groß (${fmtMb(blob.size)}).`,
        "image_too_large",
      );
    return new File([blob], jpegName(file.name), {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch (e) {
    if (e instanceof UploadPrepError) throw e;
    throw new UploadPrepError(HEIC_FAILED_MESSAGE, "heic_failed");
  } finally {
    img.close();
  }
}

/** Ist die Datei HEIC? Per MIME/Endung, bei Bildern zusätzlich per Magic Bytes. */
export async function needsHeicConversion(file: File): Promise<boolean> {
  const kind = classifyFile(file);
  if (kind === "heic") return true;
  if (kind !== "image") return false;
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    return isHeicBytes(head);
  } catch {
    return false;
  }
}

/**
 * Bereitet die Auswahl für den Upload auf: HEIC wird umgewandelt, bei übrigen Bildern wird die Pixelgrenze
 * geprüft (Dekodierfehler werden ignoriert, der Server entscheidet). `onProgress(done, total)` je Datei.
 */
export async function prepareFiles(
  files: readonly File[],
  deps: ImageDeps = browserImageDeps,
  onProgress?: (done: number, total: number) => void,
): Promise<File[]> {
  const out: File[] = [];
  let done = 0;
  for (const f of files) {
    if (await needsHeicConversion(f)) out.push(await convertHeicToJpeg(f, deps));
    else {
      if (classifyFile(f) === "image") {
        let img: DecodedImage | null = null;
        try {
          img = await deps.decode(f);
        } catch {
          img = null;
        }
        if (img) {
          try {
            checkPixels(img, f.name);
          } finally {
            img.close();
          }
        }
      }
      out.push(f);
    }
    onProgress?.(++done, files.length);
  }
  return out;
}
