/**
 * Gemeinsame Helfer für Backup, Restore und Monitoring (Bun, nur Docker CLI nötig, keine Host-Tools).
 * Läuft mit `bun --env-file=.env ...` (siehe package.json-Scripts).
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import type { S3Target } from "./s3.ts";

export interface Cfg {
  pgUser: string;
  pgPassword: string;
  /** DB-Name aus DATABASE_URL (Quelle der Sicherung). */
  dbName: string;
  s3Key: string;
  s3Secret: string;
  bucket: string;
  backupDir: string;
  retentionDays: number;
  passphrase: string | undefined;
  /**
   * `docker` (Standard, Entwicklung): pg_dump/psql laufen per `docker exec` im Postgres-Container; Objekte immer über die S3-API (ADR-0023).
   * `direct` (Backup-Container in Produktion): pg_dump/psql/pg_restore direkt über das Netz.
   */
  mode: "docker" | "direct";
  pgHost: string;
  pgPort: string;
  /** Datenbucket (Quelle der Sicherung) im Direktmodus. */
  s3: S3Target;
  /** Optionales Remote-Ziel (BACKUP_S3_*); nur mit BACKUP_PASSPHRASE. */
  remote: S3Target | undefined;
}

export function loadCfg(env: Record<string, string | undefined> = process.env): Cfg {
  const url = new URL(env.DATABASE_URL ?? "postgres://gng:gng@localhost:5432/gng");
  const mode = env.BACKUP_MODE === "direct" ? "direct" : "docker";
  const remote =
    env.BACKUP_S3_BUCKET && env.BACKUP_S3_ENDPOINT
      ? {
          endpoint: env.BACKUP_S3_ENDPOINT,
          accessKey: env.BACKUP_S3_ACCESS_KEY ?? "",
          secretKey: env.BACKUP_S3_SECRET_KEY ?? "",
          bucket: env.BACKUP_S3_BUCKET,
          region: env.BACKUP_S3_REGION || "us-east-1",
          prefix: (env.BACKUP_S3_PREFIX ?? "eigenhand-backups").replace(/^\/+|\/+$/g, ""),
        }
      : undefined;
  return {
    pgUser: decodeURIComponent(url.username || env.POSTGRES_USER || "gng"),
    pgPassword: decodeURIComponent(url.password || env.POSTGRES_PASSWORD || "gng"),
    dbName: url.pathname.replace(/^\//, "") || "gng",
    s3Key: env.S3_ACCESS_KEY ?? "gng",
    s3Secret: env.S3_SECRET_KEY ?? "gng-dev-secret",
    bucket: env.S3_BUCKET ?? "gng",
    backupDir: env.BACKUP_DIR || "./backups",
    retentionDays: Number(env.BACKUP_RETENTION_DAYS || 14),
    passphrase: env.BACKUP_PASSPHRASE || undefined,
    mode,
    pgHost: url.hostname || "localhost",
    pgPort: url.port || "5432",
    s3: {
      endpoint: env.S3_ENDPOINT ?? "http://localhost:9000",
      accessKey: env.S3_ACCESS_KEY ?? "gng",
      secretKey: env.S3_SECRET_KEY ?? "gng-dev-secret",
      bucket: env.S3_BUCKET ?? "gng",
      region: env.S3_REGION || "us-east-1",
      prefix: "",
    },
    remote,
  };
}

/** Ziel der Sicherung: Postgres-Container-ID im Dockermodus, leer im Direktmodus (Objekte laufen immer über die S3-API). */
export async function resolveTargets(cfg: Cfg): Promise<{ pg: string }> {
  if (cfg.mode === "direct") return { pg: "" };
  return { pg: await containerOf("postgres") };
}

/** Findet den laufenden Compose-Container eines Dienstes (Projekt „gng“). */
export async function containerOf(service: string): Promise<string> {
  const r = await run([
    "docker",
    "ps",
    "-q",
    "--filter",
    "label=com.docker.compose.project=gng",
    "--filter",
    `label=com.docker.compose.service=${service}`,
  ]);
  const id = r.stdout.trim().split(/\s+/)[0];
  if (!id)
    throw new Error(`the container of service "${service}" is not running (bun run infra:up)`);
  return id;
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Befehl samt Umgebungsvariablen (Geheimnisse gehören hierher, nie in die Argumente). */
export interface Cmd {
  cmd: string[];
  env?: Record<string, string>;
}

const SECRET_ARG_RE = /^([A-Za-z0-9_]*(?:PASS|SECRET|KEY|TOKEN)[A-Za-z0-9_]*)=.*$/is;

/** Maskiert `NAME=wert`-Argumente mit geheimen Namen und bekannte Geheimwerte in Freitext. */
export function redact(text: string, secrets: string[] = []): string {
  let out = text;
  for (const s of secrets) if (s.length >= 3) out = out.split(s).join("***");
  return out;
}

export function redactArgs(cmd: string[]): string[] {
  return cmd.map((a) => a.replace(SECRET_ARG_RE, "$1=***"));
}

export async function run(
  cmdOrSpec: string[] | Cmd,
  opts: {
    stdin?: Bun.BunFile;
    stdoutFile?: string;
    allowFail?: boolean;
    env?: Record<string, string>;
  } = {},
): Promise<RunResult> {
  const spec: Cmd = Array.isArray(cmdOrSpec) ? { cmd: cmdOrSpec } : cmdOrSpec;
  const cmd = spec.cmd;
  const env = { ...spec.env, ...opts.env };
  const proc = Bun.spawn(cmd, {
    stdin: opts.stdin ?? "ignore",
    stdout: opts.stdoutFile ? Bun.file(opts.stdoutFile) : "pipe",
    stderr: "pipe",
    env: { ...process.env, ...env },
  });
  const [stdout, stderr, code] = await Promise.all([
    opts.stdoutFile ? Promise.resolve("") : new Response(proc.stdout as ReadableStream).text(),
    new Response(proc.stderr as ReadableStream).text(),
    proc.exited,
  ]);
  if (code !== 0 && !opts.allowFail) {
    const secrets = Object.values(env);
    const head = redactArgs(cmd).slice(0, 4).join(" ");
    throw new Error(
      `${redact(head, secrets)} … exited with ${code}: ${redact(stderr.trim().slice(0, 500), secrets)}`,
    );
  }
  return { code, stdout, stderr };
}

/**
 * Ein Postgres-Werkzeug (psql, pg_dump, pg_restore): Dockermodus per `docker exec` im Postgres-Container,
 * Direktmodus lokal mit `-h/-p`. Das Passwort steht nur in `env` (PGPASSWORD), nie in den Argumenten
 * (Prozessliste, Fehlermeldungen). `stdin`: Eingabe wird durchgereicht.
 */
export function pgToolArgs(
  cfg: Cfg,
  container: string,
  tool: string,
  toolArgs: string[],
  opts: { stdin?: boolean } = {},
): Cmd {
  const env = { PGPASSWORD: cfg.pgPassword };
  if (cfg.mode === "direct") {
    return {
      cmd: [tool, "-h", cfg.pgHost, "-p", cfg.pgPort, "-U", cfg.pgUser, ...toolArgs],
      env,
    };
  }
  return {
    cmd: [
      "docker",
      "exec",
      ...(opts.stdin ? ["-i"] : []),
      "-e",
      "PGPASSWORD",
      container,
      tool,
      "-U",
      cfg.pgUser,
      ...toolArgs,
    ],
    env,
  };
}

/** psql; Passwort per Umgebung, nie in der Kommandozeile des Zielprozesses. */
export function psqlArgs(
  cfg: Cfg,
  container: string,
  db: string,
  extra: string[],
  opts: { stdin?: boolean } = {},
): Cmd {
  return pgToolArgs(
    cfg,
    container,
    "psql",
    ["-d", db, "-v", "ON_ERROR_STOP=1", "-X", ...extra],
    opts,
  );
}

/** Exakte Zeilenzahlen aller Basistabellen in public und pgboss. */
export async function rowCounts(
  cfg: Cfg,
  container: string,
  db: string,
): Promise<Record<string, number>> {
  const sql = `select table_schema || '.' || table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text::bigint from information_schema.tables where table_schema in ('public','pgboss') and table_type='BASE TABLE' order by 1`;
  const r = await run(psqlArgs(cfg, container, db, ["-At", "-F", "|", "-c", sql]));
  const out: Record<string, number> = {};
  for (const line of r.stdout.split("\n")) {
    const [name, n] = line.trim().split("|");
    if (name && n !== undefined) out[name] = Number(n);
  }
  return out;
}

export function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash("sha256");
    createReadStream(path)
      .on("data", (d) => h.update(d))
      .on("end", () => resolve(h.digest("hex")))
      .on("error", reject);
  });
}

