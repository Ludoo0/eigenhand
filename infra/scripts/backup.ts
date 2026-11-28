/**
 * Backup: Postgres-Dump (pg_dump -Fc im Container) + MinIO-Spiegel (mc im Container, als tar),
 * optional AES-256-GCM-verschlüsselt (BACKUP_PASSPHRASE), mit Manifest (Hashes, Zeilenzahlen) und
 * Aufbewahrung (BACKUP_RETENTION_DAYS). Aufruf: bun run backup
 *
 * Ergebnis: <BACKUP_DIR>/<YYYYMMDD-HHMMSS>/{db.dump[.enc], minio.tar[.enc], keys.json[.enc], manifest.json}
 * keys.json = Inhalt von account_keys (ADR-0017), getrennt vom Dump; geshredderte Konten werden bei jedem
 * Lauf aus allen Backups entfernt. Ohne BACKUP_PASSPHRASE: Warnung, Bund im Klartext (nur DEKs, mit dem
 * Master-Key umhüllt, der nie im Backup liegt); BACKUP_REQUIRE_PASSPHRASE=1 verweigert das Backup stattdessen.
 * Status für das Monitoring: <BACKUP_DIR>/last-backup.json (ok/fehler + Zeitpunkt).
 */
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  fetchKeyring,
  fetchShredded,
  filterKeyring,
  formatShred,
  keyringFileName,
  serializeKeyring,
  sha256Bytes,
  shredBackups,
} from "./keyring.ts";
import {
  type Cfg,
  encryptFile,
  loadCfg,
  type Manifest,
  pgToolArgs,
  resolveTargets,
  rowCounts,
  run,
  STAMP_RE,
  sha256File,
  stamp,
  stampToDate,
} from "./lib.ts";
import { remoteRetention, remoteShred, uploadBackup } from "./remote.ts";
import { mirrorToTar } from "./s3.ts";

const MIRROR = "/tmp/gng-backup-mirror";

async function dumpPostgres(cfg: Cfg, pg: string, dest: string) {
  await run(
    pgToolArgs(cfg, pg, "pg_dump", [
      "-Fc",
      "--no-owner",
      // ADR-0017: Schlüsselbund getrennt als keys.json[.enc] sichern, nie im Dump
      "--exclude-table-data=account_keys",
      cfg.dbName,
    ]),
    { stdoutFile: dest },
  );
}

/** Spiegelt den Bucket im MinIO-Container, liefert die Objektzahl und schreibt ein tar. */
async function mirrorMinio(cfg: Cfg, minio: string, dest: string): Promise<number> {
  if (cfg.mode === "direct") return mirrorToTar(cfg.s3, tmpdir(), dest);
  const exec = (script: string, out?: string) =>
    run(
      [
        "docker",
        "exec",
        "-e",
        `MC_HOST_local=http://${encodeURIComponent(cfg.s3Key)}:${encodeURIComponent(cfg.s3Secret)}@localhost:9000`,
        minio,
        "sh",
        "-c",
        script,
      ],
      out ? { stdoutFile: out } : {},
    );
  try {
    await exec(
      `rm -rf ${MIRROR} && mkdir -p ${MIRROR} && mc mirror --quiet local/${cfg.bucket} ${MIRROR} 1>&2`,
    );
    const n = await exec(`find ${MIRROR} -type f | wc -l`);
    await exec(`tar -C ${MIRROR} -cf - .`, dest);
    return Number(n.stdout.trim());
  } finally {
    await exec(`rm -rf ${MIRROR}`).catch(() => {});
  }
}

async function applyRetention(cfg: Cfg): Promise<string[]> {
  const cutoff = Date.now() - cfg.retentionDays * 86_400_000;
  const removed: string[] = [];
  for (const name of await readdir(cfg.backupDir)) {
    if (STAMP_RE.test(name) && stampToDate(name).getTime() < cutoff) {
      await rm(join(cfg.backupDir, name), { recursive: true, force: true });
      removed.push(name);
    }
  }
  return removed;
}

