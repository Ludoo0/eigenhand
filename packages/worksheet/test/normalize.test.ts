import { describe, expect, test } from "bun:test";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
} from "pdf-lib";
import sharp from "sharp";
import { imagesToPdf, normalizePdf, normalizePhotos } from "../src/normalize.ts";
import { closePdf, loadPdf } from "../src/pdfjs.ts";
import { sniffType } from "../src/sniff.ts";
import { WorksheetError } from "../src/types.ts";

const latin1 = (b: Uint8Array): string => new TextDecoder("latin1").decode(b);

async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (e) {
    return e instanceof WorksheetError ? e.code : `other:${(e as Error).message}`;
  }
  return undefined;
}

async function evilPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("SECRETTITLE");
  doc.setAuthor("SECRETAUTHOR");
  const page = doc.addPage([595, 842]);
  page.drawText("Hallo", { x: 50, y: 700 });
  const ctx = doc.context;
  const js = ctx.register(ctx.obj({ S: "JavaScript", JS: PDFString.of("app.alert(1)") }));
  doc.catalog.set(PDFName.of("OpenAction"), js);
  doc.catalog.set(PDFName.of("AA"), ctx.obj({ WC: js }));
  doc.catalog.set(
    PDFName.of("Names"),
    ctx.obj({ JavaScript: ctx.obj({ Names: [PDFHexString.fromText("x"), js] }) }),
  );
  const xmp = ctx.register(
    PDFRawStream.of(
      ctx.obj({ Type: "Metadata", Subtype: "XML" }),
      new TextEncoder().encode("<x:xmpmeta>SECRETXMP</x:xmpmeta>"),
    ),
  );
  doc.catalog.set(PDFName.of("Metadata"), xmp);
  await doc.attach(new TextEncoder().encode("secret attachment"), "a.txt", {
    mimeType: "text/plain",
  });
  const form = doc.getForm();
  const field = form.createTextField("f1");
  field.addToPage(page, { x: 50, y: 600, width: 100, height: 20 });
  const jsLink = ctx.register(
    ctx.obj({ Type: "Annot", Subtype: "Link", Rect: [10, 10, 50, 50], A: js }),
  );
  const uriLink = ctx.register(
    ctx.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [60, 10, 100, 50],
      A: ctx.obj({ S: "URI", URI: PDFString.of("https://example.org/") }),
    }),
  );
  const annots = page.node.lookup(PDFName.of("Annots"), PDFArray);
  annots.push(jsLink);
  annots.push(uriLink);
  page.node.set(PDFName.of("AA"), ctx.obj({ O: js }));
  return doc.save({ useObjectStreams: false });
}

