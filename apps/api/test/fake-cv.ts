/**
 * Attrappe für `@gng/worksheet` (Tests ohne opencv/pdfjs): deterministische Seiten, Felder und Ecken.
 * Das „Arbeitsblatt“ ist ein echtes Papier-PDF (`@gng/paper`), damit der Export es als Hintergrund lädt.
 */
import { renderPaperPdf } from "@gng/paper";
import type { WorksheetCv } from "../../worker/src/worksheet/cv.ts";

export const samplePdf = (w = 210, h = 297) =>
  renderPaperPdf({ kind: "ruled", lineatur: "adult", marginMm: 0 }, { widthMm: w, heightMm: h });

export const FAKE_FIELDS = [
  { kind: "line", rect: { x: 20, y: 40, w: 120, h: 8 }, linePitchMm: null, confidence: 0.9 },
  { kind: "box", rect: { x: 20, y: 60, w: 6, h: 6 }, linePitchMm: null, confidence: 0.8 },
  { kind: "free", rect: { x: 20, y: 90, w: 150, h: 60 }, linePitchMm: 8, confidence: 0.4 },
] as const;

export interface FakeCvOptions {
  /** Anzahl Seiten, die `normalizePdf` meldet */
  pages?: number;
  /** analyzePage wirft (Fehlerfall) */
  failAnalyze?: boolean;
  /** analyzePage hängt (Timeout-Test) */
  hangAnalyze?: boolean;
}

export function createFakeCv(opts: FakeCvOptions = {}): WorksheetCv & { calls: string[] } {
  const calls: string[] = [];
  const pages = opts.pages ?? 1;
  return {
    calls,
    init: async () => {
      calls.push("init");
    },
    normalizePdf: async (bytes) => {
      calls.push("normalizePdf");
      return {
        pdf: bytes,
        pages: Array.from({ length: pages }, () => ({ widthMm: 210, heightMm: 297 })),
      };
    },
    normalizePhotos: async (images) => {
      calls.push("normalizePhotos");
      return {
        pdf: await samplePdf(),
        pages: images.map(() => ({ widthMm: 210, heightMm: 297 })),
        photos: images.map((b) => ({ jpeg: b, widthPx: 100, heightPx: 140 })),
      };
    },
    imagesToPdf: async () => {
      calls.push("imagesToPdf");
      return samplePdf();
    },
    rasterizePage: async (_pdf, i, o) => {
      calls.push(`raster:${i}:${o?.widthPx}`);
      return {
        bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, i, o?.widthPx ? o.widthPx % 251 : 0]),
        format: "webp",
        widthPx: o?.widthPx ?? 1024,
        heightPx: 1448,
      };
    },
    suggestCorners: async () => ({
      corners: [
        { x: 0.05, y: 0.05 },
        { x: 0.95, y: 0.05 },
        { x: 0.95, y: 0.95 },
        { x: 0.05, y: 0.95 },
      ],
      confidence: 0.7,
    }),
    rectify: async () => {
      calls.push("rectify");
      return {
        jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
        widthPx: 2480,
        heightPx: 3508,
        widthMm: 210,
        heightMm: 297,
      };
    },
    analyzePage: async (_pdf, i) => {
      calls.push(`analyze:${i}`);
      if (opts.failAnalyze)
        throw Object.assign(new Error("kaputt"), { name: "WorksheetError", code: "pdf_invalid" });
      if (opts.hangAnalyze) await new Promise(() => {});
      return {
        pageIndex: i,
        size: { widthMm: 210, heightMm: 297 },
        hasVectorLines: true,
        fields: FAKE_FIELDS.map((f) => ({ ...f, pageIndex: i, source: "vector" as const })),
        snap: { lines: [{ y: 48, x1: 20, x2: 140 }], boxes: [{ x: 20, y: 60, w: 6, h: 6 }] },
        timings: { totalMs: 1, vectorMs: 1, rasterMs: 0 },
      };
    },
  };
}
