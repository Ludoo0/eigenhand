/**
 * .goodnotes-Writer (Spec 06, ADR-0006). Konservativ: nur Kugelschreiber, eine Breite pro Strich,
 * Seitenhintergrund immer als eigenes PDF (wie ein importiertes Dokument).
 * Struktur nachgebaut nach Golden Files aus Goodnotes 7.1.36 (Recherche 01 §8b).
 */
import { createRng, mmToGoodnotes, type Rng } from "@gng/ink-core";
import { zipSync } from "fflate";
import { pointsToBallpoint, simplify } from "./geometry.ts";
import { encodeAppleLz4 } from "./lz4-compress.ts";
import { joinRecords, PbWriter } from "./pb-writer.ts";
import { nextId } from "./reader.ts";
import { blankThumbnail } from "./thumbnail.ts";
import { encodeBallpoint } from "./tpl.ts";

export const SCHEMA_VERSION = 24;

/** Gültiger Bereich für ZIP-Zeitstempel (lokale Zeit, wie fflate sie prüft) */
const ZIP_MIN_TIME = new Date(1980, 0, 1, 0, 0, 0).getTime();
const ZIP_MAX_TIME = new Date(2099, 11, 31, 23, 59, 58).getTime();

/**
 * Writer-Profile (REQ-EXP-050). Es gibt nur `gn7-schema24` (ADR-0010, eingefroren):
 * Schema 24, nur Kugelschreiber, Hintergrund als eigenes PDF. Ein neues Profil braucht einen
 * neuen iPad-Test und einen Eintrag in Spec 06 §7.
 */
export const WRITER_PROFILES = ["gn7-schema24"] as const;
export type WriterProfile = (typeof WRITER_PROFILES)[number];
export const DEFAULT_WRITER_PROFILE: WriterProfile = "gn7-schema24";

export interface WriteBackground {
  /** PDF-Bytes des Hintergrunds */
  pdf: Uint8Array;
  pageCount: number;
}

export interface WriteStroke {
  /** Punkte in mm, Ursprung oben links */
  points: { x: number; y: number }[];
  widthMm?: number;
  /** #RRGGBB */
  color?: string;
}

export interface WritePage {
  widthMm: number;
  heightMm: number;
  /** Schlüssel in `backgrounds` */
  background: string;
  /** 1-basiert */
  pdfPage: number;
  strokes: WriteStroke[];
}

export interface WriteInput {
  title: string;
  backgrounds: Record<string, WriteBackground>;
  pages: WritePage[];
  pen: { color: string; widthMm: number };
  /** Für reproduzierbare Ausgabe (Tests, ADR-0008) */
  seed?: number;
  /** ms seit Epoche; Standard: jetzt */
  now?: number;
  /** Mindestabstand der Punkte nach Vereinfachung in mm */
  simplifyMm?: number;
  /** Writer-Profil (REQ-EXP-050), Standard `gn7-schema24` */
  profile?: WriterProfile;
  /**
   * Feste Geräte-ID (REQ-EXP-014, 63 Bit). Ohne Angabe wird sie aus dem Seed gezogen.
   * Ändert nur den Wert, nicht die Struktur.
   */
  deviceId?: bigint;
  /** JPEG-Bytes für `thumbnail.jpg`; Standard: weißes Bild (wie Phase 0) */
  thumbnail?: Uint8Array;
}

/** Erzeugt eine UUID (Version-4-Format, Großbuchstaben) aus dem Seeded RNG. */
function uuid(rng: Rng): string {
  const b = Array.from({ length: 16 }, () => rng.int(256));
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const h = b
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function parseColor(hex: string): { r: number; g: number; b: number } {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!m) throw new RangeError(`bad color ${hex}`);
  return {
    r: Number.parseInt(m[1] as string, 16) / 255,
    g: Number.parseInt(m[2] as string, 16) / 255,
    b: Number.parseInt(m[3] as string, 16) / 255,
  };
}

