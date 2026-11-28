/**
 * Envelope Encryption (ADR-0017 §1): Master-Key (`DATA_MASTER_KEY`) umhüllt je Konto einen Datenschlüssel
 * (DEK, Tabelle `account_keys`); der DEK verschlüsselt Striche und Objekte mit AES-256-GCM.
 *
 * Chiffrat-Format: `0x01` ‖ IV(12) ‖ Ciphertext ‖ Tag(16). Die AAD bindet den Ort
 * (`sample_cells:<id>`, `glyph_variants:<id>`, `obj:<storageKey>`, `dek:<accountId>`).
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Stroke } from "@gng/ink-core";
import { eq, isNotNull, sql } from "drizzle-orm";
import { type Db, schema } from "../db/index.ts";

export const FORMAT_VERSION = 0x01;
export const KEK_ID = "k1";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MIN_SEALED = 1 + IV_BYTES + TAG_BYTES;

/** Der Schlüssel eines Kontos fehlt (nie angelegt oder geshreddert): Daten sind nicht lesbar. */
export class KeyUnavailableError extends Error {
  constructor(accountId: string, why: string) {
    super(`Datenschlüssel für Konto ${accountId} nicht verfügbar: ${why}`);
    this.name = "KeyUnavailableError";
  }
}

/** Das Chiffrat ist beschädigt, manipuliert oder gehört an einen anderen Ort (falsche AAD). */
export class DecryptError extends Error {
  constructor(aad: string) {
    super(`Entschlüsselung fehlgeschlagen (${aad})`);
    this.name = "DecryptError";
  }
}

/** AAD-Schema (ADR-0017 §1). */
export const aad = {
  sampleCell: (id: string) => `sample_cells:${id}`,
  glyphVariant: (id: string) => `glyph_variants:${id}`,
  object: (storageKey: string) => `obj:${storageKey}`,
  dek: (accountId: string) => `dek:${accountId}`,
};

/** Master-Key aus base64 (genau 32 Byte); wirft bei ungültigem Wert. */
export function parseMasterKey(b64: string): Buffer {
  const trimmed = b64.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) throw new Error("DATA_MASTER_KEY ist kein base64.");
  const key = Buffer.from(trimmed, "base64");
  if (key.length !== 32) throw new Error("DATA_MASTER_KEY muss 32 Byte (base64) lang sein.");
  return key;
}

export const isValidMasterKey = (b64: string): boolean => {
  try {
    parseMasterKey(b64);
    return true;
  } catch {
    return false;
  }
};

/** Erkennt unser Chiffrat-Format (erstes Byte 0x01; PDF/ZIP beginnen nie mit 0x01). */
export const isSealed = (bytes: Uint8Array): boolean =>
  bytes.length >= MIN_SEALED && bytes[0] === FORMAT_VERSION;

/** Verschlüsselt mit einem 32-Byte-Schlüssel (zufälliger IV je Aufruf). */
export function sealWithKey(key: Uint8Array, aadText: string, plain: Uint8Array): Uint8Array {
  const iv = randomBytes(IV_BYTES);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aadText, "utf8"));
  const ct = Buffer.concat([c.update(plain), c.final()]);
  const out = new Uint8Array(1 + IV_BYTES + ct.length + TAG_BYTES);
  out[0] = FORMAT_VERSION;
  out.set(iv, 1);
  out.set(ct, 1 + IV_BYTES);
  out.set(c.getAuthTag(), 1 + IV_BYTES + ct.length);
  return out;
}

export function openWithKey(key: Uint8Array, aadText: string, sealed: Uint8Array): Uint8Array {
  if (!isSealed(sealed)) throw new DecryptError(aadText);
  try {
    const iv = sealed.subarray(1, 1 + IV_BYTES);
    const tag = sealed.subarray(sealed.length - TAG_BYTES);
    const ct = sealed.subarray(1 + IV_BYTES, sealed.length - TAG_BYTES);
    const d = createDecipheriv("aes-256-gcm", key, iv);
    d.setAAD(Buffer.from(aadText, "utf8"));
    d.setAuthTag(tag);
    return new Uint8Array(Buffer.concat([d.update(ct), d.final()]));
  } catch {
    throw new DecryptError(aadText);
  }
}

export interface DataCrypto {
  /** Verschlüsselt für ein Konto; legt den DEK lazy an. Wirft für geshredderte Konten. */
  seal(accountId: string, aadText: string, plain: Uint8Array): Promise<Uint8Array>;
  /** Entschlüsselt; wirft `KeyUnavailableError` ohne Schlüssel und `DecryptError` bei falscher AAD/Manipulation. */
  open(accountId: string, aadText: string, sealed: Uint8Array): Promise<Uint8Array>;
  sealJson(accountId: string, aadText: string, value: unknown): Promise<Uint8Array>;
  openJson<T>(accountId: string, aadText: string, sealed: Uint8Array): Promise<T>;
  /** Legt den DEK an (falls nötig), z. B. für die Migration. */
  ensureKey(accountId: string): Promise<void>;
  /** Verwirft den Prozess-Cache (nach dem Shredding, im Test). */
  forget(accountId?: string): void;
}

export interface DataCryptoOptions {
  /** Lebensdauer eines DEK im Prozess-Cache (Standard 10 min). */
  cacheTtlMs?: number;
  now?: () => number;
}

