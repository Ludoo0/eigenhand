/**
 * Schemaloser Protobuf-Decoder für die Analyse von .goodnotes-Dateien.
 * GoodNotes liefert keine .proto-Dateien. Wir dekodieren das Wire-Format und raten bei
 * length-delimited-Feldern, ob es eine Nachricht, ein String oder Bytes sind.
 */

export const WireType = { Varint: 0, Fixed64: 1, Len: 2, Fixed32: 5 } as const;
export type WireType = (typeof WireType)[keyof typeof WireType];

export interface RawField {
  field: number;
  wire: WireType;
  /** Varint: bigint; Fixed64/Fixed32: Rohbytes; Len: Rohbytes */
  value: bigint | Uint8Array;
}

export class ProtobufError extends Error {}

export function readVarint(buf: Uint8Array, pos: number): [bigint, number] {
  let result = 0n;
  let shift = 0n;
  for (let i = 0; i < 10; i++) {
    const b = buf[pos + i];
    if (b === undefined) throw new ProtobufError("varint: unexpected end");
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [result, pos + i + 1];
    shift += 7n;
  }
  throw new ProtobufError("varint: too long");
}

/** Dekodiert eine Protobuf-Nachricht vollständig; wirft bei ungültigem Wire-Format. */
export function decodeFields(buf: Uint8Array): RawField[] {
  const out: RawField[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const [key, p1] = readVarint(buf, pos);
    pos = p1;
    const field = Number(key >> 3n);
    const wire = Number(key & 7n);
    if (field === 0) throw new ProtobufError("field number 0");
    switch (wire) {
      case WireType.Varint: {
        const [v, p2] = readVarint(buf, pos);
        out.push({ field, wire, value: v });
        pos = p2;
        break;
      }
      case WireType.Fixed64:
        if (pos + 8 > buf.length) throw new ProtobufError("fixed64: unexpected end");
        out.push({ field, wire, value: buf.subarray(pos, pos + 8) });
        pos += 8;
        break;
      case WireType.Fixed32:
        if (pos + 4 > buf.length) throw new ProtobufError("fixed32: unexpected end");
        out.push({ field, wire, value: buf.subarray(pos, pos + 4) });
        pos += 4;
        break;
      case WireType.Len: {
        const [len, p2] = readVarint(buf, pos);
        const end = p2 + Number(len);
        if (end > buf.length) throw new ProtobufError("len: unexpected end");
        out.push({ field, wire, value: buf.subarray(p2, end) });
        pos = end;
        break;
      }
      default:
        throw new ProtobufError(`unsupported wire type ${wire}`);
    }
  }
  return out;
}

/** Eine .pb-Datei ist eine Folge von `[varint Länge][Nachricht]`. */
export function splitRecords(buf: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const [len, p] = readVarint(buf, pos);
    const end = p + Number(len);
    if (end > buf.length) throw new ProtobufError("record: unexpected end");
    out.push(buf.subarray(p, end));
    pos = end;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Lesbare Baumdarstellung (nur Analyse/Debug)

export type Node =
  | { f: number; varint: string }
  | { f: number; f32: number; hex: string }
  | { f: number; f64: number; hex: string }
  | { f: number; str: string }
  | { f: number; msg: Node[] }
  | { f: number; bytes: string; len: number; magic?: string };

const utf8 = new TextDecoder("utf-8", { fatal: true });

export const hex = (b: Uint8Array, max = 64): string =>
  Array.from(b.subarray(0, max), (x) => x.toString(16).padStart(2, "0")).join("") +
  (b.length > max ? "…" : "");

function looksLikeText(s: string): boolean {
  if (s.length === 0) return true;
  // druckbare Zeichen inkl. Umlaute, keine Steuerzeichen außer \n\t
  return /^[\p{L}\p{N}\p{P}\p{S}\p{Zs}\n\t]+$/u.test(s);
}

export function toTree(fields: RawField[], depth = 0): Node[] {
  return fields.map((fd): Node => {
    const f = fd.field;
    if (fd.wire === WireType.Varint) return { f, varint: (fd.value as bigint).toString() };
    const b = fd.value as Uint8Array;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (fd.wire === WireType.Fixed32) return { f, f32: dv.getFloat32(0, true), hex: hex(b) };
    if (fd.wire === WireType.Fixed64) return { f, f64: dv.getFloat64(0, true), hex: hex(b) };
    const magic = b.length >= 4 ? String.fromCharCode(...b.subarray(0, 4)) : "";
    if (magic.startsWith("bv4") || magic === "tpl\0" || magic === "%PDF") {
      return { f, bytes: hex(b, 24), len: b.length, magic };
    }
    try {
      const s = utf8.decode(b);
      if (looksLikeText(s) && (b.length < 2 || !/^[\x00-\x1f]/.test(s))) {
        // Kurze Strings können auch gültige Nachrichten sein; Strings mit Buchstaben bevorzugen.
        if (/\p{L}|-|\//u.test(s) || b.length === 0) return { f, str: s };
      }
    } catch {
      // kein UTF-8
    }
    if (depth < 12) {
      try {
        const inner = decodeFields(b);
        if (inner.length > 0) return { f, msg: toTree(inner, depth + 1) };
      } catch {
        // keine Nachricht
      }
    }
    return { f, bytes: hex(b), len: b.length };
  });
}
