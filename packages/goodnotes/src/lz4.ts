/**
 * LZ4-Block-Dekompression und Apple-Framing (`bv41` / `bv4-` / `bv4$`), wie es
 * Apples Compression-Framework (COMPRESSION_LZ4) schreibt.
 * Layout laut Apple: Magic (4 Byte), u32 LE dekomprimierte Größe, [bei bv41: u32 LE komprimierte Größe], Daten.
 * Status [T] → wird gegen Golden Files geprüft.
 */

export class Lz4Error extends Error {}

/** Dekomprimiert einen rohen LZ4-Block (ohne Frame-Header). */
export function lz4DecompressBlock(src: Uint8Array, rawSize: number): Uint8Array {
  const dst = new Uint8Array(rawSize);
  let s = 0;
  let d = 0;
  while (s < src.length) {
    const token = src[s++] as number;
    let litLen = token >> 4;
    if (litLen === 15) {
      let b: number;
      do {
        b = src[s++] as number;
        litLen += b;
      } while (b === 255);
    }
    if (d + litLen > rawSize || s + litLen > src.length) throw new Lz4Error("literal overflow");
    dst.set(src.subarray(s, s + litLen), d);
    s += litLen;
    d += litLen;
    if (s >= src.length) break; // letzter Sequenz fehlt das Match
    const offset = (src[s] as number) | ((src[s + 1] as number) << 8);
    s += 2;
    if (offset === 0 || offset > d) throw new Lz4Error("bad offset");
    let matchLen = (token & 0x0f) + 4;
    if ((token & 0x0f) === 15) {
      let b: number;
      do {
        b = src[s++] as number;
        matchLen += b;
      } while (b === 255);
    }
    if (d + matchLen > rawSize) throw new Lz4Error("match overflow");
    for (let i = 0; i < matchLen; i++, d++) dst[d] = dst[d - offset] as number;
  }
  if (d !== rawSize) throw new Lz4Error(`size mismatch: ${d} != ${rawSize}`);
  return dst;
}

export interface AppleLz4Block {
  magic: "bv41" | "bv4-";
  rawSize: number;
  storedSize: number;
}

/** Dekodiert einen Apple-LZ4-Strom bis `bv4$`. Liefert Daten und Block-Infos (für die Analyse). */
export function decodeAppleLz4(buf: Uint8Array): { data: Uint8Array; blocks: AppleLz4Block[] } {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const parts: Uint8Array[] = [];
  const blocks: AppleLz4Block[] = [];
  let pos = 0;
  for (;;) {
    if (pos + 4 > buf.length) throw new Lz4Error("missing bv4$ end marker");
    const magic = String.fromCharCode(...buf.subarray(pos, pos + 4));
    pos += 4;
    if (magic === "bv4$") break;
    if (magic === "bv41") {
      const rawSize = dv.getUint32(pos, true);
      const storedSize = dv.getUint32(pos + 4, true);
      pos += 8;
      parts.push(lz4DecompressBlock(buf.subarray(pos, pos + storedSize), rawSize));
      blocks.push({ magic, rawSize, storedSize });
      pos += storedSize;
    } else if (magic === "bv4-") {
      const rawSize = dv.getUint32(pos, true);
      pos += 4;
      parts.push(buf.slice(pos, pos + rawSize));
      blocks.push({ magic, rawSize, storedSize: rawSize });
      pos += rawSize;
    } else {
      throw new Lz4Error(`unknown block magic ${JSON.stringify(magic)} at ${pos - 4}`);
    }
  }
  if (pos !== buf.length) throw new Lz4Error(`trailing bytes after bv4$: ${buf.length - pos}`);
  const total = parts.reduce((n, p) => n + p.length, 0);
  const data = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    data.set(p, o);
    o += p.length;
  }
  return { data, blocks };
}
