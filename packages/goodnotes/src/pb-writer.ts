/** Minimaler Protobuf-Encoder (proto3-Wire-Format) für den .goodnotes-Writer. */

const textEncoder = new TextEncoder();

export class PbWriter {
  private chunks: Uint8Array[] = [];
  private size = 0;

  private push(b: Uint8Array): this {
    this.chunks.push(b);
    this.size += b.length;
    return this;
  }

  private tag(field: number, wire: number): this {
    return this.push(encodeVarint((BigInt(field) << 3n) | BigInt(wire)));
  }

  varint(field: number, value: number | bigint): this {
    return this.tag(field, 0).push(encodeVarint(BigInt(value)));
  }

  bool(field: number, value: boolean): this {
    return value ? this.varint(field, 1) : this;
  }

  string(field: number, value: string): this {
    return this.bytes(field, textEncoder.encode(value));
  }

  bytes(field: number, value: Uint8Array): this {
    return this.tag(field, 2)
      .push(encodeVarint(BigInt(value.length)))
      .push(value);
  }

  message(field: number, build: (w: PbWriter) => void): this {
    const inner = new PbWriter();
    build(inner);
    return this.bytes(field, inner.finish());
  }

  double(field: number, value: number): this {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, value, true);
    return this.tag(field, 1).push(b);
  }

  float(field: number, value: number): this {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setFloat32(0, value, true);
    return this.tag(field, 5).push(b);
  }

  finish(): Uint8Array {
    const out = new Uint8Array(this.size);
    let o = 0;
    for (const c of this.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
}

export function encodeVarint(value: bigint): Uint8Array {
  if (value < 0n) throw new RangeError("negative varint");
  const out: number[] = [];
  let v = value;
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) b |= 0x80;
    out.push(b);
  } while (v > 0n);
  return Uint8Array.from(out);
}

/** Baut eine .pb-Datei aus Datensätzen: `[varint Länge][Nachricht]`. */
export function joinRecords(records: Uint8Array[]): Uint8Array {
  const parts = records.flatMap((r) => [encodeVarint(BigInt(r.length)), r]);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