// --- Verschlüsselung: AES-256-GCM, Schlüssel per scrypt aus BACKUP_PASSPHRASE ---
// Dateiformat: "GNGENC1\0" (8) | salt (16) | iv (12) | Ciphertext | GCM-Tag (16)
const MAGIC = Buffer.from("GNGENC1\0");

export async function encryptFile(src: string, dest: string, passphrase: string): Promise<void> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const out = createWriteStream(dest);
  out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(createReadStream(src), cipher, out, { end: false });
  await new Promise<void>((res, rej) => {
    out.on("error", rej);
    out.end(cipher.getAuthTag(), () => res());
  });
}

export async function decryptFile(src: string, dest: string, passphrase: string): Promise<void> {
  const fh = await open(src, "r");
  try {
    const { size } = await fh.stat();
    const head = Buffer.alloc(MAGIC.length + 28);
    await fh.read(head, 0, head.length, 0);
    if (!head.subarray(0, MAGIC.length).equals(MAGIC))
      throw new Error(`${src}: not in GNGENC1 format`);
    const salt = head.subarray(8, 24);
    const iv = head.subarray(24, 36);
    const tag = Buffer.alloc(16);
    await fh.read(tag, 0, 16, size - 16);
    const decipher = createDecipheriv("aes-256-gcm", scryptSync(passphrase, salt, 32), iv);
    decipher.setAuthTag(tag);
    await pipeline(
      createReadStream(src, { start: head.length, end: size - 17 }),
      decipher,
      createWriteStream(dest),
    );
  } finally {
    await fh.close();
  }
}

