/**
 * Schlüsselbund (ADR-0017 §2): Inhalt von `account_keys` wird nicht im pg_dump gesichert, sondern als
 * `keys.json[.enc]` neben dem Dump. Konten aus `shredded_accounts` werden bei jedem Backup-Lauf aus allen
 * vorhandenen Backups entfernt (Crypto-Shredding). Reine Logik (filterKeyring, shredBackups) ist DB-frei testbar.
 */
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  type Cfg,
  decryptBytes,
  encryptBytes,
  type Manifest,
  psqlArgs,
  run,
  STAMP_RE,
} from "./lib.ts";

export interface KeyRow {
  account_id: string;
  /** base64 des wrapped_dek (bytea). */
  wrapped_dek: string;
  kek_id: string;
  created_at: string;
}

export interface Keyring {
  version: 1;
  exportedAt: string;
  keys: KeyRow[];
}

export function keyringFileName(encrypted: boolean): string {
  return encrypted ? "keys.json.enc" : "keys.json";
}

/** Entfernt Schlüssel der geshredderten Konten; liefert das neue Bund und die Zahl entfernter Schlüssel. */
export function filterKeyring(
  ring: Keyring,
  shredded: ReadonlySet<string>,
): { ring: Keyring; removed: number } {
  const keys = ring.keys.filter((k) => !shredded.has(k.account_id.toLowerCase()));
  return { ring: { ...ring, keys }, removed: ring.keys.length - keys.length };
}

export function parseKeyring(data: Uint8Array): Keyring {
  const ring = JSON.parse(Buffer.from(data).toString("utf8")) as Keyring;
  if (ring.version !== 1 || !Array.isArray(ring.keys)) throw new Error("ungültiger Schlüsselbund");
  return ring;
}

export function serializeKeyring(ring: Keyring, passphrase: string | undefined): Buffer {
  const json = Buffer.from(JSON.stringify(ring));
  return passphrase ? encryptBytes(json, passphrase) : json;
}

export function sha256Bytes(data: Uint8Array): string {
  return new Bun.CryptoHasher("sha256").update(data).digest("hex");
}

async function writeAtomic(path: string, data: Uint8Array | string) {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, path);
}

/** Liest den Schlüsselbund eines Backup-Ordners; undefined bei Backups ohne Schlüsselbund (vor ADR-0017). */
export async function readKeyring(
  dir: string,
  manifest: Manifest,
  passphrase: string | undefined,
): Promise<Keyring | undefined> {
  const name = keyringFileName(manifest.encrypted);
  if (!manifest.files[name] && manifest.keys === undefined) return undefined;
  const raw = await readFile(join(dir, name));
  if (!manifest.encrypted) return parseKeyring(raw);
  if (!passphrase) throw new Error("Schlüsselbund ist verschlüsselt: BACKUP_PASSPHRASE setzen");
  return parseKeyring(decryptBytes(raw, passphrase));
}

export interface ShredResult {
  scanned: number;
  /** Backups, in denen mindestens ein Schlüssel entfernt wurde. */
  touched: number;
  keysRemoved: number;
  /** Backups ohne Schlüsselbund (Format vor ADR-0017). */
  withoutKeyring: number;
  /** Backups, die nicht bearbeitet werden konnten (Grund je Backup). */
  failed: { backup: string; reason: string }[];
}

