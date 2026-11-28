/**
 * Optionales Remote-Ziel für Backups (BACKUP_S3_*): lädt den (bereits verschlüsselten) Backup-Ordner in einen
 * S3-Bucket, räumt dort nach BACKUP_RETENTION_DAYS auf und entfernt geshredderte Schlüssel (ADR-0017) auch
 * aus keys.json.enc der Remote-Kopien. Layout: <prefix>/<YYYYMMDD-HHMMSS>/<datei>; manifest.json wird zuletzt
 * hochgeladen (Manifest vorhanden = Kopie vollständig).
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { formatShred, shredBackups } from "./keyring.ts";
import { STAMP_RE, stampToDate } from "./lib.ts";
import { client, listKeys, type S3Target } from "./s3.ts";

const base = (t: S3Target) => (t.prefix ? `${t.prefix}/` : "");

/** Gruppiert Schlüssel `<prefix>/<stamp>/<datei>` nach Backup-Stempel. */
export function groupByStamp(keys: string[], prefix: string): Map<string, string[]> {
  const pre = prefix ? `${prefix}/` : "";
  const out = new Map<string, string[]>();
  for (const k of keys) {
    if (!k.startsWith(pre)) continue;
    const [stamp, ...rest] = k.slice(pre.length).split("/");
    if (!stamp || rest.length === 0 || !STAMP_RE.test(stamp)) continue;
    out.set(stamp, [...(out.get(stamp) ?? []), k]);
  }
  return out;
}

export async function uploadBackup(t: S3Target, dir: string, name: string): Promise<number> {
  const c = client(t);
  const files = (await readdir(dir)).sort((a, b) =>
    a === "manifest.json" ? 1 : b === "manifest.json" ? -1 : 0,
  );
  for (const f of files) await c.write(`${base(t)}${name}/${f}`, Bun.file(join(dir, f)));
  return files.length;
}

/** Löscht Remote-Backups, die älter als `retentionDays` sind. Liefert die Stempel. */
export async function remoteRetention(t: S3Target, retentionDays: number): Promise<string[]> {
  const c = client(t);
  const cutoff = Date.now() - retentionDays * 86_400_000;
  const removed: string[] = [];
  for (const [stamp, keys] of groupByStamp(await listKeys(t, base(t)), t.prefix)) {
    if (stampToDate(stamp).getTime() >= cutoff) continue;
    for (const k of keys) await c.delete(k);
    removed.push(stamp);
  }
  return removed;
}

/**
 * Crypto-Shredding in Remote-Kopien: lädt manifest.json und keys.json[.enc] jedes Remote-Backups, wendet
 * `shredBackups` darauf an und lädt geänderte Dateien zurück. Liefert die Zusammenfassung (wie lokal).
 */
export async function remoteShred(
  t: S3Target,
  shredded: ReadonlySet<string>,
  passphrase: string | undefined,
  workDir: string,
): Promise<string> {
  const c = client(t);
  const root = join(workDir, "remote-shred");
  await rm(root, { recursive: true, force: true });
  await mkdir(root, { recursive: true });
  try {
    const before = new Map<string, Map<string, Buffer>>();
    for (const [stamp, keys] of groupByStamp(await listKeys(t, base(t)), t.prefix)) {
      const wanted = keys.filter((k) => /\/(manifest\.json|keys\.json(\.enc)?)$/.test(k));
      if (!wanted.some((k) => k.endsWith("/manifest.json"))) continue; // unvollständig
      await mkdir(join(root, stamp), { recursive: true });
      const files = new Map<string, Buffer>();
      for (const k of wanted) {
        const name = k.slice(k.lastIndexOf("/") + 1);
        const data = Buffer.from(await c.file(k).arrayBuffer());
        await writeFile(join(root, stamp, name), data);
        files.set(name, data);
      }
      before.set(stamp, files);
    }
    const res = await shredBackups(root, shredded, passphrase);
    for (const [stamp, files] of before) {
      for (const name of [...files.keys()].sort((a) => (a === "manifest.json" ? 1 : -1))) {
        const now = await readFile(join(root, stamp, name));
        if (!now.equals(files.get(name) as Buffer))
          await c.write(`${base(t)}${stamp}/${name}`, now);
      }
    }
    for (const f of res.failed) console.warn(`WARNUNG Remote-Shredding ${f.backup}: ${f.reason}`);
    if (res.failed.length > 0)
      throw new Error(`Remote-Shredding fehlgeschlagen in ${res.failed.length} Backup(s)`);
    return `Remote ${formatShred(res)}`;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
