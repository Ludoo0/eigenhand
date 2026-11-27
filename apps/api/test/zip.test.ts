import { expect, test } from "bun:test";
import { inflateRawSync } from "node:zlib";
import { createZip } from "../src/services/zip.ts";

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of data) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Mini-Leser über das Central Directory. */
function readZip(zip: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  expect(v.getUint32(eocd, true)).toBe(0x06054b50);
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const flags = v.getUint16(p + 8, true);
    expect(flags & 0x0800).toBe(0x0800);
    const crc = v.getUint32(p + 16, true);
    const csize = v.getUint32(p + 20, true);
    const usize = v.getUint32(p + 24, true);
    const nlen = v.getUint16(p + 28, true);
    const elen = v.getUint16(p + 30, true);
    const clen = v.getUint16(p + 32, true);
    const lho = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nlen));
    const lnlen = v.getUint16(lho + 26, true);
    const lelen = v.getUint16(lho + 28, true);
    const start = lho + 30 + lnlen + lelen;
    const data = new Uint8Array(inflateRawSync(zip.subarray(start, start + csize)));
    expect(data.length).toBe(usize);
    expect(crc32(data)).toBe(crc);
    out.set(name, data);
    p += 46 + nlen + elen + clen;
  }
  return out;
}

test("ZIP: Roundtrip mit UTF-8-Namen, leerer Datei und Datum außerhalb des Bereichs", () => {
  const big = new Uint8Array(100_000).map((_, i) => i % 251);
  const zip = createZip(
    [
      { name: "a.txt", data: new TextEncoder().encode("Hallo Welt") },
      { name: "ordner/Übung ä.json", data: new TextEncoder().encode('{"x":1}') },
      { name: "leer.bin", data: new Uint8Array(0) },
      { name: "groß.bin", data: big },
    ],
    new Date(1970, 0, 1),
  );
  const files = readZip(zip);
  expect([...files.keys()]).toEqual(["a.txt", "ordner/Übung ä.json", "leer.bin", "groß.bin"]);
  expect(new TextDecoder().decode(files.get("a.txt"))).toBe("Hallo Welt");
  expect(files.get("leer.bin")?.length).toBe(0);
  expect(files.get("groß.bin")).toEqual(big);
  // DOS-Datum: Jahr geklemmt auf 1980
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  expect(v.getUint16(12, true) >> 9).toBe(0);
});
