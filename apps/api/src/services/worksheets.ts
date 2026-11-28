/**
 * Arbeitsblätter: Speicherschlüssel, Magic-Byte-Erkennung und Ausgabeformate (ADR-0018).
 * Die API parst keine Dateien (nur Größe und Magic Bytes); Parsing läuft im Worker. Alle Objekte liegen
 * verschlüsselt unter `worksheets/<accountId>/<worksheetId>/…` (ADR-0017, AAD `obj:<key>`).
 */
import {
  type Field,
  ProblemCode,
  UPLOAD_LIMITS,
  type Worksheet,
  type WorksheetSummary,
} from "@gng/api-contract";
import { and, eq, sql } from "drizzle-orm";
import { type DataCrypto, openObject, sealObject } from "../crypto/index.ts";
import { type Db, schema } from "../db/index.ts";
import { notFound, ProblemError } from "../errors.ts";
import { inAccount } from "../scope.ts";
import type { Storage } from "../storage.ts";

export type SniffedKind = "pdf" | "jpeg" | "png" | "webp" | "heic" | "unknown";

/** Breiten der vorberechneten Seitenbilder (WebP); `?w=` wählt die kleinste Breite >= w, sonst die größte. */
export const PAGE_IMAGE_WIDTHS = [512, 1024, 2048] as const;
export const DEFAULT_RASTER_WIDTH = 1024;

export const worksheetPrefix = (accountId: string, worksheetId: string) =>
  `worksheets/${accountId}/${worksheetId}/`;
export const quarantineKey = (accountId: string, worksheetId: string, i: number, ext: string) =>
  `${worksheetPrefix(accountId, worksheetId)}quarantine/${i}.${ext}`;
export const normalizedPdfKey = (accountId: string, worksheetId: string) =>
  `${worksheetPrefix(accountId, worksheetId)}normalized.pdf`;
export const photoKey = (accountId: string, worksheetId: string, n: number) =>
  `${worksheetPrefix(accountId, worksheetId)}photos/${n}.jpg`;
export const pageImageKey = (accountId: string, worksheetId: string, n: number, width: number) =>
  `${worksheetPrefix(accountId, worksheetId)}pages/${n}-${width}.webp`;