async function main() {
  const cfg = loadCfg();
  const root = resolve(cfg.backupDir);
  await mkdir(root, { recursive: true });
  const status = (ok: boolean, detail: string) =>
    writeFile(
      join(root, "last-backup.json"),
      JSON.stringify({ ok, at: new Date().toISOString(), detail }, null, 2),
    );
  const name = stamp();
  const tmp = join(root, `${name}.partial`);
  try {
    const { pg, minio } = await resolveTargets(cfg);
    if (cfg.remote && !cfg.passphrase)
      throw new Error(
        "BACKUP_S3_* gesetzt, aber BACKUP_PASSPHRASE fehlt: Upload unverschlüsselter Backups ist verboten",
      );
    await rm(tmp, { recursive: true, force: true });
    await mkdir(tmp, { recursive: true });

    const rows = await rowCounts(cfg, pg, cfg.dbName);
    await dumpPostgres(cfg, pg, join(tmp, "db.dump"));
    const objects = await mirrorMinio(cfg, minio, join(tmp, "minio.tar"));

    // Schlüsselbund NACH dem Dump lesen: ein zwischenzeitlich angelegter Schlüssel fehlt sonst im Bund
    // (Handschrift nicht lesbar); ein Schlüssel ohne Konto im Dump wird beim Restore übersprungen.
    const shredded = await fetchShredded(cfg, pg, cfg.dbName);
    const fetched = await fetchKeyring(cfg, pg, cfg.dbName);
    const ring = fetched ? filterKeyring(fetched, shredded).ring : undefined;
    if (ring) rows["public.account_keys"] = ring.keys.length;
    if (
      ring &&
      ring.keys.length > 0 &&
      !cfg.passphrase &&
      process.env.BACKUP_REQUIRE_PASSPHRASE === "1"
    ) {
      throw new Error(
        "BACKUP_REQUIRE_PASSPHRASE=1, aber BACKUP_PASSPHRASE fehlt: Backup mit Schlüsselbund verweigert",
      );
    }

    const files: Manifest["files"] = {};
    if (ring) {
      const kf = keyringFileName(Boolean(cfg.passphrase));
      const blob = serializeKeyring(ring, cfg.passphrase);
      await writeFile(join(tmp, kf), blob);
      files[kf] = { bytes: blob.length, sha256: sha256Bytes(blob) };
    } else {
      console.warn(
        "WARNUNG: Tabelle account_keys fehlt (Migration 0005 nicht angewendet), kein Schlüsselbund im Backup.",
      );
    }
    for (const f of ["db.dump", "minio.tar"]) {
      let path = join(tmp, f);
      if (cfg.passphrase) {
        await encryptFile(path, `${path}.enc`, cfg.passphrase);
        await rm(path);
        path = `${path}.enc`;
      }
      files[`${f}${cfg.passphrase ? ".enc" : ""}`] = {
        bytes: (await stat(path)).size,
        sha256: await sha256File(path),
      };
    }
    if (!cfg.passphrase) {
      console.warn(
        "WARNUNG: BACKUP_PASSPHRASE nicht gesetzt, Backup liegt UNVERSCHLÜSSELT vor (nur auf verschlüsselter Platte/BitLocker ablegen).",
      );
    }
    const manifest: Manifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      db: cfg.dbName,
      bucket: cfg.bucket,
      encrypted: Boolean(cfg.passphrase),
      files,
      rows,
      objects,
      ...(ring ? { keys: ring.keys.length } : {}),
    };
    await writeFile(join(tmp, "manifest.json"), JSON.stringify(manifest, null, 2));
    await rename(tmp, join(root, name));
    const removed = await applyRetention(cfg);
    // Crypto-Shredding in allen vorhandenen Backups (inkl. des neuen)
    const shred = await shredBackups(root, shredded, cfg.passphrase);
    console.log(formatShred(shred));
    for (const f of shred.failed) console.warn(`WARNUNG Shredding ${f.backup}: ${f.reason}`);
    if (shred.failed.length > 0) {
      throw new Error(
        `Shredding fehlgeschlagen in ${shred.failed.length} Backup(s): ${shred.failed.map((f) => f.backup).join(", ")}`,
      );
    }
    let remoteInfo = "";
    if (cfg.remote) {
      const n = await uploadBackup(cfg.remote, join(root, name), name);
      const rr = await remoteRetention(cfg.remote, cfg.retentionDays);
      console.log(await remoteShred(cfg.remote, shredded, cfg.passphrase, tmpdir()));
      remoteInfo = `; Remote: ${n} Dateien hochgeladen, ${rr.length} alte entfernt`;
    }
    const tables = Object.keys(rows).length;
    const total = Object.values(rows).reduce((a, b) => a + b, 0);
    const detail = `${name}: ${tables} Tabellen, ${total} Zeilen, ${objects} Objekte${cfg.passphrase ? ", verschlüsselt" : ""}; entfernt (Aufbewahrung): ${removed.length}${remoteInfo}`;
    await status(true, detail);
    console.log(`Backup OK ${join(root, name)}\n  ${detail}`);
  } catch (e) {
    await rm(tmp, { recursive: true, force: true }).catch(() => {});
    const msg = e instanceof Error ? e.message : String(e);
    await status(false, msg).catch(() => {});
    console.error(`Backup FEHLGESCHLAGEN: ${msg}`);
    process.exit(1);
  }
}

await main();