describe("normalizePdf", () => {
  test("Vorbedingung: das Test-PDF enthält die gefährlichen Teile", async () => {
    const s = latin1(await evilPdf());
    for (const k of ["/JavaScript", "/OpenAction", "/EmbeddedFile", "/AcroForm", "/Widget"])
      expect(s).toContain(k);
  });

  test("entfernt JavaScript, OpenAction, AcroForm, Anhänge, Metadaten", async () => {
    const { pdf, pages } = await normalizePdf(await evilPdf());
    const s = latin1(pdf);
    for (const k of [
      "/JavaScript",
      "/JS",
      "/OpenAction",
      "/AA",
      "/EmbeddedFile",
      "/AcroForm",
      "/Widget",
      "/Names",
      "/XFA",
      "/Metadata",
      "SECRETTITLE",
      "SECRETAUTHOR",
      "SECRETXMP",
      "app.alert",
      "secret attachment",
    ])
      expect(s).not.toContain(k);
    expect(pages).toHaveLength(1);
    expect(pages[0]?.widthMm).toBeCloseTo((595 * 25.4) / 72, 2);
    expect(pages[0]?.heightMm).toBeCloseTo((842 * 25.4) / 72, 2);
    const doc = await loadPdf(pdf);
    try {
      expect(doc.numPages).toBe(1);
      const text = await (await doc.getPage(1)).getTextContent();
      expect(text.items.map((i) => ("str" in i ? i.str : "")).join("")).toContain("Hallo");
    } finally {
      await closePdf(doc);
    }
  });

  test("Producer gesetzt, sonst keine Info-Felder", async () => {
    const { pdf } = await normalizePdf(await evilPdf());
    const doc = await PDFDocument.load(pdf, { updateMetadata: false });
    expect(doc.getProducer()).toBe("goodnotes-generator");
    expect(doc.getTitle()).toBeUndefined();
    expect(doc.getAuthor()).toBeUndefined();
  });

  test("Widgets und JS-Links sind weg, URI-Links dürfen bleiben", async () => {
    const { pdf } = await normalizePdf(await evilPdf());
    const doc = await PDFDocument.load(pdf, { updateMetadata: false });
    const annots = doc.getPage(0).node.lookupMaybe(PDFName.of("Annots"), PDFArray);
    const subtypes: string[] = [];
    const actions: string[] = [];
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const d = annots?.lookup(i, PDFDict);
      subtypes.push(d?.lookup(PDFName.of("Subtype"), PDFName).decodeText() ?? "");
      const a = d?.lookupMaybe(PDFName.of("A"), PDFDict);
      if (a) actions.push(a.lookup(PDFName.of("S"), PDFName).decodeText());
    }
    expect(subtypes).not.toContain("Widget");
    expect(actions).not.toContain("JavaScript");
  });

  test("Seitenmaße: CropBox und /Rotate berücksichtigt", async () => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([600, 800]);
    p.setCropBox(0, 0, 300, 100);
    p.node.set(PDFName.of("Rotate"), doc.context.obj(90));
    const { pages } = await normalizePdf(await doc.save());
    expect(pages[0]?.widthMm).toBeCloseTo((100 * 25.4) / 72, 2);
    expect(pages[0]?.heightMm).toBeCloseTo((300 * 25.4) / 72, 2);
  });

  test("Seitenzahl-Grenze", async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 4; i++) doc.addPage([200, 200]);
    const bytes = await doc.save();
    expect(await codeOf(normalizePdf(bytes, { maxPages: 3 }))).toBe("pdf_too_many_pages");
    expect((await normalizePdf(bytes, { maxPages: 4 })).pages).toHaveLength(4);
    expect(await codeOf(normalizePdf(bytes))).toBeUndefined();
  });

  test("verschlüsselt ⇒ pdf_encrypted", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const enc = doc.context.register(
      doc.context.obj({
        Filter: "Standard",
        V: 1,
        R: 2,
        O: PDFString.of("a".repeat(32)),
        U: PDFString.of("b".repeat(32)),
        P: -4,
      }),
    );
    doc.context.trailerInfo.Encrypt = enc;
    const bytes = await doc.save({ useObjectStreams: false });
    expect(await codeOf(normalizePdf(bytes))).toBe("pdf_encrypted");
  });

  test("kaputt ⇒ pdf_invalid", async () => {
    const junk = new Uint8Array(2000);
    let seed = 7;
    for (let i = 0; i < junk.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      junk[i] = seed & 0xff;
    }
    junk.set(new TextEncoder().encode("%PDF-1.7\n"), 0);
    expect(await codeOf(normalizePdf(junk))).toBe("pdf_invalid");
    expect(await codeOf(normalizePdf(new Uint8Array(0)))).toBe("pdf_invalid");
  });
});

async function testJpeg(
  w: number,
  h: number,
  opts: { orientation?: number; exif?: boolean } = {},
): Promise<Uint8Array> {
  let img = sharp({
    create: { width: w, height: h, channels: 3, background: { r: 200, g: 30, b: 30 } },
  }).jpeg();
  if (opts.exif) {
    img = img.withMetadata({
      orientation: opts.orientation ?? 1,
      exif: {
        IFD0: { Make: "SecretCam", Artist: "SecretPerson" },
        IFD3: { GPSLatitudeRef: "N", GPSLongitudeRef: "E" },
      },
    });
  }
  return new Uint8Array(await img.toBuffer());
}

async function tinyPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  return doc.save();
}