export function writeGoodnotes(input: WriteInput): Uint8Array {
  const profile = input.profile ?? DEFAULT_WRITER_PROFILE;
  if (!WRITER_PROFILES.includes(profile)) throw new RangeError(`unknown writer profile ${profile}`);
  const rng = createRng(input.seed ?? Math.floor(Math.random() * 2 ** 31));
  const now = input.now ?? Date.now();
  const u32 = () => rng.int(2 ** 32);
  // Zufallswerte immer ziehen, damit eine feste Geräte-ID die übrigen IDs nicht verschiebt
  const randomDeviceId = (BigInt(rng.int(2 ** 31)) << 32n) | BigInt(u32());
  const deviceId = input.deviceId ?? randomDeviceId;
  if (deviceId < 0n || deviceId >= 1n << 63n) throw new RangeError("deviceId must fit in 63 bits");
  let hlc = BigInt(now);
  let clock = now;
  const tick = () => {
    hlc += 1n;
    clock += 1;
    return clock;
  };
  const stamp = (w: PbWriter, field: number, counter = 1) =>
    w.message(field, (m) => m.varint(1, counter).varint(2, u32()));
  const wrappedStamp = (w: PbWriter, field: number) => w.message(field, (m) => stamp(m, 2));

  const documentId = uuid(rng);
  const events: Uint8Array[] = [];
  const event = (target: string, type: number, build: (w: PbWriter) => void) =>
    events.push(new PbWriter().string(1, target).message(type, build).finish());

  // 30: Dokument
  event(documentId, 30, (w) => {
    w.string(1, documentId)
      .message(2, (m) => stamp(m.string(1, input.title), 2))
      .message(3, (m) => stamp(m.string(1, uuid(rng)), 2))
      .message(6, (m) => stamp(m.string(1, "P"), 2))
      .message(7, (m) => stamp(m.string(1, uuid(rng)), 2))
      .string(9, "de_DE")
      .double(10, tick())
      .string(11, uuid(rng))
      .varint(13, deviceId)
      .varint(14, hlc)
      .string(17, "")
      .string(18, "");
    wrappedStamp(w, 19);
    w.varint(20, SCHEMA_VERSION);
  });

  // 6 + 105: Hintergrund-PDFs als Anhänge
  const attachmentFiles: Record<string, Uint8Array> = {};
  const attachmentIndex: Uint8Array[] = [];
  const searchIndex: Uint8Array[] = [];
  const searchFiles: Record<string, Uint8Array> = {};
  const attachmentIds = new Map<string, string>();
  for (const [key, bg] of Object.entries(input.backgrounds)) {
    const attId = uuid(rng);
    const fileId = uuid(rng);
    attachmentIds.set(key, attId);
    attachmentFiles[`attachments/${fileId}`] = bg.pdf;
    attachmentIndex.push(
      new PbWriter().string(1, attId).string(2, `attachments/${fileId}`).finish(),
    );
    searchIndex.push(
      new PbWriter().string(1, attId).string(2, `search/${attId}`).varint(3, 1).finish(),
    );
    // leerer Suchindex wie bei Essentials-Papier: {2: 1, 3: ""}
    searchFiles[`search/${attId}`] = joinRecords([
      new PbWriter().varint(2, 1).string(3, "").finish(),
    ]);
    event(attId, 6, (w) =>
      w
        .string(1, attId)
        .string(2, fileId)
        .varint(5, bg.pdf.length)
        .string(6, documentId)
        .double(10, tick())
        .string(11, uuid(rng))
        .message(12, (m) => m.varint(1, 1).varint(2, bg.pageCount))
        .varint(14, deviceId)
        .varint(15, hlc)
        .varint(16, SCHEMA_VERSION),
    );
  }

  const notesFiles: Record<string, Uint8Array> = {};
  const notesIndex: Uint8Array[] = [];
  const pageIds: { pageId: string; notesId: string; hasInk: boolean }[] = [];
  let sequence = 1;

  input.pages.forEach((page, pageIndex) => {
    const attId = attachmentIds.get(page.background);
    if (!attId) throw new RangeError(`unknown background ${page.background}`);
    const layerId = uuid(rng);
    const pageId = uuid(rng);
    const notesId = nextId(pageId);

    // 2: Papier-Layer (PDF-Hintergrund, wie importiertes Dokument)
    event(layerId, 2, (w) => {
      w.string(1, documentId)
        .string(2, layerId)
        .string(4, attId)
        .varint(5, page.pdfPage)
        .message(8, (m) =>
          m.float(1, mmToGoodnotes(page.widthMm)).float(2, mmToGoodnotes(page.heightMm)),
        )
        .double(10, tick())
        .string(11, uuid(rng));
      wrappedStamp(w, 12);
      wrappedStamp(w, 13);
      w.varint(15, deviceId).varint(16, hlc);
      wrappedStamp(w, 17);
      wrappedStamp(w, 19);
      w.varint(21, SCHEMA_VERSION);
    });

    // 54: Seite
    event(pageId, 54, (w) => {
      w.string(1, documentId)
        .string(2, pageId)
        .message(3, (m) => stamp(m.string(1, layerId), 2))
        .message(4, (m) => stamp(m.string(1, `O${String(pageIndex).padStart(5, "0")}`), 2))
        .double(10, tick())
        .string(11, uuid(rng))
        .varint(13, deviceId)
        .varint(14, hlc)
        .varint(15, SCHEMA_VERSION)
        .message(17, (m) =>
          stamp(
            m.message(1, (c) =>
              c.message(2, (pair) =>
                pair
                  .message(1, (rgba) =>
                    rgba.float(1, 0.8666667).float(2, 0.8666667).float(3, 0.8666667).float(4, 1),
                  )
                  .message(2, (rgba) => rgba.float(1, 1).float(2, 1).float(3, 1).float(4, 1)),
              ),
            ),
            2,
          ),
        );
    });

    // Striche → notes/<notesId>
    const records: Uint8Array[] = [];
    page.strokes.forEach((stroke, i) => {
      const id = uuid(rng);
      const widthUnits = mmToGoodnotes(stroke.widthMm ?? input.pen.widthMm);
      const pts = simplify(
        stroke.points.map((p) => ({ x: mmToGoodnotes(p.x), y: mmToGoodnotes(p.y) })),
        mmToGoodnotes(input.simplifyMm ?? 0.2),
      );
      const geometry = encodeAppleLz4(encodeBallpoint(pointsToBallpoint(pts, widthUnits)));
      const color = parseColor(stroke.color ?? input.pen.color);
      const versionCounter = 2;
      const versionTag = u32();
      records.push(
        new PbWriter()
          .string(1, id)
          .message(2, (m) => m.varint(1, versionCounter).varint(2, versionTag))
          .varint(8, deviceId)
          .varint(9, sequence++)
          .varint(14, 5381)
          .varint(16, SCHEMA_VERSION)
          .finish(),
      );
      records.push(
        new PbWriter()
          .message(7, (s) => {
            s.string(1, id).bytes(2, geometry);
            s.message(4, (c) => {
              if (color.r) c.float(1, color.r);
              if (color.g) c.float(2, color.g);
              if (color.b) c.float(3, color.b);
              c.float(4, 1);
            });
            s.string(6, "")
              .message(7, (m) => m.message(1, (k) => k.varint(1, i + 1).varint(2, u32())))
              .string(9, "")
              .message(15, (m) => m.varint(1, versionCounter).varint(2, versionTag))
              .string(20, "")
              .varint(21, SCHEMA_VERSION);
          })
          .finish(),
      );
    });
    notesFiles[`notes/${notesId}`] = records.length ? joinRecords(records) : new Uint8Array(0);
    notesIndex.push(new PbWriter().string(1, notesId).string(2, `notes/${notesId}`).finish());
    pageIds.push({ pageId, notesId, hasInk: records.length > 0 });
  });

  // 105 (PDF-Suchindex) je Anhang
  for (const attId of attachmentIds.values()) {
    event(attId, 105, (w) =>
      w
        .string(2, documentId)
        .string(3, attId)
        .double(10, tick())
        .string(11, uuid(rng))
        .varint(13, deviceId)
        .varint(14, hlc)
        .varint(15, SCHEMA_VERSION),
    );
  }

  // 10: Seiten eingefügt, danach 104/102/104 je Seite (Notes-Version, Ink-Link)
  for (const { pageId } of pageIds) {
    event(documentId, 10, (w) =>
      w
        .string(1, documentId)
        .string(2, pageId)
        .string(3, `PagingViewServiceUpdater:${uuid(rng)}`)
        .double(10, tick())
        .string(11, uuid(rng))
        .varint(13, deviceId)
        .varint(14, hlc)
        .varint(15, SCHEMA_VERSION),
    );
  }
  const notesVersion = (notesId: string) =>
    event(notesId, 104, (w) =>
      w
        .string(1, documentId)
        .string(2, notesId)
        .double(10, tick())
        .string(11, uuid(rng))
        .string(13, "de_DE")
        .varint(14, 1)
        .string(15, uuid(rng))
        .varint(17, deviceId)
        .varint(18, hlc)
        .varint(19, SCHEMA_VERSION),
    );
  for (const { notesId, hasInk } of pageIds) {
    notesVersion(notesId);
    if (hasInk) {
      event(notesId, 102, (w) =>
        w
          .string(1, notesId)
          .double(10, tick())
          .string(11, uuid(rng))
          .varint(13, deviceId)
          .varint(14, hlc)
          .varint(15, SCHEMA_VERSION)
          .string(16, documentId),
      );
      notesVersion(notesId);
    }
  }

  // ZIP in der Reihenfolge der Golden Files
  // ZIP (DOS-Zeit) kann nur 1980–2099; Event-Zeitstempel behalten den Originalwert
  const mtime = new Date(Math.min(ZIP_MAX_TIME, Math.max(ZIP_MIN_TIME, now)));
  const entries: Record<string, Uint8Array> = {
    "document.info.pb": new Uint8Array(0),
    "index.search.pb": joinRecords(searchIndex),
    "index.notes.pb": joinRecords(notesIndex),
    ...searchFiles,
    ...notesFiles,
    "index.events.pb": joinRecords(events),
    "thumbnail.jpg": input.thumbnail ?? blankThumbnail(),
    "index.attachments.pb": joinRecords(attachmentIndex),
    ...attachmentFiles,
    "schema.pb": new PbWriter().varint(1, SCHEMA_VERSION).finish(),
  };
  return zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, [v, { mtime }]])), {
    level: 6,
  });
}
