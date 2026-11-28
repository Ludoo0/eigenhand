import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  filterKeyring,
  type KeyRow,
  type Keyring,
  keyringFileName,
  parseKeyring,
  readKeyring,
  serializeKeyring,
  sha256Bytes,
  shredBackups,
} from "./keyring.ts";
import { decryptBytes, encryptBytes, type Manifest } from "./lib.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const key = (id: string): KeyRow => ({
  account_id: id,
  wrapped_dek: Buffer.from(`dek-${id}`).toString("base64"),
  kek_id: "k1",
  created_at: "2026-11-28T10:00:00+00:00",
});
const ring = (...ids: string[]): Keyring => ({
  version: 1,
  exportedAt: "2026-11-28T10:00:00Z",
  keys: ids.map(key),
});

describe("filterKeyring", () => {
  test("entfernt nur geshredderte Konten", () => {
    const r = filterKeyring(ring(A, B, C), new Set([B]));
    expect(r.removed).toBe(1);
    expect(r.ring.keys.map((k) => k.account_id)).toEqual([A, C]);
  });
  test("ohne Treffer unverändert, IDs groß/klein egal", () => {
    expect(filterKeyring(ring(A), new Set([B])).removed).toBe(0);
    expect(filterKeyring(ring(A), new Set([A.toUpperCase().toLowerCase()])).removed).toBe(1);
  });
});

describe("Bytes-Verschlüsselung", () => {
  test("Roundtrip und falsche Passphrase", () => {
    const blob = encryptBytes(Buffer.from("hallo"), "pw");
    expect(decryptBytes(blob, "pw").toString()).toBe("hallo");
    expect(() => decryptBytes(blob, "falsch")).toThrow();
    expect(() => decryptBytes(Buffer.from("müll"), "pw")).toThrow();
  });
});

describe("shredBackups", () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "gng-shred-"));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function makeBackup(
    stamp: string,
    keys: Keyring | undefined,
    pass: string | undefined,
  ): Promise<string> {
    const dir = join(root, stamp);
    await mkdir(dir);
    const files: Manifest["files"] = {};
    const rows: Record<string, number> = { "public.user": 3 };
    const manifest: Manifest = {
      version: 1,
      createdAt: "2026-11-28T10:00:00Z",
      db: "gng",
      bucket: "gng",
      encrypted: Boolean(pass),
      files,
      rows,
      objects: 0,
    };
    if (keys) {
      const f = keyringFileName(Boolean(pass));
      const blob = serializeKeyring(keys, pass);
      await writeFile(join(dir, f), blob);
      files[f] = { bytes: blob.length, sha256: sha256Bytes(blob) };
      manifest.keys = keys.keys.length;
      rows["public.account_keys"] = keys.keys.length;
    }
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));
    return dir;
  }

  test("entfernt Schlüssel in allen Backups, aktualisiert Hash und Manifest", async () => {
    const d1 = await makeBackup("20261101-030000", ring(A, B), "pw");
    const d2 = await makeBackup("20261102-030000", ring(A, B, C), "pw");
    const res = await shredBackups(root, new Set([B]), "pw");
    expect(res).toMatchObject({ scanned: 2, touched: 2, keysRemoved: 2, failed: [] });
    for (const [d, n] of [
      [d1, 1],
      [d2, 2],
    ] as const) {
      const m = JSON.parse(await readFile(join(d, "manifest.json"), "utf8")) as Manifest;
      const blob = await readFile(join(d, "keys.json.enc"));
      expect(m.files["keys.json.enc"]).toEqual({ bytes: blob.length, sha256: sha256Bytes(blob) });
      expect(m.keys).toBe(n);
      expect(m.rows["public.account_keys"]).toBe(n);
      const r = parseKeyring(decryptBytes(blob, "pw"));
      expect(r.keys.some((k) => k.account_id === B)).toBe(false);
      expect((await readKeyring(d, m, "pw"))?.keys.length).toBe(n);
    }
    // keine temp-Dateien übrig
    expect((await readdir(d1)).sort()).toEqual(["keys.json.enc", "manifest.json"]);
  });

  test("idempotent: zweiter Lauf entfernt nichts mehr", async () => {
    await makeBackup("20261101-030000", ring(A, B), "pw");
    await shredBackups(root, new Set([B]), "pw");
    const again = await shredBackups(root, new Set([B]), "pw");
    expect(again).toMatchObject({ touched: 0, keysRemoved: 0 });
  });

  test("alte Backups ohne Schlüsselbund werden toleriert", async () => {
    await makeBackup("20261001-030000", undefined, "pw");
    await makeBackup("20261101-030000", ring(A), "pw");
    const res = await shredBackups(root, new Set([A]), "pw");
    expect(res).toMatchObject({ scanned: 2, withoutKeyring: 1, touched: 1, keysRemoved: 1 });
    expect(res.failed).toEqual([]);
  });

  test("unverschlüsselter Schlüsselbund (keys.json)", async () => {
    const d = await makeBackup("20261101-030000", ring(A, B), undefined);
    const res = await shredBackups(root, new Set([A]), undefined);
    expect(res.keysRemoved).toBe(1);
    expect(
      parseKeyring(await readFile(join(d, "keys.json"))).keys.map((k) => k.account_id),
    ).toEqual([B]);
  });

  test("falsche Passphrase: Fehler je Backup, Datei bleibt unverändert", async () => {
    const d = await makeBackup("20261101-030000", ring(A, B), "pw");
    const before = await readFile(join(d, "keys.json.enc"));
    const res = await shredBackups(root, new Set([A]), "falsch");
    expect(res.failed.length).toBe(1);
    expect(res.keysRemoved).toBe(0);
    expect((await readFile(join(d, "keys.json.enc"))).equals(before)).toBe(true);
  });

  test("ohne geshredderte Konten bleibt alles unberührt; fremde Ordner werden ignoriert", async () => {
    await makeBackup("20261101-030000", ring(A), "pw");
    await mkdir(join(root, "20261102-030000.partial"));
    const res = await shredBackups(root, new Set(), "pw");
    expect(res).toMatchObject({ scanned: 1, touched: 0, keysRemoved: 0 });
  });
});