describe("normalizePhotos", () => {
  test("EXIF-Orientierung 6 wird angewandt, Metadaten sind weg", async () => {
    const src = await testJpeg(40, 20, { orientation: 6, exif: true });
    const srcMeta = await sharp(src).metadata();
    expect(srcMeta.exif).toBeDefined();
    expect(srcMeta.orientation).toBe(6);
    const res = await normalizePhotos([src]);
    const photo = res.photos[0];
    expect(photo?.widthPx).toBe(20);
    expect(photo?.heightPx).toBe(40);
    expect(sniffType(photo?.jpeg ?? new Uint8Array())).toBe("jpeg");
    const meta = await sharp(photo?.jpeg).metadata();
    expect(meta.width).toBe(20);
    expect(meta.height).toBe(40);
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(latin1(photo?.jpeg ?? new Uint8Array())).not.toContain("SecretCam");
  });

  test("Bild-PDF: Seitenbreite 210 mm, Höhe nach Seitenverhältnis", async () => {
    const res = await normalizePhotos([await testJpeg(30, 40), await testJpeg(40, 30)]);
    expect(res.pages[0]?.widthMm).toBe(210);
    expect(res.pages[0]?.heightMm).toBeCloseTo(280, 6);
    expect(res.pages[1]?.heightMm).toBeCloseTo(157.5, 6);
    const doc = await loadPdf(res.pdf);
    try {
      expect(doc.numPages).toBe(2);
    } finally {
      await closePdf(doc);
    }
    const { pages } = await normalizePdf(res.pdf);
    expect(pages[0]?.widthMm).toBeCloseTo(210, 1);
    expect(pages[0]?.heightMm).toBeCloseTo(280, 1);
  });

  test("PNG mit Alpha wird auf Weiß geflattet", async () => {
    const png = await sharp({
      create: { width: 16, height: 16, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
    const res = await normalizePhotos([new Uint8Array(png)]);
    const { data, info } = await sharp(res.photos[0]?.jpeg)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(3);
    expect(data[0]).toBeGreaterThan(240);
    expect(data[1]).toBeGreaterThan(240);
    expect(data[2]).toBeGreaterThan(240);
  });

  test("WebP wird akzeptiert", async () => {
    const webp = await sharp({
      create: { width: 12, height: 8, channels: 3, background: "#336699" },
    })
      .webp()
      .toBuffer();
    const res = await normalizePhotos([new Uint8Array(webp)]);
    expect(res.photos[0]?.widthPx).toBe(12);
  });

  test("HEIC ⇒ heic_unsupported, Unbekanntes ⇒ unsupported_type", async () => {
    const heic = new Uint8Array(24);
    new DataView(heic.buffer).setUint32(0, 24);
    heic.set(new TextEncoder().encode("ftypheic"), 4);
    expect(await codeOf(normalizePhotos([heic]))).toBe("heic_unsupported");
    expect(await codeOf(normalizePhotos([new TextEncoder().encode("GIF89a....")]))).toBe(
      "unsupported_type",
    );
    expect(await codeOf(normalizePhotos([await tinyPdf()]))).toBe("unsupported_type");
  });

  test("maxPixels ⇒ image_too_large", async () => {
    const img = await testJpeg(100, 100);
    expect(await codeOf(normalizePhotos([img], { maxPixels: 5000 }))).toBe("image_too_large");
    expect(await codeOf(normalizePhotos([img], { maxPixels: 10_000 }))).toBeUndefined();
  });

  test("kaputte Bilddaten ⇒ image_invalid", async () => {
    const bad = new Uint8Array(500).fill(0x41);
    bad.set([0xff, 0xd8, 0xff, 0xe0], 0);
    expect(await codeOf(normalizePhotos([bad]))).toBe("image_invalid");
  });

  test("mehr als 20 Bilder ⇒ pdf_too_many_pages, keine Bilder ⇒ image_invalid", async () => {
    const img = await testJpeg(8, 8);
    expect(await codeOf(normalizePhotos(Array.from({ length: 21 }, () => img)))).toBe(
      "pdf_too_many_pages",
    );
    expect(await codeOf(normalizePhotos([]))).toBe("image_invalid");
  });
});

describe("imagesToPdf", () => {
  test("Seitengröße in pt = mm × 72/25,4, Producer, deterministisch", async () => {
    const jpeg = await testJpeg(20, 28);
    const input = [{ jpeg, widthMm: 210, heightMm: 297 }];
    const a = await imagesToPdf(input);
    const b = await imagesToPdf(input);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const doc = await PDFDocument.load(a, { updateMetadata: false });
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo((210 * 72) / 25.4, 6);
    expect(height).toBeCloseTo((297 * 72) / 25.4, 6);
    expect(doc.getProducer()).toBe("goodnotes-generator");
    expect(doc.getCreationDate()).toBeUndefined();
    expect(doc.getTitle()).toBeUndefined();
  });
});
