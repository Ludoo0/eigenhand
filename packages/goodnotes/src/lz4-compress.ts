/**
 * LZ4-Block-Kompression (greedy, Hash-Tabelle) und Apple-Framing (`bv41` … `bv4$`).
 * Ausgabe ist ein Standard-LZ4-Block, den `lz4DecompressBlock` und Apples Decoder lesen.
 */

const MIN_MATCH = 4;
const LAST_LITERALS = 5;
const MF_LIMIT = 12;
const HASH_BITS = 12;
/** Apple teilt in Blöcke von höchstens 32 KiB unkomprimiert (Recherche 01). */
export const APPLE_LZ4_BLOCK = 32 * 1024;

export function lz4CompressBlock(src: Uint8Array): Uint8Array {
  const out: number[] = [];
  const len = src.length;
  const read32 = (i: number) =>
    ((src[i] as number) |
      ((src[i + 1] as number) << 8) |
      ((src[i + 2] as number) << 16) |
      ((src[i + 3] as number) << 24)) >>>
    0;
  const writeLen = (n: number) => {
    let rest = n;
    while (rest >= 255) {
      out.push(255);
      rest -= 255;
    }
    out.push(rest);
  };
  const emit = (litStart: number, litEnd: number, offset: number, matchLen: number | null) => {
    const litLen = litEnd - litStart;
    const ml = matchLen === null ? 0 : matchLen - MIN_MATCH;
    out.push((Math.min(litLen, 15) << 4) | (matchLen === null ? 0 : Math.min(ml, 15)));
    if (litLen >= 15) writeLen(litLen - 15);
    for (let k = litStart; k < litEnd; k++) out.push(src[k] as number);
    if (matchLen === null) return;
    out.push(offset & 0xff, (offset >> 8) & 0xff);
    if (ml >= 15) writeLen(ml - 15);
  };

  let anchor = 0;
  if (len >= MF_LIMIT + 1) {
    const table = new Int32Array(1 << HASH_BITS).fill(-1);
    const limit = len - MF_LIMIT;
    const matchLimit = len - LAST_LITERALS;
    let i = 0;
    while (i < limit) {
      const seq = read32(i);
      const h = Math.imul(seq, 2654435761) >>> (32 - HASH_BITS);
      const ref = table[h] as number;
      table[h] = i;
      if (ref >= 0 && i - ref < 65536 && read32(ref) === seq) {
        let m = i + MIN_MATCH;
        let r = ref + MIN_MATCH;
        while (m < matchLimit && src[m] === src[r]) {
          m++;
          r++;
        }
        emit(anchor, i, i - ref, m - i);
        i = m;
        anchor = i;
      } else {
        i++;
      }
    }
  }
  emit(anchor, len, 0, null);
  return Uint8Array.from(out);
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function encodeAppleLz4(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let o = 0; o < data.length || (o === 0 && data.length === 0); o += APPLE_LZ4_BLOCK) {
    const raw = data.subarray(o, Math.min(o + APPLE_LZ4_BLOCK, data.length));
    const comp = lz4CompressBlock(raw);
    const head = new Uint8Array(12);
    head.set(ascii("bv41"), 0);
    const dv = new DataView(head.buffer);
    dv.setUint32(4, raw.length, true);
    dv.setUint32(8, comp.length, true);
    parts.push(head, comp);
    if (data.length === 0) break;
  }
  parts.push(ascii("bv4$"));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let p = 0;
  for (const part of parts) {
    out.set(part, p);
    p += part.length;
  }
  return out;
}
