/**
 * Typisierter .goodnotes-Reader (Spec 06, REQ-RMP-003).
 * Dient als unabhängiger Validator für den Writer und zur Analyse echter Exporte.
 * Feldnummern siehe Recherche 01 §8b.
 */

import { goodnotesToMm } from "@gng/ink-core";
import { unzipSync } from "fflate";
import { ballpointToPoints } from "./geometry.ts";
import { decodeAppleLz4 } from "./lz4.ts";
import { decodeFields, type RawField, splitRecords, WireType } from "./protobuf.ts";
import { type BallpointGeometry, decodeBallpoint, type Vec2 } from "./tpl.ts";

const td = new TextDecoder();

// --- Feldzugriff ---------------------------------------------------------------
const first = (fs: RawField[], n: number) => fs.find((f) => f.field === n);
const str = (fs: RawField[], n: number): string | undefined => {
  const f = first(fs, n);
  return f && f.wire === WireType.Len ? td.decode(f.value as Uint8Array) : undefined;
};
const int = (fs: RawField[], n: number): number | undefined => {
  const f = first(fs, n);
  return f && f.wire === WireType.Varint ? Number(f.value as bigint) : undefined;
};
const msg = (fs: RawField[], n: number): RawField[] | undefined => {
  const f = first(fs, n);
  return f && f.wire === WireType.Len ? decodeFields(f.value as Uint8Array) : undefined;
};
const bytes = (fs: RawField[], n: number): Uint8Array | undefined => {
  const f = first(fs, n);
  return f && f.wire === WireType.Len ? (f.value as Uint8Array) : undefined;
};
const f32 = (fs: RawField[], n: number): number | undefined => {
  const f = first(fs, n);
  if (!f || f.wire !== WireType.Fixed32) return undefined;
  const b = f.value as Uint8Array;
  return new DataView(b.buffer, b.byteOffset, 4).getFloat32(0, true);
};
const f64 = (fs: RawField[], n: number): number | undefined => {
  const f = first(fs, n);
  if (!f || f.wire !== WireType.Fixed64) return undefined;
  const b = f.value as Uint8Array;
  return new DataView(b.buffer, b.byteOffset, 8).getFloat64(0, true);
};

// --- Modell ----------------------------------------------------------------------
export interface GnColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface GnStroke {
  id: string;
  pen: number;
  deleted: boolean;
  color: GnColor;
  /** Lasso-Verschiebung (Feld 6), Seiteneinheiten */
  offset: Vec2;
  geometry: BallpointGeometry | null;
}

export interface GnLayer {
  id: string;
  attachmentId?: string;
  pdfPage?: number;
  width: number;
  height: number;
  templateName?: string;
  lineSpacing?: number;
}

export interface GnPage {
  id: string;
  notesId: string;
  orderKey: string;
  layer: GnLayer | undefined;
  strokes: GnStroke[];
}

export interface GnAttachment {
  id: string;
  path: string;
  size?: number;
  pageRange?: { first: number; count: number };
  data?: Uint8Array;
}

export interface GnDocument {
  schemaVersion: number;
  documentId: string;
  title: string;
  pages: GnPage[];
  attachments: Map<string, GnAttachment>;
  eventTypes: number[];
  warnings: string[];
}

export class GoodnotesReadError extends Error {}