/** Entfernt `shredded` aus keys.json[.enc] aller Backups unter `root`; schreibt Datei und Manifest atomar. */
export async function shredBackups(
  root: string,
  shredded: ReadonlySet<string>,
  passphrase: string | undefined,
): Promise<ShredResult> {
  const res: ShredResult = {
    scanned: 0,
    touched: 0,
    keysRemoved: 0,
    withoutKeyring: 0,
    failed: [],
  };
  const ids = new Set([...shredded].map((s) => s.toLowerCase()));
  for (const name of (await readdir(root)).filter((n) => STAMP_RE.test(n)).sort()) {
    const dir = join(root, name);
    res.scanned++;
    try {
      const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
      const ring = await readKeyring(dir, manifest, passphrase);
      if (!ring) {
        res.withoutKeyring++;
        continue;
      }
      if (ids.size === 0) continue;
      const { ring: next, removed } = filterKeyring(ring, ids);
      if (removed === 0) continue;
      const file = keyringFileName(manifest.encrypted);
      const blob = serializeKeyring(next, manifest.encrypted ? passphrase : undefined);
      manifest.files[file] = { bytes: blob.length, sha256: sha256Bytes(blob) };
      manifest.keys = next.keys.length;
      if (manifest.rows["public.account_keys"] !== undefined) {
        manifest.rows["public.account_keys"] = Math.max(
          0,
          manifest.rows["public.account_keys"] - removed,
        );
      }
      await writeAtomic(join(dir, file), blob);
      await writeAtomic(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
      res.touched++;
      res.keysRemoved += removed;
    } catch (e) {
      res.failed.push({ backup: name, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  return res;
}

export function formatShred(r: ShredResult): string {
  return `Shredding: ${r.keysRemoved} Schlüssel in ${r.touched} von ${r.scanned} Backup(s) entfernt${r.withoutKeyring ? `, ${r.withoutKeyring} ohne Schlüsselbund (vor ADR-0017)` : ""}${r.failed.length ? `, ${r.failed.length} FEHLER` : ""}`;
}

// --- Datenbankzugriff (psql im Container) ---

async function tableExists(cfg: Cfg, pg: string, db: string, table: string): Promise<boolean> {
  const r = await run(
    psqlArgs(cfg, pg, db, ["-At", "-c", `select to_regclass('public.${table}') is not null`]),
  );
  return r.stdout.trim() === "t";
}

/** Konten-IDs aus shredded_accounts (leer, wenn die Tabelle noch fehlt). */
export async function fetchShredded(cfg: Cfg, pg: string, db: string): Promise<Set<string>> {
  if (!(await tableExists(cfg, pg, db, "shredded_accounts"))) return new Set();
  const r = await run(
    psqlArgs(cfg, pg, db, ["-At", "-c", "select account_id from shredded_accounts"]),
  );
  return new Set(
    r.stdout
      .split("\n")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Inhalt von account_keys; undefined, wenn die Tabelle fehlt (Schema vor Migration 0005). */
export async function fetchKeyring(cfg: Cfg, pg: string, db: string): Promise<Keyring | undefined> {
  if (!(await tableExists(cfg, pg, db, "account_keys"))) return undefined;
  const sql = `select coalesce(json_agg(json_build_object('account_id', account_id, 'wrapped_dek', replace(encode(wrapped_dek, 'base64'), E'\\n', ''), 'kek_id', kek_id, 'created_at', created_at) order by account_id), '[]'::json) from account_keys`;
  const r = await run(psqlArgs(cfg, pg, db, ["-At", "-c", sql]));
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    keys: JSON.parse(r.stdout.trim() || "[]") as KeyRow[],
  };
}

/**
 * Spielt den Schlüsselbund in account_keys ein (nach pg_restore). Schlüssel ohne Konto in der DB werden
 * übersprungen (FK) und gezählt. Liefert { inserted, skipped }.
 */
export async function importKeyring(
  cfg: Cfg,
  pg: string,
  db: string,
  ring: Keyring,
): Promise<{ inserted: number; skipped: number }> {
  if (ring.keys.length === 0) return { inserted: 0, skipped: 0 };
  const json = JSON.stringify(ring.keys).replaceAll("$", "\\u0024");
  const sql = `with src as (select * from json_to_recordset($gngkeys$${json}$gngkeys$::json) as t(account_id uuid, wrapped_dek text, kek_id text, created_at timestamptz)), ins as (insert into account_keys (account_id, wrapped_dek, kek_id, created_at) select s.account_id, decode(s.wrapped_dek, 'base64'), s.kek_id, s.created_at from src s where exists (select 1 from accounts a where a.id = s.account_id) on conflict do nothing returning 1) select (select count(*) from ins) || '|' || (select count(*) from src);\n`;
  const args = psqlArgs(cfg, pg, db, ["-At", "-f", "-"]);
  args.splice(2, 0, "-i");
  const tmp = join(process.env.TEMP ?? process.env.TMPDIR ?? ".", `gng-keys-${Date.now()}.sql`);
  await writeFile(tmp, sql);
  try {
    const r = await run(args, { stdin: Bun.file(tmp) });
    const [ins, total] = r.stdout.trim().split("|").map(Number);
    return { inserted: ins ?? 0, skipped: (total ?? 0) - (ins ?? 0) };
  } finally {
    await rm(tmp, { force: true });
  }
}
