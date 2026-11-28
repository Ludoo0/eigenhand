import { describe, expect, test } from "bun:test";
import { UPLOAD_LIMITS } from "@gng/api-contract";
import {
  classifyFile,
  convertHeicToJpeg,
  type DecodedImage,
  HEIC_FAILED_MESSAGE,
  type ImageDeps,
  isHeicBytes,
  jpegName,
  needsHeicConversion,
  prepareFiles,
  UploadPrepError,
  validateSelection,
} from "./upload-prep.ts";

const f = (name: string, type: string, size = 1000) => ({ name, type, size });
const MB = 1024 * 1024;

const mockDeps = (
  over: {
    width?: number;
    height?: number;
    decode?: ImageDeps["decode"];
    encodeJpeg?: ImageDeps["encodeJpeg"];
  } = {},
) => {
  const closed: number[] = [];
  const deps: ImageDeps = {
    decode:
      over.decode ??
      (async () =>
        ({
          width: over.width ?? 4000,
          height: over.height ?? 3000,
          close: () => closed.push(1),
        }) as DecodedImage),
    encodeJpeg:
      over.encodeJpeg ?? (async () => new Blob([new Uint8Array(2000)], { type: "image/jpeg" })),
  };
  return { deps, closed };
};

const failingDecode: ImageDeps["decode"] = async () => {
  throw new Error("nope");
};

