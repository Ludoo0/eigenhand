/** Synthetische Arbeitsblätter für die E2E-Tests (ohne echte Schülerdaten, nur pdf-lib und node:zlib). */
import { deflateSync } from "node:zlib";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

const MM = 72 / 25.4;

/** A4-PDF mit 5 Schreiblinien, 3 Kästchen und einer Tabelle 3×2 (Akzeptanz-Fixture aus Spec 05). */
export async function makeWorksheetPdf(pages = 1): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < pages; p++) {
    const page = pdf.addPage([210 * MM, 297 * MM]);
    const y = (mm: number) => (297 - mm) * MM;
    page.drawText(`Arbeitsblatt Test, Seite ${p + 1}`, { x: 20 * MM, y: y(20), size: 16, font });
    for (let i = 0; i < 5; i++) {
      const ly = 40 + i * 12;
      page.drawText(`${i + 1})`, { x: 15 * MM, y: y(ly) + 2, size: 11, font });
      page.drawLine({
        start: { x: 25 * MM, y: y(ly) },
        end: { x: 190 * MM, y: y(ly) },
        thickness: 0.6,
        color: rgb(0, 0, 0),
      });
    }
    for (let i = 0; i < 3; i++)
      page.drawRectangle({
        x: (25 + i * 15) * MM,
        y: y(125),
        width: 10 * MM,
        height: 10 * MM,
        borderWidth: 0.8,
        borderColor: rgb(0, 0, 0),
      });
    for (let r = 0; r < 2; r++)
      for (let c = 0; c < 3; c++)
        page.drawRectangle({
          x: (25 + c * 50) * MM,
          y: y(165 + r * 15),
          width: 50 * MM,
          height: 15 * MM,
          borderWidth: 0.8,
          borderColor: rgb(0, 0, 0),
        });
  }
  return Buffer.from(await pdf.save());
}

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = (crcTable[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Einfaches Graustufen-PNG (als RGB, ohne EXIF/GPS). */
export function encodePng(w: number, h: number, pixel: (x: number, y: number) => number): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    for (let x = 0; x < w; x++) {
      const v = pixel(x, y);
      raw[row + 1 + x * 3] = v;
      raw[row + 2 + x * 3] = v;
      raw[row + 3 + x * 3] = v;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

/** „Foto“ eines Blatts: weißes Blatt mit Rand auf grauem Tisch, dunkle Schreiblinien. */
export function makePhotoPng(w = 900, h = 1200): Buffer {
  const m = 60;
  return encodePng(w, h, (x, y) => {
    if (x < m || x >= w - m || y < m || y >= h - m) return 110;
    if ((y - m) % 150 === 140 && x > m + 40 && x < w - m - 40) return 30;
    return 245;
  });
}

/** Datei mit HEIC-Magic-Bytes (`ftypheic`), kein gültiges Bild. */
export function fakeHeic(): Buffer {
  return Buffer.concat([
    Buffer.from([0, 0, 0, 24]),
    Buffer.from("ftypheic", "ascii"),
    Buffer.alloc(64),
  ]);
}