/** Erzeugt das Krypto-Modul auf einer DB (`account_keys`, `shredded_accounts`) und einem Master-Key. */
export function createDataCrypto(
  db: Db,
  masterKey: Uint8Array,
  opts: DataCryptoOptions = {},
): DataCrypto {
  if (masterKey.length !== 32) throw new Error("Master-Key muss 32 Byte lang sein.");
  const ttl = opts.cacheTtlMs ?? 10 * 60_000;
  const now = opts.now ?? Date.now;
  const cache = new Map<string, { dek: Uint8Array; at: number }>();
  const { accountKeys, shreddedAccounts } = schema;

  const unwrap = (accountId: string, row: { wrappedDek: Uint8Array; kekId: string }) => {
    if (row.kekId !== KEK_ID)
      throw new KeyUnavailableError(accountId, `unbekannte Schlüssel-ID ${row.kekId}`);
    return openWithKey(masterKey, aad.dek(accountId), row.wrappedDek);
  };

  async function readKey(accountId: string): Promise<Uint8Array | null> {
    const [row] = await db.select().from(accountKeys).where(eq(accountKeys.accountId, accountId));
    return row ? unwrap(accountId, row) : null;
  }

  async function getDek(accountId: string, create: boolean): Promise<Uint8Array> {
    const hit = cache.get(accountId);
    if (hit && now() - hit.at < ttl) return hit.dek;
    let dek = await readKey(accountId);
    if (!dek) {
      if (!create) throw new KeyUnavailableError(accountId, "kein Schlüssel vorhanden");
      const [gone] = await db
        .select()
        .from(shreddedAccounts)
        .where(eq(shreddedAccounts.accountId, accountId));
      if (gone) throw new KeyUnavailableError(accountId, "Konto wurde gelöscht");
      const fresh = new Uint8Array(randomBytes(32));
      // Race-sicher: parallele Prozesse legen höchstens einen Schlüssel an, alle lesen danach dieselbe Zeile.
      await db
        .insert(accountKeys)
        .values({
          accountId,
          wrappedDek: sealWithKey(masterKey, aad.dek(accountId), fresh),
          kekId: KEK_ID,
        })
        .onConflictDoNothing();
      dek = await readKey(accountId);
      if (!dek) throw new KeyUnavailableError(accountId, "Schlüssel konnte nicht angelegt werden");
    }
    cache.set(accountId, { dek, at: now() });
    return dek;
  }

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const seal: DataCrypto["seal"] = async (accountId, aadText, plain) =>
    sealWithKey(await getDek(accountId, true), aadText, plain);
  const open: DataCrypto["open"] = async (accountId, aadText, sealed) =>
    openWithKey(await getDek(accountId, false), aadText, sealed);
  return {
    seal,
    open,
    sealJson: (accountId, aadText, value) =>
      seal(accountId, aadText, enc.encode(JSON.stringify(value))),
    async openJson<T>(accountId: string, aadText: string, sealed: Uint8Array) {
      return JSON.parse(dec.decode(await open(accountId, aadText, sealed))) as T;
    },
    async ensureKey(accountId) {
      await getDek(accountId, true);
    },
    forget(accountId) {
      if (accountId) cache.delete(accountId);
      else cache.clear();
    },
  };
}

// ---------------------------------------------------------------------------
// Helfer für Striche und Objekte
// ---------------------------------------------------------------------------

type StrokeRow = { strokesEnc: Uint8Array | null; strokes: Stroke[] | null };

/** Striche einer Zeile lesen: `strokes_enc` entschlüsseln, sonst Fallback auf den Klartext (Altbestand). */
export async function readStrokes(
  crypto: DataCrypto,
  accountId: string,
  aadText: string,
  row: StrokeRow,
): Promise<Stroke[]> {
  if (row.strokesEnc) return crypto.openJson<Stroke[]>(accountId, aadText, row.strokesEnc);
  return row.strokes ?? [];
}

export const sealStrokes = (
  crypto: DataCrypto,
  accountId: string,
  aadText: string,
  strokes: Stroke[],
): Promise<Uint8Array> => crypto.sealJson(accountId, aadText, strokes);

/** Objekt (Export, Datenexport) für MinIO verschlüsseln (AAD `obj:<storageKey>`). */
export const sealObject = (
  crypto: DataCrypto,
  accountId: string,
  storageKey: string,
  bytes: Uint8Array,
): Promise<Uint8Array> => crypto.seal(accountId, aad.object(storageKey), bytes);

/** Objekt lesen; nicht verschlüsselte Altobjekte (kein Chiffrat-Präfix) kommen unverändert zurück. */
export async function openObject(
  crypto: DataCrypto,
  accountId: string,
  storageKey: string,
  bytes: Uint8Array,
): Promise<Uint8Array> {
  if (!isSealed(bytes)) return bytes;
  return crypto.open(accountId, aad.object(storageKey), bytes);
}

/** Anzahl Zeilen mit Klartext-Strichen (noch nicht migriert), getrennt nach Tabelle. */
export async function countPlaintextRows(
  db: Db,
): Promise<{ sampleCells: number; glyphVariants: number; total: number }> {
  const [a] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.sampleCells)
    .where(isNotNull(schema.sampleCells.strokes));
  const [b] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.glyphVariants)
    .where(isNotNull(schema.glyphVariants.strokes));
  const sampleCells = a?.n ?? 0;
  const glyphVariants = b?.n ?? 0;
  return { sampleCells, glyphVariants, total: sampleCells + glyphVariants };
}
