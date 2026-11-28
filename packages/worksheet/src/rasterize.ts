/** Rasterung von PDF-Seiten über pdfjs + @napi-rs/canvas (Worker). */
import sharp from "sharp";
import { closePdf, getPage, loadPdf, type PDFDocumentProxy, type PDFPageProxy } from "./pdfjs.ts";
import type { RasterImage, RasterizeOptions } from "./types.ts";

/** Graustufenbild, 1 Byte je Pixel, zeilenweise. */
export interface GrayImage {
  data: Uint8Array;
  width: number;
  height: number;
}

interface CanvasLike {
  width: number;
  height: number;
}
interface FactoryLike {
  create(
    w: number,
    h: number,
  ): {
    canvas: CanvasLike;
    context: {
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    };
  };
  destroy?(c: unknown): void;
}

const MAX_SIDE_PX = 8192;

/** Rendert eine Seite als RGBA (weißer Hintergrund). `scale` = Pixel je PDF-Punkt. */
export async function renderPageRgba(
  doc: PDFDocumentProxy,
  page: PDFPageProxy,
  scale: number,
): Promise<{ data: Uint8Array; width: number; height: number }> {
  const vp0 = page.getViewport({ scale: 1 });
  const s = Math.min(scale, MAX_SIDE_PX / Math.max(vp0.width, vp0.height));
  const vp = page.getViewport({ scale: s });
  const width = Math.max(1, Math.round(vp.width));
  const height = Math.max(1, Math.round(vp.height));
  const factory = (doc as unknown as { canvasFactory: FactoryLike }).canvasFactory;
  const cc = factory.create(width, height);
  const ctx = cc.context as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  await page.render({
    canvasContext: ctx,
    canvas: cc.canvas as unknown as HTMLCanvasElement,
    viewport: vp,
    background: "#ffffff",
  }).promise;
  const img = cc.context.getImageData(0, 0, width, height);
  const data = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength).slice();
  factory.destroy?.(cc);
  return { data, width, height };
}

/** Rendert eine Seite als Graustufen bei `dpi`. */
export async function renderPageGray(
  doc: PDFDocumentProxy,
  page: PDFPageProxy,
  dpi: number,
): Promise<GrayImage> {
  const rgba = await renderPageRgba(doc, page, dpi / 72);
  const n = rgba.width * rgba.height;
  const data = new Uint8Array(n);
  const d = rgba.data;
  for (let i = 0, j = 0; i < n; i++, j += 4)
    data[i] = ((d[j] as number) * 77 + (d[j + 1] as number) * 150 + (d[j + 2] as number) * 29) >> 8;
  return { data, width: rgba.width, height: rgba.height };
}

/** Eine PDF-Seite rastern (Vorschau/Seitenbild, Default WebP 150 dpi). */
export async function rasterizePage(
  pdf: Uint8Array,
  pageIndex: number,
  opts: RasterizeOptions = {},
): Promise<RasterImage> {
  const doc = await loadPdf(pdf);
  try {
    const page = await getPage(doc, pageIndex);
    const vp = page.getViewport({ scale: 1 });
    const scale = opts.widthPx ? opts.widthPx / vp.width : (opts.dpi ?? 150) / 72;
    const rgba = await renderPageRgba(doc, page, scale);
    const format = opts.format ?? "webp";
    const quality = opts.quality ?? 80;
    let img = sharp(rgba.data, {
      raw: { width: rgba.width, height: rgba.height, channels: 4 },
    }).removeAlpha();
    img =
      format === "png"
        ? img.png()
        : format === "jpeg"
          ? img.jpeg({ quality })
          : img.webp({ quality });
    const bytes = new Uint8Array(await img.toBuffer());
    return { bytes, format, widthPx: rgba.width, heightPx: rgba.height };
  } finally {
    await closePdf(doc);
  }
}
