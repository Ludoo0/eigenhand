/** Gemeinsamer pdfjs-Zugang (Legacy-Build, Node/Bun). Intern, nicht Teil der öffentlichen API. */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { type PageSizeMm, WorksheetError } from "./types.ts";

export type { PDFDocumentProxy, PDFPageProxy };
export { pdfjs };

export const PT_PER_MM = 72 / 25.4;
export const MM_PER_PT = 25.4 / 72;

let fontDir: string | undefined;
function standardFontDataUrl(): string {
  if (!fontDir) {
    const pkg = fileURLToPath(import.meta.resolve("pdfjs-dist/package.json"));
    fontDir = `${join(dirname(pkg), "standard_fonts").replaceAll("\\", "/")}/`;
  }
  return fontDir;
}

/** Lädt ein PDF sicher (kein eval, keine Fonts im System, keine Skripte). Kopiert die Bytes (pdfjs übernimmt den Buffer). */
export async function loadPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  try {
    return await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      disableFontFace: true,
      useSystemFonts: false,
      enableXfa: false,
      standardFontDataUrl: standardFontDataUrl(),
      verbosity: 0,
    }).promise;
  } catch (e) {
    const name = (e as { name?: string }).name;
    if (name === "PasswordException") throw new WorksheetError("pdf_encrypted", "PDF is encrypted");
    throw new WorksheetError("pdf_invalid", `PDF could not be parsed: ${(e as Error).message}`);
  }
}

export async function getPage(doc: PDFDocumentProxy, pageIndex: number): Promise<PDFPageProxy> {
  if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= doc.numPages)
    throw new WorksheetError("page_out_of_range", `page ${pageIndex} of ${doc.numPages}`);
  return doc.getPage(pageIndex + 1);
}

/** Sichtbare Seitengröße in mm (Rotation berücksichtigt). */
export function pageSizeMm(page: PDFPageProxy): PageSizeMm {
  const vp = page.getViewport({ scale: 1 });
  return { widthMm: vp.width * MM_PER_PT, heightMm: vp.height * MM_PER_PT };
}

/** Dokument schlie�en und Worker-/Speicherressourcen freigeben. */
export async function closePdf(doc: PDFDocumentProxy): Promise<void> {
  await doc.loadingTask.destroy();
}
