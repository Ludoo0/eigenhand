import { describe, expect, test } from "bun:test";
import { PDFDocument, rgb } from "pdf-lib";
import sharp from "sharp";
import { rasterizePage } from "../src/rasterize.ts";
import { sniffType } from "../src/sniff.ts";
import { WorksheetError } from "../src/types.ts";

async function a4Pdf(pages = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([595.276, 841.89]);
    p.drawRectangle({ x: 100, y: 100, width: 200, height: 100, color: rgb(0, 0, 0) });
  }
  return doc.save();
}

async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (e) {
    return e instanceof WorksheetError ? e.code : `other:${(e as Error).message}`;
  }
  return undefined;
}

describe("rasterizePage", () => {
  test("Default: webp, 150 dpi", async () => {
    const r = await rasterizePage(await a4Pdf(), 0);
    expect(r.format).toBe("webp");
    expect(sniffType(r.bytes)).toBe("webp");
    expect(r.widthPx).toBe(Math.round((595.276 * 150) / 72));
    const meta = await sharp(r.bytes).metadata();
    expect(meta.width).toBe(r.widthPx);
    expect(meta.height).toBe(r.heightPx);
  });

  test("png mit dpi, Seite enthält schwarzes Rechteck", async () => {
    const r = await rasterizePage(await a4Pdf(), 0, { dpi: 100, format: "png" });
    expect(sniffType(r.bytes)).toBe("png");
    expect(r.widthPx).toBe(Math.round((595.276 * 100) / 72));
    const { data, info } = await sharp(r.bytes)
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let dark = 0;
    for (const v of data) if (v < 50) dark++;
    // Rechteck 200 x 100 pt bei 100 dpi: ca. 278 x 139 px
    expect(dark).toBeGreaterThan(30_000);
    expect(dark).toBeLessThan(info.width * info.height * 0.2);
  });

  test("widthPx hat Vorrang vor dpi", async () => {
    const r = await rasterizePage(await a4Pdf(), 0, { widthPx: 400, dpi: 300, format: "jpeg" });
    expect(sniffType(r.bytes)).toBe("jpeg");
    expect(r.widthPx).toBe(400);
    expect(r.heightPx).toBe(Math.round((400 * 841.89) / 595.276));
  });

  test("zweite Seite adressierbar, außerhalb ⇒ page_out_of_range", async () => {
    const pdf = await a4Pdf(2);
    expect((await rasterizePage(pdf, 1, { dpi: 50 })).widthPx).toBeGreaterThan(0);
    expect(await codeOf(rasterizePage(pdf, 2))).toBe("page_out_of_range");
    expect(await codeOf(rasterizePage(pdf, -1))).toBe("page_out_of_range");
  });

  test("kaputtes PDF ⇒ pdf_invalid", async () => {
    expect(await codeOf(rasterizePage(new TextEncoder().encode("%PDF-1.4\nnonsense"), 0))).toBe(
      "pdf_invalid",
    );
  });
});