describe("Dateiart und HEIC-Erkennung", () => {
  test("classifyFile nach MIME und Endung", () => {
    expect(classifyFile(f("a.pdf", "application/pdf"))).toBe("pdf");
    expect(classifyFile(f("a.PDF", ""))).toBe("pdf");
    expect(classifyFile(f("a.jpg", "image/jpeg"))).toBe("image");
    expect(classifyFile(f("IMG_1.HEIC", ""))).toBe("heic");
    expect(classifyFile(f("a", "image/heif"))).toBe("heic");
    expect(classifyFile(f("a.gif", "image/gif"))).toBe("unknown");
  });

  test("isHeicBytes liest die ftyp-Marke", () => {
    const mk = (brand: string) => {
      const b = new Uint8Array(16);
      b.set([0, 0, 0, 24]);
      b.set(new TextEncoder().encode("ftyp"), 4);
      b.set(new TextEncoder().encode(brand), 8);
      return b;
    };
    for (const brand of UPLOAD_LIMITS.image.heicBrands) expect(isHeicBytes(mk(brand))).toBe(true);
    expect(isHeicBytes(mk("avif"))).toBe(false);
    expect(isHeicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(
      false,
    );
    expect(isHeicBytes(new Uint8Array(4))).toBe(false);
  });

  test("needsHeicConversion: JPEG mit HEIC-Inhalt wird erkannt", async () => {
    const b = new Uint8Array(16);
    b.set(new TextEncoder().encode("ftyp"), 4);
    b.set(new TextEncoder().encode("heic"), 8);
    expect(await needsHeicConversion(new File([b], "foto.jpg", { type: "image/jpeg" }))).toBe(true);
    expect(
      await needsHeicConversion(new File([new Uint8Array(20)], "foto.jpg", { type: "image/jpeg" })),
    ).toBe(false);
    expect(await needsHeicConversion(new File([new Uint8Array(20)], "x.heic"))).toBe(true);
    expect(
      await needsHeicConversion(
        new File([new Uint8Array(20)], "x.pdf", { type: "application/pdf" }),
      ),
    ).toBe(false);
  });
});

describe("validateSelection (UPLOAD_LIMITS)", () => {
  const codes = (files: ReturnType<typeof f>[]) => validateSelection(files).map((i) => i.code);
  test("leer, gültig, falscher Typ", () => {
    expect(codes([])).toEqual(["empty"]);
    expect(validateSelection([f("a.pdf", "application/pdf", 5 * MB)])).toEqual([]);
    expect(codes([f("a.gif", "image/gif")])).toEqual(["unsupported_type"]);
  });
  test("PDF-Grenze und Mischen", () => {
    expect(codes([f("a.pdf", "application/pdf", UPLOAD_LIMITS.pdf.maxBytes + 1)])).toContain(
      "pdf_too_large",
    );
    expect(codes([f("a.pdf", "application/pdf"), f("b.pdf", "application/pdf")])).toContain(
      "too_many_pdfs",
    );
    expect(codes([f("a.pdf", "application/pdf"), f("b.jpg", "image/jpeg")])).toContain("pdf_mixed");
  });
  test("Foto-Grenzen: Größe, Anzahl, Gesamtgröße", () => {
    expect(codes([f("a.jpg", "image/jpeg", UPLOAD_LIMITS.image.maxBytes + 1)])).toContain(
      "image_too_large",
    );
    const many = Array.from({ length: UPLOAD_LIMITS.maxImagesPerUpload + 1 }, (_, i) =>
      f(`${i}.jpg`, "image/jpeg"),
    );
    expect(codes(many)).toContain("too_many_files");
    const big = Array.from({ length: 8 }, (_, i) => f(`${i}.jpg`, "image/jpeg", 14 * MB));
    expect(codes(big)).toEqual(["total_too_large"]);
    expect(validateSelection([f("a.heic", "image/heic", 3 * MB)])).toEqual([]);
  });
});

describe("HEIC-Umwandlung (Mock)", () => {
  test("Erfolg: JPEG-Datei mit neuem Namen, Bild wird geschlossen", async () => {
    const { deps, closed } = mockDeps();
    const out = await convertHeicToJpeg(
      new File([new Uint8Array(10)], "IMG_0001.HEIC", { type: "image/heic" }),
      deps,
    );
    expect(out.type).toBe("image/jpeg");
    expect(out.name).toBe("IMG_0001.jpg");
    expect(closed.length).toBe(1);
  });
  test("Decoder-Fehler ergibt verständliche Meldung", async () => {
    const { deps } = mockDeps({ decode: failingDecode });
    const err = await convertHeicToJpeg(new File([new Uint8Array(10)], "a.heic"), deps).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(UploadPrepError);
    expect(err.message).toBe(HEIC_FAILED_MESSAGE);
    expect(err.code).toBe("heic_failed");
  });
  test("toBlob liefert null", async () => {
    const { deps, closed } = mockDeps({ encodeJpeg: async () => null });
    const err = await convertHeicToJpeg(new File([new Uint8Array(10)], "a.heic"), deps).catch(
      (e) => e,
    );
    expect(err.code).toBe("heic_failed");
    expect(closed.length).toBe(1);
  });
  test("zu viele Pixel", async () => {
    const { deps } = mockDeps({ width: 9000, height: 5000 });
    const err = await convertHeicToJpeg(new File([new Uint8Array(10)], "a.heic"), deps).catch(
      (e) => e,
    );
    expect(err.code).toBe("too_many_pixels");
  });
  test("prepareFiles wandelt nur HEIC um und meldet Fortschritt", async () => {
    const { deps } = mockDeps();
    const seen: number[] = [];
    const files = [
      new File([new Uint8Array(20)], "a.jpg", { type: "image/jpeg" }),
      new File([new Uint8Array(20)], "b.heic"),
      new File([new Uint8Array(20)], "c.pdf", { type: "application/pdf" }),
    ];
    const out = await prepareFiles(files, deps, (d) => seen.push(d));
    expect(out.map((x) => x.name)).toEqual(["a.jpg", "b.jpg", "c.pdf"]);
    expect(out[0]).toBe(files[0] as File);
    expect(seen).toEqual([1, 2, 3]);
  });
  test("prepareFiles prüft die Pixelgrenze auch bei JPEG, ignoriert Dekodierfehler", async () => {
    const jpg = () => new File([new Uint8Array(5)], "a.jpg", { type: "image/jpeg" });
    const big = mockDeps({ width: 8000, height: 6000 });
    const err = await prepareFiles([jpg()], big.deps).catch((e) => e);
    expect(err.code).toBe("too_many_pixels");
    const bad = mockDeps({ decode: failingDecode });
    expect((await prepareFiles([jpg()], bad.deps)).length).toBe(1);
  });
  test("jpegName", () => {
    expect(jpegName("a.b.HEIC")).toBe("a.b.jpg");
    expect(jpegName("noext")).toBe("noext.jpg");
  });
});