/** Wie `encryptFile`, aber für kleine Daten im Speicher (Schlüsselbund). Gleiches Dateiformat. */
export function encryptBytes(data: Uint8Array, passphrase: string): Buffer {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", scryptSync(passphrase, salt, 32), iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, body, cipher.getAuthTag()]);
}

export function decryptBytes(blob: Uint8Array, passphrase: string): Buffer {
  const buf = Buffer.from(blob);
  const head = MAGIC.length + 28;
  if (buf.length < head + 16 || !buf.subarray(0, MAGIC.length).equals(MAGIC))
    throw new Error("not in GNGENC1 format");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    scryptSync(passphrase, buf.subarray(8, 24), 32),
    buf.subarray(24, 36),
  );
  decipher.setAuthTag(buf.subarray(buf.length - 16));
  return Buffer.concat([decipher.update(buf.subarray(head, buf.length - 16)), decipher.final()]);
}

export interface Manifest {
  version: 1;
  createdAt: string;
  db: string;
  bucket: string;
  encrypted: boolean;
  files: Record<string, { bytes: number; sha256: string }>;
  rows: Record<string, number>;
  objects: number;
  /** Zahl der Schlüssel in keys.json[.enc] (ADR-0017); fehlt bei Backups vor ADR-0017. */
  keys?: number;
}

export const STAMP_RE = /^\d{8}-\d{6}$/;

export function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function stampToDate(s: string): Date {
  return new Date(
    Number(s.slice(0, 4)),
    Number(s.slice(4, 6)) - 1,
    Number(s.slice(6, 8)),
    Number(s.slice(9, 11)),
    Number(s.slice(11, 13)),
    Number(s.slice(13, 15)),
  );
}

/** Basisname des Objekt-tars im Backup: objects.tar (neu) oder minio.tar (Backups vor ADR-0023). */
export function objectsTarName(files: Record<string, unknown>): string {
  for (const base of ["objects.tar", "minio.tar"]) {
    if (base in files || `${base}.enc` in files) return base;
  }
  throw new Error("the backup contains no object archive (objects.tar / minio.tar)");
}
