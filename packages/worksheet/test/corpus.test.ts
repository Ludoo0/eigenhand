import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import { closePdf, loadPdf, MM_PER_PT } from "../src/pdfjs.ts";
import {
  buildSyntheticCorpus,
  PHOTO_HEIGHT_PX,
  PHOTO_WIDTH_PX,
  toPhotoVariant,
  toScanVariant,
} from "./helpers/corpus.ts";

describe("synthetischer Korpus", () => {
  test("mindestens sechs A4-Blätter, laden mit pdfjs, Wahrheit innerhalb der Seite", async () => {
    const sheets = await buildSyntheticCorpus();
    expect(sheets.length).toBeGreaterThanOrEqual(6);
    expect(new Set(sheets.map((s) => s.slug)).size).toBe(sheets.length);
    for (const s of sheets) {
      const doc = await loadPdf(s.pdf);
      try {
        expect(doc.numPages).toBe(1);
        const vp = (await doc.getPage(1)).getViewport({ scale: 1 });
        expect(vp.width * MM_PER_PT).toBeCloseTo(210, 1);
        expect(vp.height * MM_PER_PT).toBeCloseTo(297, 1);
      } finally {
        await closePdf(doc);
      }
      expect(s.truth.length).toBeGreaterThan(0);
      for (const t of s.truth) {
        expect(t.rect.x).toBeGreaterThanOrEqual(0);
        expect(t.rect.y).toBeGreaterThanOrEqual(0);
        expect(t.rect.x + t.rect.w).toBeLessThanOrEqual(210);
        expect(t.rect.y + t.rect.h).toBeLessThanOrEqual(297);
        expect(t.rect.w).toBeGreaterThan(0);
        expect(t.rect.h).toBeGreaterThan(0);
      }
    }
    const kinds = new Set<string>(sheets.flatMap((s) => s.truth.map((t) => t.kind)));
    for (const k of ["line", "box", "gap", "grid_area", "free"]) expect(kinds.has(k)).toBe(true);
  });

  test("deterministisch", async () => {
    const a = await buildSyntheticCorpus();
    const b = await buildSyntheticCorpus();
    expect(Buffer.from(a[0]?.pdf ?? []).equals(Buffer.from(b[0]?.pdf ?? []))).toBe(true);
    expect(a.map((s) => s.truth)).toEqual(b.map((s) => s.truth));
  });

  test("Scan-Variante: Bild-PDF in A4, Wahrheit mitgedreht, deterministisch", async () => {
    const [sheet] = await buildSyntheticCorpus();
    if (!sheet) throw new Error("no sheet");
    const scan = await toScanVariant(sheet, { seed: 1, rotationDeg: 1, dpi: 100 });
    expect(scan.slug).toBe(`${sheet.slug}-scan`);
    expect(scan.truth).toHaveLength(sheet.truth.length);
    expect(scan.pageSizeMm).toEqual(sheet.pageSizeMm);
    const doc = await loadPdf(scan.pdf);
    try {
      expect(doc.numPages).toBe(1);
      const vp = (await doc.getPage(1)).getViewport({ scale: 1 });
      expect(vp.width * MM_PER_PT).toBeCloseTo(210, 1);
      expect(vp.height * MM_PER_PT).toBeCloseTo(297, 1);
    } finally {
      await closePdf(doc);
    }
    // Verschiebung höchstens ca. 3 mm
    for (const [i, t] of scan.truth.entries()) {
      const o = sheet.truth[i];
      expect(Math.abs(t.rect.x - (o?.rect.x ?? 0))).toBeLessThan(3.5);
      expect(Math.abs(t.rect.y - (o?.rect.y ?? 0))).toBeLessThan(3.5);
      expect(t.rect.w).toBe(o?.rect.w ?? -1);
    }
    const again = await toScanVariant(sheet, { seed: 1, rotationDeg: 1, dpi: 100 });
    expect(Buffer.from(again.pdf).equals(Buffer.from(scan.pdf))).toBe(true);
  });

  test("Foto-Variante: 3024x4032 JPEG, Ecken normiert und schief", async () => {
    const [sheet] = await buildSyntheticCorpus();
    if (!sheet) throw new Error("no sheet");
    const photo = await toPhotoVariant(sheet, { seed: 3 });
    const meta = await sharp(photo.jpeg).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(PHOTO_WIDTH_PX);
    expect(meta.height).toBe(PHOTO_HEIGHT_PX);
    expect(photo.corners).toHaveLength(4);
    for (const c of photo.corners) {
      expect(c.x).toBeGreaterThan(0);
      expect(c.x).toBeLessThan(1);
      expect(c.y).toBeGreaterThan(0);
      expect(c.y).toBeLessThan(1);
    }
    const [tl, tr, br, bl] = photo.corners;
    expect(tl.x).toBeLessThan(tr.x);
    expect(tl.y).toBeLessThan(bl.y);
    expect(bl.x).toBeLessThan(br.x);
    expect(tr.y).not.toBe(tl.y);
    expect(photo.sheet.truth).toEqual(sheet.truth);
    const px = async (x: number, y: number): Promise<number> => {
      const { data } = await sharp(photo.jpeg)
        .extract({ left: x, top: y, width: 8, height: 8 })
        .greyscale()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return data[0] ?? 0;
    };
    expect(await px(1500, 2000)).toBeGreaterThan(await px(60, 60));
  }, 60_000);
});
