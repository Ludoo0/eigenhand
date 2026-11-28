/**
 * Restore und Restore-Test.
 *
 *   bun run restore:test [<Backup-Ordner>|latest]
 *     Prüft Hashes, stellt den Dump in die Wegwerf-DB „gng_restore_test“ und das MinIO-tar in den
 *     Wegwerf-Bucket „gng-restore-test“ wieder her, vergleicht Zeilen- und Objektzahlen mit dem
 *     Manifest und räumt wieder auf. Exit-Code 1 bei Abweichung (REQ-NFR-033).
 *
 *   bun run restore -- <Backup-Ordner|latest> --db <neue-db> [--bucket <bucket>]
 *     Echte Wiederherstellung in eine NEUE Datenbank (existiert sie schon, Abbruch) bzw. einen Bucket.
 */
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openDek, parseMasterKey } from "./dek.ts";
import { importKeyring, type Keyring, readKeyring } from "./keyring.ts";
import {
  type Cfg,
  decryptFile,
  loadCfg,
  type Manifest,
  pgToolArgs,
  psqlArgs,
  resolveTargets,
  rowCounts,
  run,
  STAMP_RE,
  sha256File,
} from "./lib.ts";
import { ensureBucket, removeBucket, restoreFromTar } from "./s3.ts";

const TEST_DB = "gng_restore_test";
const TEST_BUCKET = "gng-restore-test";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function resolveBackup(cfg: Cfg, wanted: string | undefined): Promise<string> {
  const root = resolve(cfg.backupDir);
  if (wanted && wanted !== "latest") return resolve(wanted);
  const names = (await readdir(root)).filter((n) => STAMP_RE.test(n)).sort();
  const last = names.at(-1);
  if (!last) throw new Error(`kein Backup in ${root}`);
  return join(root, last);
}

async function dbExists(cfg: Cfg, pg: string, db: string): Promise<boolean> {
  const r = await run(
    psqlArgs(cfg, pg, "postgres", ["-At", "-c", `select 1 from pg_database where datname='${db}'`]),
  );
  return r.stdout.trim() === "1";
}

async function restoreDb(cfg: Cfg, pg: string, db: string, dumpPath: string) {
  await run(psqlArgs(cfg, pg, "postgres", ["-c", `create database "${db}"`]));
  await run(
    pgToolArgs(cfg, pg, "pg_restore", ["-d", db, "--no-owner", "--exit-on-error"], { stdin: true }),
    { stdin: Bun.file(dumpPath) },
  );
}

async function restoreBucket(
  cfg: Cfg,
  minio: string,
  bucket: string,
  tarPath: string,
  work: string,
): Promise<number> {
  if (cfg.mode === "direct") {
    const target = { ...cfg.s3, bucket };
    await ensureBucket(target);
    return restoreFromTar(target, work, tarPath);
  }
  const dir = "/tmp/gng-restore-extract";
  const exec = (script: string, stdin?: string) =>
    run(
      [
        "docker",
        "exec",
        ...(stdin ? ["-i"] : []),
        "-e",
        `MC_HOST_local=http://${encodeURIComponent(cfg.s3Key)}:${encodeURIComponent(cfg.s3Secret)}@localhost:9000`,
        minio,
        "sh",
        "-c",
        script,
      ],
      stdin ? { stdin: Bun.file(stdin) } : {},
    );
  try {
    await exec(`rm -rf ${dir} && mkdir -p ${dir} && tar -C ${dir} -xf -`, tarPath);
    await exec(
      `mc mb --ignore-existing local/${bucket} && mc mirror --quiet ${dir} local/${bucket} 1>&2`,
    );
    const n = await exec(`mc ls -r local/${bucket} | wc -l`);
    return Number(n.stdout.trim());
  } finally {
    await exec(`rm -rf ${dir}`).catch(() => {});
  }
}

/**
 * Stichprobe (ADR-0017 §2): entschlüsselt bis zu 3 DEKs des Bundes mit dem Master-Key aus der .env über das
 * Krypto-Modul der API. Ohne DATA_MASTER_KEY übersprungen (kein Fehler). Liefert false bei Fehlschlag.
 */
async function sampleUnwrap(ring: Keyring): Promise<boolean> {
  if (ring.keys.length === 0) return true;
  const mk = process.env.DATA_MASTER_KEY;
  if (!mk) {
    console.log("Stichprobe Entschlüsselung übersprungen: DATA_MASTER_KEY nicht gesetzt");
    return true;
  }
  const master = parseMasterKey(mk);
  let ok = 0;
  for (const k of ring.keys.slice(0, 3)) {
    try {
      const dek = openDek(master, k.account_id, Buffer.from(k.wrapped_dek, "base64"));
      if (dek.length === 32) ok++;
    } catch {}
  }
  const n = Math.min(3, ring.keys.length);
  console.log(
    `Stichprobe Entschlüsselung: ${ok} von ${n} Datenschlüsseln mit DATA_MASTER_KEY lesbar ${ok === n ? "ok" : "DIFF"}`,
  );
  return ok === n;
}

