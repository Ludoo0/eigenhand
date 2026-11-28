/**
 * Normalisierung von PDFs und Fotos (Spec 05 §4, REQ-NFR-022).
 *
 * Das PDF wird nicht "in place" bereinigt, sondern seitenweise in ein neues Dokument kopiert:
 * pdf-lib schreibt sonst auch nicht mehr erreichbare Objekte (JavaScript, EmbeddedFiles) wieder mit.
 */
import { EncryptedPDFError, PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from "pdf-lib";
import sharp from "sharp";
import { closePdf, loadPdf, MM_PER_PT, PT_PER_MM } from "./pdfjs.ts";
import { sniffType } from "./sniff.ts";
import {
  type ImagePage,
  type NormalizedPdf,
  type NormalizedPhoto,
  type NormalizedPhotos,
  type NormalizePhotosOptions,
  type PageSizeMm,
  throwIfAborted,
  WorksheetError,
} from "./types.ts";

const DEFAULT_MAX_PAGES = 20;
const DEFAULT_MAX_PIXELS = 40_000_000;
const MAX_IMAGES = 20;
const PRODUCER = "goodnotes-generator";

/** Annotationstypen, die immer entfernt werden (aktive Inhalte, Formulare, Medien, Anhänge). */
const DROP_SUBTYPES = new Set([
  "Widget",
  "FileAttachment",
  "Screen",
  "Movie",
  "Sound",
  "RichMedia",
  "3D",
]);
/** Aktionen, die ein Link behalten darf. */
const SAFE_ACTIONS = new Set(["GoTo", "URI"]);

function name(dict: PDFDict, key: string): string | undefined {
  return dict.lookupMaybe(PDFName.of(key), PDFName)?.decodeText();
}

function shouldDropAnnotation(annot: PDFDict): boolean {
  const subtype = name(annot, "Subtype");
  if (subtype && DROP_SUBTYPES.has(subtype)) return true;
  if (annot.has(PDFName.of("AA"))) return true;
  const action = annot.lookupMaybe(PDFName.of("A"), PDFDict);
  if (action) {
    const s = name(action, "S");
    if (!s || !SAFE_ACTIONS.has(s)) return true;
    if (action.has(PDFName.of("Next"))) return true;
  }
  return false;
}

/** Entfernt unsichere Annotationen und `/AA` von der Quellseite (vor dem Kopieren). */
function sanitizePage(node: PDFDict): void {
  node.delete(PDFName.of("AA"));
  const annots = node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  if (!annots) return;
  const kept: PDFRef[] = [];
  for (let i = 0; i < annots.size(); i++) {
    const raw = annots.get(i);
    const dict = annots.lookupMaybe(i, PDFDict);
    if (!dict || !(raw instanceof PDFRef) || shouldDropAnnotation(dict)) continue;
    kept.push(raw);
  }
  if (kept.length === 0) node.delete(PDFName.of("Annots"));
  else node.set(PDFName.of("Annots"), node.context.obj(kept));
}

function visibleSizeMm(page: {
  getCropBox(): { width: number; height: number };
  getRotation(): { angle: number };
}): PageSizeMm {
  const box = page.getCropBox();
  const angle = (((Math.round(page.getRotation().angle / 90) * 90) % 360) + 360) % 360;
  const swap = angle === 90 || angle === 270;
  const w = swap ? box.height : box.width;
  const h = swap ? box.width : box.height;
  return { widthMm: w * MM_PER_PT, heightMm: h * MM_PER_PT };
}

export async function normalizePdf(
  bytes: Uint8Array,
  opts: { maxPages?: number } = {},
): Promise<NormalizedPdf> {
  const maxPages = opts.maxPages ?? DEFAULT_MAX_PAGES;
  let src: PDFDocument;
  try {
    src = await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
  } catch (e) {
    if (e instanceof EncryptedPDFError || /encrypt/i.test((e as Error).message))
      throw new WorksheetError("pdf_encrypted", "PDF is encrypted");
    throw new WorksheetError("pdf_invalid", `PDF could not be parsed: ${(e as Error).message}`);
  }
  let count: number;
  try {
    count = src.getPageCount();
  } catch (e) {
    throw new WorksheetError(
      "pdf_invalid",
      `PDF has no readable page tree: ${(e as Error).message}`,
    );
  }
  if (count === 0) throw new WorksheetError("pdf_invalid", "PDF has no pages");
  if (count > maxPages)
    throw new WorksheetError("pdf_too_many_pages", `PDF has ${count} pages (max ${maxPages})`);

  let out: Uint8Array;
  let pages: PageSizeMm[];
  try {
    for (const page of src.getPages()) {
      page.node.normalize();
      sanitizePage(page.node);
    }
    const dst = await PDFDocument.create({ updateMetadata: false });
    const copied = await dst.copyPages(src, src.getPageIndices());
    for (const p of copied) dst.addPage(p);
    dst.setProducer(PRODUCER);
    pages = dst.getPages().map(visibleSizeMm);
    out = await dst.save({ useObjectStreams: false, updateFieldAppearances: false });
  } catch (e) {
    throw new WorksheetError("pdf_invalid", `PDF could not be normalized: ${(e as Error).message}`);
  }

  // Gegenprobe: das bereinigte PDF muss auch mit pdfjs (Analyse/Raster) laden.
  const check = await loadPdf(out);
  await closePdf(check);
  return { pdf: out, pages };
}

export async function normalizePhotos(
  images: readonly Uint8Array[],
  opts: NormalizePhotosOptions = {},
): Promise<NormalizedPhotos> {
  const maxPixels = opts.maxPixels ?? DEFAULT_MAX_PIXELS;
  if (images.length === 0) throw new WorksheetError("image_invalid", "no images given");
  if (images.length > MAX_IMAGES)
    throw new WorksheetError("pdf_too_many_pages", `${images.length} images (max ${MAX_IMAGES})`);
  const photos: NormalizedPhoto[] = [];
  for (const bytes of images) {
    throwIfAborted(opts.signal);
    const type = sniffType(bytes);
    if (type === "heic") throw new WorksheetError("heic_unsupported", "HEIC is not supported");
    if (type !== "jpeg" && type !== "png" && type !== "webp")
      throw new WorksheetError("unsupported_type", "unsupported image type");
    try {
      // Größe vor dem Decodieren prüfen (Drehung um 90° ändert das Produkt nicht).
      const meta = await sharp(bytes, { limitInputPixels: false }).metadata();
      if ((meta.width ?? 0) * (meta.height ?? 0) > maxPixels)
        throw new WorksheetError("image_too_large", `image exceeds ${maxPixels} pixels`);
      const { data, info } = await sharp(bytes, { limitInputPixels: maxPixels })
        .rotate()
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: 85 })
        .toBuffer({ resolveWithObject: true });
      photos.push({ jpeg: new Uint8Array(data), widthPx: info.width, heightPx: info.height });
    } catch (e) {
      if (e instanceof WorksheetError) throw e;
      throw new WorksheetError(
        "image_invalid",
        `image could not be decoded: ${(e as Error).message}`,
      );
    }
  }
  const pages: PageSizeMm[] = photos.map((p) => ({
    widthMm: 210,
    heightMm: (210 * p.heightPx) / p.widthPx,
  }));
  throwIfAborted(opts.signal);
  const pdf = await imagesToPdf(
    photos.map((p, i) => ({
      jpeg: p.jpeg,
      widthMm: (pages[i] as PageSizeMm).widthMm,
      heightMm: (pages[i] as PageSizeMm).heightMm,
    })),
  );
  return { pdf, pages, photos };
}

export async function imagesToPdf(pages: readonly ImagePage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (const p of pages) {
    const img = await doc.embedJpg(p.jpeg);
    const w = p.widthMm * PT_PER_MM;
    const h = p.heightMm * PT_PER_MM;
    const page = doc.addPage([w, h]);
    page.drawImage(img, { x: 0, y: 0, width: w, height: h });
  }
  doc.setProducer(PRODUCER);
  return doc.save({ useObjectStreams: false });
}
