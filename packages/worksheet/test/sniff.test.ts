import { describe, expect, test } from "bun:test";
import { sniffType } from "../src/sniff.ts";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function ftyp(major: string, compat: string[] = []): Uint8Array {
  const size = 16 + compat.length * 4;
  const b = new Uint8Array(size);
  new DataView(b.buffer).setUint32(0, size);
  b.set(enc("ftyp"), 4);
  b.set(enc(major), 8);
  compat.forEach((c, i) => {
    b.set(enc(c), 16 + i * 4);
  });
  return b;
}

describe("sniffType", () => {
  test("jpeg, png, webp", () => {
    expect(sniffType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("jpeg");
    expect(sniffType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe(
      "png",
    );
    expect(sniffType(enc("RIFF\u0000\u0000\u0000\u0000WEBPVP8 "))).toBe("webp");
  });

  test("pdf, auch mit Vorspann bis 1024 Byte", () => {
    expect(sniffType(enc("%PDF-1.7\n"))).toBe("pdf");
    expect(sniffType(enc(`${"x".repeat(500)}%PDF-1.4\n`))).toBe("pdf");
    expect(sniffType(enc(`${"x".repeat(2000)}%PDF-1.4\n`))).toBe("unknown");
  });

  test("heic-ftyp-Box", () => {
    expect(sniffType(ftyp("heic"))).toBe("heic");
    expect(sniffType(ftyp("mif1", ["heic"]))).toBe("heic");
  });

  test("avif ist unknown", () => {
    expect(sniffType(ftyp("avif"))).toBe("unknown");
    expect(sniffType(ftyp("avif", ["mif1", "miaf"]))).toBe("unknown");
    expect(sniffType(ftyp("mif1", ["avif", "miaf"]))).toBe("unknown");
    expect(sniffType(ftyp("mif1", ["heic"]))).toBe("heic");
    expect(sniffType(ftyp("mif1"))).toBe("heic");
  });

  test("zu kurz oder Müll ist unknown", () => {
    expect(sniffType(new Uint8Array(0))).toBe("unknown");
    expect(sniffType(Uint8Array.from([0xff, 0xd8, 0xff]))).toBe("unknown");
    expect(sniffType(enc("hello world, no magic"))).toBe("unknown");
  });
});