async function main() {
  const cfg = loadCfg();
  const test = process.argv.includes("--test");
  const wanted = process.argv
    .slice(2)
    .find((a) => !a.startsWith("--") && a !== arg("db") && a !== arg("bucket"));
  const dir = await resolveBackup(cfg, wanted);
  const manifest = (await Bun.file(join(dir, "manifest.json")).json()) as Manifest;
  const db = test ? TEST_DB : arg("db");
  const bucket = test ? TEST_BUCKET : arg("bucket");
  if (!db) throw new Error("--db <neue-db> angeben (oder restore:test)");
  if (db === cfg.dbName || db === "gng" || db === "postgres") {
    throw new Error(`Ziel-DB „${db}“ ist geschützt (Quelle/Produktivdaten)`);
  }
  if (test && !db.startsWith("gng_restore")) throw new Error("Testmodus nur mit gng_restore*");

  console.log(
    `Backup: ${dir} (${manifest.createdAt}, DB ${manifest.db}, verschlüsselt: ${manifest.encrypted})`,
  );
  const { pg, minio } = await resolveTargets(cfg);
  const work = await mkdtemp(join(tmpdir(), "gng-restore-"));
  let failed = false;
  try {
    // 1) Integrität
    for (const [f, meta] of Object.entries(manifest.files)) {
      const got = await sha256File(join(dir, f));
      if (got !== meta.sha256)
        throw new Error(`Hash von ${f} stimmt nicht (Manifest ${meta.sha256}, Ist ${got})`);
    }
    console.log(`Integrität OK (${Object.keys(manifest.files).length} Dateien, SHA-256)`);

    const plain = async (base: string): Promise<string> => {
      if (!manifest.encrypted) return join(dir, base);
      if (!cfg.passphrase) throw new Error("Backup ist verschlüsselt: BACKUP_PASSPHRASE setzen");
      const out = join(work, base);
      await decryptFile(join(dir, `${base}.enc`), out, cfg.passphrase);
      return out;
    };

    // 2) Datenbank
    if (await dbExists(cfg, pg, db)) {
      if (!test) throw new Error(`Ziel-DB „${db}“ existiert bereits – bitte neuen Namen wählen`);
      await run(psqlArgs(cfg, pg, "postgres", ["-c", `drop database "${db}" with (force)`]));
    }
    await restoreDb(cfg, pg, db, await plain("db.dump"));
    console.log(`Datenbank „${db}“ wiederhergestellt`);

    // Schlüsselbund (ADR-0017): nach pg_restore in account_keys einspielen
    const ring = await readKeyring(dir, manifest, cfg.passphrase);
    if (ring) {
      const { inserted, skipped } = await importKeyring(cfg, pg, db, ring);
      console.log(
        `Schlüsselbund: ${inserted} von ${ring.keys.length} Schlüsseln eingespielt${skipped ? `, ${skipped} übersprungen (Konto fehlt in der DB)` : ""}`,
      );
      if (test && (inserted !== ring.keys.length || inserted !== (manifest.keys ?? inserted))) {
        console.log(
          `  DIFF Schlüsselzahl: Manifest ${manifest.keys ?? "-"}, Bund ${ring.keys.length}, eingespielt ${inserted}`,
        );
        failed = true;
      }
      if (test && !(await sampleUnwrap(ring))) failed = true;
    } else {
      console.log("Backup ohne Schlüsselbund (Format vor ADR-0017), nichts einzuspielen");
    }

    if (test) {
      const got = await rowCounts(cfg, pg, db);
      const names = [...new Set([...Object.keys(manifest.rows), ...Object.keys(got)])].sort();
      let diff = 0;
      let total = 0;
      for (const n of names) {
        const want = manifest.rows[n];
        const have = got[n];
        total += have ?? 0;
        const ok = want === have;
        if (!ok) diff++;
        console.log(
          `  ${ok ? "ok  " : "DIFF"} ${n.padEnd(36)} Manifest ${want ?? "-"}  Restore ${have ?? "-"}`,
        );
      }
      console.log(
        `Zeilenvergleich: ${names.length} Tabellen, ${total} Zeilen, ${diff} Abweichung(en)`,
      );
      if (diff > 0) failed = true;
    }

    // 3) MinIO
    if (bucket) {
      const n = await restoreBucket(cfg, minio, bucket, await plain("minio.tar"), work);
      const ok = n === manifest.objects;
      console.log(
        `MinIO-Bucket „${bucket}“: ${n} Objekte (Manifest ${manifest.objects}) ${ok ? "ok" : "DIFF"}`,
      );
      if (!ok) failed = true;
    }
  } catch (e) {
    failed = true;
    console.error(`Restore FEHLGESCHLAGEN: ${e instanceof Error ? e.message : e}`);
  } finally {
    if (test) {
      await run(
        psqlArgs(cfg, pg, "postgres", ["-c", `drop database if exists "${db}" with (force)`]),
        {
          allowFail: true,
        },
      );
      if (cfg.mode === "direct") {
        await removeBucket(cfg.s3, TEST_BUCKET).catch(() => {});
      } else {
        await run(
          [
            "docker",
            "exec",
            "-e",
            `MC_HOST_local=http://${encodeURIComponent(cfg.s3Key)}:${encodeURIComponent(cfg.s3Secret)}@localhost:9000`,
            minio,
            "mc",
            "rb",
            "--force",
            `local/${TEST_BUCKET}`,
          ],
          { allowFail: true },
        );
      }
      console.log("Wegwerf-DB und -Bucket entfernt");
    }
    await rm(work, { recursive: true, force: true });
  }
  if (failed) process.exit(1);
  console.log(test ? "RESTORE-TEST BESTANDEN" : "Restore abgeschlossen");
}

await main();