const EXT = { pdf: "pdf", jpeg: "jpg", png: "png", webp: "webp" } as const;
export const MIME = {
  pdf: "application/pdf",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;
export type KnownKind = keyof typeof EXT;
export const extOf = (k: KnownKind) => EXT[k];

const ascii = (b: Uint8Array, start: number, len: number) => {
  let s = "";
  for (let i = start; i < start + len && i < b.length; i++) s += String.fromCharCode(b[i] ?? 0);
  return s;
};

/** Magic Bytes (nie Endung oder Content-Type); HEIC/HEIF erkennt die ftyp-Marke (UPLOAD_LIMITS.image.heicBrands). */
export function sniffKind(b: Uint8Array): SniffedKind {
  if (b.length < 4) return "unknown";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (ascii(b, 0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
  if (ascii(b, 4, 4) === "ftyp") {
    const brands = new Set<string>([
      ...UPLOAD_LIMITS.image.heicBrands,
      "heim",
      "heis",
      "hevx",
      "msf1",
    ]);
    const major = ascii(b, 8, 4);
    if (brands.has(major)) return "heic";
    const size = ((b[0] ?? 0) << 24) | ((b[1] ?? 0) << 16) | ((b[2] ?? 0) << 8) | (b[3] ?? 0);
    let heic = false;
    let avif = major === "avif" || major === "avis";
    for (let o = 16; o + 4 <= Math.min(size, b.length, 64); o += 4) {
      const x = ascii(b, o, 4);
      if (x === "avif" || x === "avis") avif = true;
      else if (brands.has(x) && x !== "mif1" && x !== "msf1") heic = true;
    }
    return heic && !avif ? "heic" : "unknown";
  }
  if (ascii(b, 0, Math.min(1024, b.length)).includes("%PDF-")) return "pdf";
  return "unknown";
}

type WsRow = typeof schema.worksheets.$inferSelect;
type FieldRow = typeof schema.worksheetFields.$inferSelect;

export async function getWorksheetOr404(db: Db, accountId: string, id: string): Promise<WsRow> {
  const [w] = await db
    .select()
    .from(schema.worksheets)
    .where(inAccount(schema.worksheets, accountId, eq(schema.worksheets.id, id)));
  if (!w) throw notFound("Arbeitsblatt nicht gefunden.");
  return w;
}

/** Bedingung: Seite verwendet dieses Arbeitsblatt als Hintergrund (Index `pages_worksheet_idx`). */
export const usesWorksheet = (id: string) =>
  sql`${schema.pages.background}->>'worksheetId' = ${id}`;

/** Anzahl Dokumente, die das Arbeitsblatt als Seitenhintergrund verwenden. */
export async function usedByDocuments(db: Db, accountId: string, id: string): Promise<number> {
  const rows = await db
    .selectDistinct({ d: schema.pages.documentId })
    .from(schema.pages)
    .where(inAccount(schema.pages, accountId, usesWorksheet(id)));
  return rows.length;
}

export function worksheetOut(w: WsRow, used: number): Worksheet {
  return {
    id: w.id,
    originalName: w.originalName,
    mime: w.mime,
    sizeBytes: w.sizeBytes,
    pageCount: w.pageCount,
    pages: w.pagesMeta.map((p) => ({
      widthMm: p.widthMm,
      heightMm: p.heightMm,
      hasVectorLines: p.hasVectorLines,
      ...(p.snap && { snap: p.snap }),
      ...(p.isPhoto && { isPhoto: true }),
      ...(p.suggestedCorners && {
        suggestedCorners: p.suggestedCorners as NonNullable<
          Worksheet["pages"][number]["suggestedCorners"]
        >,
      }),
    })),
    analysisStatus: w.analysisStatus,
    ...(w.analysisError && { analysisError: w.analysisError.slice(0, 300) }),
    usedByDocuments: used,
    createdAt: w.createdAt.toISOString(),
  };
}

export const summaryOut = (w: WsRow, used: number): WorksheetSummary => ({
  id: w.id,
  originalName: w.originalName,
  mime: w.mime,
  pageCount: w.pageCount,
  analysisStatus: w.analysisStatus,
  usedByDocuments: used,
  createdAt: w.createdAt.toISOString(),
});

export const fieldOut = (f: FieldRow): Field => ({
  id: f.id,
  worksheetId: f.worksheetId,
  pageIndex: f.pageIndex,
  kind: f.kind,
  rect: f.rect,
  linePitchMm: f.linePitchMm,
  source: f.source,
  status: f.status,
  confidence: f.confidence,
  orderIndex: f.orderIndex,
});

type ObjDeps = { storage: Storage; dataCrypto: DataCrypto };

/** Verschlüsselt ablegen (Quarantäne, normalisiertes PDF, Seitenbilder, Fotos). */
export async function putSealed(
  deps: ObjDeps,
  accountId: string,
  key: string,
  bytes: Uint8Array,
  contentType = "application/octet-stream",
): Promise<void> {
  await deps.storage.put(
    key,
    await sealObject(deps.dataCrypto, accountId, key, bytes),
    contentType,
  );
}

export async function getSealed(
  deps: ObjDeps,
  accountId: string,
  key: string,
): Promise<Uint8Array> {
  return openObject(deps.dataCrypto, accountId, key, await deps.storage.get(key));
}

/** Alle Objekte eines Arbeitsblatts (Präfixliste plus bekannte Schlüssel aus der Zeile). */
export async function worksheetObjectKeys(
  storage: Storage,
  w: Pick<WsRow, "accountId" | "id" | "storageKey" | "normalizedPdfKey" | "pagesMeta">,
): Promise<string[]> {
  const keys = new Set<string>([w.storageKey]);
  if (w.normalizedPdfKey) keys.add(w.normalizedPdfKey);
  for (const p of w.pagesMeta) {
    if (p.rasterKey) keys.add(p.rasterKey);
    if (p.photoKey) keys.add(p.photoKey);
  }
  try {
    for (const k of await storage.list(worksheetPrefix(w.accountId, w.id))) keys.add(k);
  } catch {
    // Liste nicht möglich: nur bekannte Schlüssel
  }
  return [...keys];
}

/** Lädt das normalisierte PDF (entschlüsselt) für den Export. */
export async function loadWorksheetPdf(
  deps: ObjDeps & { db: Db },
  accountId: string,
  worksheetId: string,
): Promise<{ pdf: Uint8Array; pageCount: number }> {
  const [w] = await deps.db
    .select()
    .from(schema.worksheets)
    .where(and(eq(schema.worksheets.accountId, accountId), eq(schema.worksheets.id, worksheetId)));
  if (!w || !w.normalizedPdfKey || w.analysisStatus === "failed")
    throw new ProblemError(
      422,
      ProblemCode.validationFailed,
      "Das Arbeitsblatt ist nicht verfügbar oder nicht analysiert.",
    );
  // Seitenzahl aus den Metadaten der Analyse (nach der Normalisierung), nie die 0 des frischen Uploads
  const pageCount = w.pagesMeta.length || w.pageCount;
  return { pdf: await getSealed(deps, accountId, w.normalizedPdfKey), pageCount };
}

type SnapshotFields = NonNullable<import("../db/schema.ts").ExportSnapshot["fields"]>;

/**
 * Feld-Boxen für den Export: Felder (nicht abgelehnt) der Arbeitsblattseiten eines Dokuments, mit
 * `pageIndex` = Position der Dokumentseite und durchlaufender Lesereihenfolge. Kommt dieselbe
 * Arbeitsblattseite mehrfach vor, bekommt nur das erste Vorkommen Felder.
 */
export async function snapshotFields(
  db: Db,
  accountId: string,
  docPages: {
    position: number;
    background: { kind: string; worksheetId?: string; pageIndex?: number };
  }[],
): Promise<SnapshotFields> {
  const wsIds = [
    ...new Set(docPages.map((p) => p.background.worksheetId).filter((x): x is string => !!x)),
  ];
  if (wsIds.length === 0) return [];
  const rows = await db
    .select()
    .from(schema.worksheetFields)
    .where(
      inAccount(
        schema.worksheetFields,
        accountId,
        sql`${schema.worksheetFields.worksheetId} in (${sql.join(
          wsIds.map((i) => sql`${i}::uuid`),
          sql`, `,
        )})`,
        sql`${schema.worksheetFields.status} <> 'rejected'`,
      ),
    );
  const out: SnapshotFields = [];
  const used = new Set<string>();
  let order = 0;
  for (const p of [...docPages].sort((a, b) => a.position - b.position)) {
    const { worksheetId, pageIndex } = p.background;
    if (!worksheetId || pageIndex === undefined) continue;
    const key = `${worksheetId}:${pageIndex}`;
    if (used.has(key)) continue;
    used.add(key);
    const mine = rows
      .filter((f) => f.worksheetId === worksheetId && f.pageIndex === pageIndex)
      .sort((a, b) => a.orderIndex - b.orderIndex || (a.id < b.id ? -1 : 1));
    for (const f of mine)
      out.push({
        id: f.id,
        pageIndex: p.position,
        kind: f.kind,
        rect: f.rect,
        linePitchMm: f.linePitchMm,
        order: order++,
      });
  }
  return out;
}
