/**
 * Backup: Postgres-Dump (pg_dump -Fc im Container) + MinIO-Spiegel (mc im Container, als tar),
 * optional AES-256-GCM-verschlüsselt (BACKUP_PASSPHRASE), mit Manifest (Hashes, Zeilenzahlen) und
 * Aufbewahrung (BACKUP_RETENTION_DAYS). Aufruf: bun run backup
 *
 * Ergebnis: <BACKUP_DIR>/<YYYYMMDD-HHMMSS>/{db.dump[.enc], minio.tar[.enc], manifest.json}
 * Status für das Monitoring: <BACKUP_DIR>/last-backup.json (ok/fehler + Zeitpunkt).
 */
import { mkdir, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  type Cfg,
  containerOf,
  encryptFile,
  loadCfg,
  type Manifest,
  rowCounts,
  run,
  STAMP_RE,
  sha256File,
  stamp,
  stampToDate,
} from "./lib.ts";

const MIRROR = "/tmp/gng-backup-mirror";

async function dumpPostgres(cfg: Cfg, pg: string, dest: string) {
  await run(
    [
      "docker",
      "exec",
      "-e",
      `PGPASSWORD=${cfg.pgPassword}`,
      pg,
      "pg_dump",
      "-U",
      cfg.pgUser,
      "-Fc",
      "--no-owner",
      cfg.dbName,
    ],
    { stdoutFile: dest },
  );
}

/** Spiegelt den Bucket im MinIO-Container, liefert die Objektzahl und schreibt ein tar. */
async function mirrorMinio(cfg: Cfg, minio: string, dest: string): Promise<number> {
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
    const [pg, minio] = await Promise.all([containerOf("postgres"), containerOf("minio")]);
    await rm(tmp, { recursive: true, force: true });
    await mkdir(tmp, { recursive: true });

    const rows = await rowCounts(cfg, pg, cfg.dbName);
    await dumpPostgres(cfg, pg, join(tmp, "db.dump"));
    const objects = await mirrorMinio(cfg, minio, join(tmp, "minio.tar"));

    const files: Manifest["files"] = {};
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
    };
    await writeFile(join(tmp, "manifest.json"), JSON.stringify(manifest, null, 2));
    await rename(tmp, join(root, name));
    const removed = await applyRetention(cfg);
    const tables = Object.keys(rows).length;
    const total = Object.values(rows).reduce((a, b) => a + b, 0);
    const detail = `${name}: ${tables} Tabellen, ${total} Zeilen, ${objects} Objekte${cfg.passphrase ? ", verschlüsselt" : ""}; entfernt (Aufbewahrung): ${removed.length}`;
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
