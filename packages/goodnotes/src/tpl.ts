/**
 * TPL-Pakete (Troy Hansons tpl-Format, wie GoodNotes es für Strichgeometrie nutzt).
 * Layout laut Golden Files (Recherche 01 §8b): "tpl\0", u32 LE Gesamtgröße, Formatstring\0,
 * Werte little-endian ohne Padding. v = u16, u = u32 (float-Bits), f = f32, A(x) = u32 Anzahl + Elemente.
 */

export const BALLPOINT_FORMAT = "vuA(v)A(S(uu))A(S(uuuu))vA(f)";

export class TplError extends Error {}

export interface Vec2 {
  x: number;
  y: number;
}

export interface QuadSegment {
  c: Vec2;
  p: Vec2;
}

/** Kugelschreiber-Geometrie in GoodNotes-Seiteneinheiten. */
export interface BallpointGeometry {
  version: number;
  /** Strichbreite in Seiteneinheiten */
  width: number;
  /** 0 = move, 1 = quad */
  commands: number[];
  moves: Vec2[];
  quads: QuadSegment[];
  trailer: number;
  widthSamples: number[];
}

export function decodeBallpoint(buf: Uint8Array): BallpointGeometry {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (String.fromCharCode(...buf.subarray(0, 4)) !== "tpl\0") throw new TplError("no tpl magic");
  const total = dv.getUint32(4, true);
  if (total !== buf.length) throw new TplError(`tpl size ${total} != ${buf.length}`);
  let pos = 8;
  const end = buf.indexOf(0, pos);
  const fmt = String.fromCharCode(...buf.subarray(pos, end));
  if (fmt !== BALLPOINT_FORMAT) throw new TplError(`unsupported tpl format ${fmt}`);
  pos = end + 1;
  const u16 = () => {
    const v = dv.getUint16(pos, true);
    pos += 2;
    return v;
  };
  const u32 = () => {
    const v = dv.getUint32(pos, true);
    pos += 4;
    return v;
  };
  const f32 = () => {
    const v = dv.getFloat32(pos, true);
    pos += 4;
    return v;
  };
  const vec = (): Vec2 => ({ x: f32(), y: f32() });
  const array = <T>(item: () => T): T[] => Array.from({ length: u32() }, item);

  const geometry: BallpointGeometry = {
    version: u16(),
    width: f32(),
    commands: array(u16),
    moves: array(vec),
    quads: array(() => ({ c: vec(), p: vec() })),
    trailer: u16(),
    widthSamples: array(f32),
  };
  if (pos !== buf.length) throw new TplError(`trailing tpl bytes: ${buf.length - pos}`);
  return geometry;
}

export function encodeBallpoint(g: BallpointGeometry): Uint8Array {
  const fmt = Uint8Array.from(`${BALLPOINT_FORMAT}\0`, (c) => c.charCodeAt(0));
  const size =
    8 +
    fmt.length +
    2 +
    4 +
    (4 + g.commands.length * 2) +
    (4 + g.moves.length * 8) +
    (4 + g.quads.length * 16) +
    2 +
    (4 + g.widthSamples.length * 4);
  const buf = new Uint8Array(size);
  const dv = new DataView(buf.buffer);
  buf.set([0x74, 0x70, 0x6c, 0x00], 0);
  dv.setUint32(4, size, true);
  buf.set(fmt, 8);
  let pos = 8 + fmt.length;
  const u16 = (v: number) => {
    dv.setUint16(pos, v, true);
    pos += 2;
  };
  const u32 = (v: number) => {
    dv.setUint32(pos, v, true);
    pos += 4;
  };
  const f32 = (v: number) => {
    dv.setFloat32(pos, v, true);
    pos += 4;
  };
  u16(g.version);
  f32(g.width);
  u32(g.commands.length);
  for (const c of g.commands) u16(c);
  u32(g.moves.length);
  for (const m of g.moves) {
    f32(m.x);
    f32(m.y);
  }
  u32(g.quads.length);
  for (const q of g.quads) {
    f32(q.c.x);
    f32(q.c.y);
    f32(q.p.x);
    f32(q.p.y);
  }
  u16(g.trailer);
  u32(g.widthSamples.length);
  for (const w of g.widthSamples) f32(w);
  if (pos !== size) throw new TplError("size calc mismatch");
  return buf;
}