/** Liest eine .goodnotes-Datei vollständig ein. Wirft bei strukturellen Fehlern. */
export function readGoodnotes(file: Uint8Array): GnDocument {
  const zip = unzipSync(file);
  const need = (name: string) => {
    const e = zip[name];
    if (!e) throw new GoodnotesReadError(`missing ${name}`);
    return e;
  };
  const warnings: string[] = [];

  const schemaVersion = int(decodeFields(need("schema.pb")), 1) ?? 0;

  const notesIndex = new Map<string, string>();
  for (const r of splitRecords(need("index.notes.pb"))) {
    const fs = decodeFields(r);
    const id = str(fs, 1);
    const path = str(fs, 2);
    if (id && path) notesIndex.set(id, path);
  }

  const attachments = new Map<string, GnAttachment>();
  for (const r of splitRecords(need("index.attachments.pb"))) {
    const fs = decodeFields(r);
    const id = str(fs, 1);
    const path = str(fs, 2);
    if (id && path) attachments.set(id, { id, path, data: zip[path] });
  }

  // Events: letzte Schreibung gewinnt
  const layers = new Map<string, GnLayer>();
  const pageEvents = new Map<string, { layerId?: string; orderKey: string }>();
  const eventTypes: number[] = [];
  let documentId = "";
  let title = "";
  for (const r of splitRecords(need("index.events.pb"))) {
    const fs = decodeFields(r);
    const target = str(fs, 1) ?? "";
    const bodyField = fs.find((f) => f.field !== 1);
    if (!bodyField) continue;
    eventTypes.push(bodyField.field);
    const body = decodeFields(bodyField.value as Uint8Array);
    switch (bodyField.field) {
      case 30:
        documentId = target;
        title = str(msg(body, 2) ?? [], 1) ?? title;
        break;
      case 6: {
        const att = attachments.get(target);
        const range = msg(body, 12);
        if (att) {
          att.size = int(body, 5);
          if (range) att.pageRange = { first: int(range, 1) ?? 0, count: int(range, 2) ?? 0 };
        } else warnings.push(`attachment event for unknown ${target}`);
        break;
      }
      case 2: {
        const size = msg(body, 8) ?? [];
        const prev = layers.get(target);
        const layer: GnLayer = {
          id: target,
          attachmentId: str(body, 4) ?? prev?.attachmentId,
          pdfPage: int(body, 5) ?? prev?.pdfPage,
          width: f32(size, 1) ?? prev?.width ?? 0,
          height: f32(size, 2) ?? prev?.height ?? 0,
          templateName: str(body, 9) ?? prev?.templateName,
          lineSpacing: f64(body, 7) ?? prev?.lineSpacing,
        };
        layers.set(target, layer);
        break;
      }
      case 54: {
        const prev = pageEvents.get(target);
        pageEvents.set(target, {
          layerId: str(msg(body, 3) ?? [], 1) ?? prev?.layerId,
          orderKey: str(msg(body, 4) ?? [], 1) ?? prev?.orderKey ?? "",
        });
        break;
      }
      default:
        break;
    }
  }

  const pages: GnPage[] = [];
  for (const [pageId, pe] of pageEvents) {
    const notesId = nextId(pageId);
    const path = notesIndex.get(notesId);
    if (!path) warnings.push(`page ${pageId}: no notes entry ${notesId}`);
    const data = path ? zip[path] : undefined;
    pages.push({
      id: pageId,
      notesId,
      orderKey: pe.orderKey,
      layer: pe.layerId ? layers.get(pe.layerId) : undefined,
      strokes: data && data.length > 0 ? readStrokes(data, warnings) : [],
    });
  }
  // Seitenreihenfolge: Order-Keys als ASCII-Strings vergleichen (Recherche 01)
  pages.sort((a, b) => (a.orderKey < b.orderKey ? -1 : a.orderKey > b.orderKey ? 1 : 0));

  return { schemaVersion, documentId, title, pages, attachments, eventTypes, warnings };
}

function readStrokes(data: Uint8Array, warnings: string[]): GnStroke[] {
  const records = splitRecords(data);
  const strokes: GnStroke[] = [];
  for (let i = 0; i + 1 < records.length; i += 2) {
    const meta = decodeFields(records[i] as Uint8Array);
    const payload = decodeFields(records[i + 1] as Uint8Array);
    const stroke = msg(payload, 7);
    if (!stroke) continue; // anderes Element (Text, Bild …)
    const id = str(stroke, 1) ?? str(meta, 1) ?? "";
    const pen = int(stroke, 3) ?? 0;
    const color = msg(stroke, 4) ?? [];
    const offsetMsg = msg(stroke, 6) ?? [];
    let geometry: BallpointGeometry | null = null;
    const blob = bytes(stroke, 2);
    if (blob && pen === 0) {
      try {
        geometry = decodeBallpoint(decodeAppleLz4(blob).data);
      } catch (e) {
        warnings.push(`stroke ${id}: ${String(e)}`);
      }
    }
    strokes.push({
      id,
      pen,
      deleted: int(meta, 3) === 1,
      color: {
        r: f32(color, 1) ?? 0,
        g: f32(color, 2) ?? 0,
        b: f32(color, 3) ?? 0,
        a: f32(color, 4) ?? 0,
      },
      offset: { x: f32(offsetMsg, 1) ?? 0, y: f32(offsetMsg, 2) ?? 0 },
      geometry,
    });
  }
  return strokes;
}

/**
 * Notes-ID = Seiten-UUID als 128-Bit-Zahl + 1 (mit Übertrag, z. B. …5F → …60; Recherche 01 §8b).
 */
export function nextId(id: string): string {
  const hexDigits = id.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hexDigits)) throw new GoodnotesReadError(`not a uuid: ${id}`);
  const next = ((BigInt(`0x${hexDigits}`) + 1n) & ((1n << 128n) - 1n))
    .toString(16)
    .padStart(32, "0")
    .toUpperCase();
  return `${next.slice(0, 8)}-${next.slice(8, 12)}-${next.slice(12, 16)}-${next.slice(16, 20)}-${next.slice(20)}`;
}

/** Sichtbare Striche einer Seite als Punktfolgen in mm (Lasso-Versatz angewendet). */
export function visibleStrokesMm(page: GnPage, steps = 4): { points: Vec2[]; widthMm: number }[] {
  return page.strokes
    .filter((s) => !s.deleted && s.geometry)
    .map((s) => ({
      widthMm: goodnotesToMm((s.geometry as BallpointGeometry).width),
      points: ballpointToPoints(s.geometry as BallpointGeometry, steps).map((p) => ({
        x: goodnotesToMm(p.x + s.offset.x),
        y: goodnotesToMm(p.y + s.offset.y),
      })),
    }));
}
