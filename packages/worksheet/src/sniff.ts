import type { SniffedType } from "./types.ts";

const HEIC_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"]);

function ascii(b: Uint8Array, start: number, len: number): string {
  let s = "";
  for (let i = start; i < start + len && i < b.length; i++) s += String.fromCharCode(b[i] ?? 0);
  return s;
}

/**
 * Bestimmt den Dateityp über Magic Bytes (REQ-API-041). PDF darf bis zu 1024 Byte Vorspann haben
 * (wie Acrobat). AVIF (`ftypavif`) zählt nicht als HEIC und gilt als `unknown`.
 */
export function sniffType(bytes: Uint8Array): SniffedType {
  if (bytes.length < 4) return "unknown";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (ascii(bytes, 0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp";
  if (ascii(bytes, 4, 4) === "ftyp") {
    const major = ascii(bytes, 8, 4);
    const genericMajor = major === "mif1" || major === "msf1";
    if (HEIC_BRANDS.has(major) && !genericMajor) return "heic";
    const boxSize =
      ((bytes[0] ?? 0) << 24) | ((bytes[1] ?? 0) << 16) | ((bytes[2] ?? 0) << 8) | (bytes[3] ?? 0);
    // kompatible Marken (ab Offset 16, je 4 Byte) – mif1 allein reicht nicht, wenn avif dabei ist
    let heic = false;
    let avif = major === "avif" || major === "avis";
    for (let o = 16; o + 4 <= Math.min(boxSize, bytes.length, 64); o += 4) {
      const b = ascii(bytes, o, 4);
      if (b === "avif" || b === "avis") avif = true;
      else if (HEIC_BRANDS.has(b) && b !== "mif1" && b !== "msf1") heic = true;
    }
    // mif1/msf1 ohne avif-Marke: HEIF-Container, vom Server nicht unterstützt → wie HEIC behandeln
    if ((heic || genericMajor) && !avif) return "heic";
    return "unknown";
  }
  const head = ascii(bytes, 0, Math.min(1024, bytes.length));
  if (head.includes("%PDF-")) return "pdf";
  return "unknown";
}
