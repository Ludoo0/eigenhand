/**
 * S3-Zugriff für Backup/Restore im Direktmodus (Container ohne Docker-Socket, ohne `mc`): Bun.S3Client für
 * Objekte, ein kleiner SigV4-Aufruf nur für Bucket anlegen/löschen (Bun.S3Client kann das nicht).
 * Genutzt für den Datenbucket (BACKUP_MODE=direct) und das optionale Remote-Ziel (BACKUP_S3_*).
 */
import { createHash, createHmac } from "node:crypto";
import { mkdir, readdir } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { run } from "./lib.ts";

export interface S3Target {
  endpoint: string;
  accessKey: string;
  secretKey: string;
  bucket: string;
  region: string;
  /** Schlüssel-Präfix im Bucket ("" = Wurzel). */
  prefix: string;
}

export function client(t: S3Target): Bun.S3Client {
  return new Bun.S3Client({
    endpoint: t.endpoint,
    accessKeyId: t.accessKey,
    secretAccessKey: t.secretKey,
    bucket: t.bucket,
    region: t.region,
  });
}

/** Alle Schlüssel unter einem Präfix (paginiert). */
export async function listKeys(t: S3Target, prefix = ""): Promise<string[]> {
  const c = client(t);
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const r = await c.list({ prefix, continuationToken: token, maxKeys: 1000 });
    for (const o of r.contents ?? []) keys.push(o.key);
    token = r.isTruncated ? r.nextContinuationToken : undefined;
  } while (token);
  return keys;
}

const hmac = (key: Buffer | string, data: string) =>
  createHmac("sha256", key).update(data).digest();
const sha = (data: string) => createHash("sha256").update(data).digest("hex");

/** SigV4-signierte Anfrage ohne Body auf Bucket-Ebene (PUT = anlegen, DELETE = löschen). Pfad-Stil. */
async function bucketRequest(t: S3Target, method: "PUT" | "DELETE", bucket: string) {
  const url = new URL(`${t.endpoint.replace(/\/$/, "")}/${bucket}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const payloadHash = sha("");
  const headers = `host:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signed = "host;x-amz-content-sha256;x-amz-date";
  const canonical = [method, url.pathname, "", headers, signed, payloadHash].join("\n");
  const scope = `${date}/${t.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha(canonical)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${t.secretKey}`, date), t.region), "s3"), "aws4_request");
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return fetch(url, {
    method,
    headers: {
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      authorization: `AWS4-HMAC-SHA256 Credential=${t.accessKey}/${scope}, SignedHeaders=${signed}, Signature=${signature}`,
    },
  });
}

/** Legt den Bucket an; ein schon vorhandener Bucket ist kein Fehler. */
export async function ensureBucket(t: S3Target, bucket = t.bucket): Promise<void> {
  const r = await bucketRequest(t, "PUT", bucket);
  if (r.ok || r.status === 409) return;
  throw new Error(`Bucket ${bucket} anlegen: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
}

/** Löscht einen Bucket samt Inhalt (nur für den Wegwerf-Bucket des Restore-Tests). */
export async function removeBucket(t: S3Target, bucket: string): Promise<void> {
  const c = client({ ...t, bucket });
  for (const k of await listKeys({ ...t, bucket })) await c.delete(k);
  const r = await bucketRequest(t, "DELETE", bucket);
  if (!r.ok && r.status !== 404)
    throw new Error(`Bucket ${bucket} löschen: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
}

/** Zusatzargument für GNU tar unter Windows (Git Bash): sonst deutet es `C:\…` als Host `C`. */
let tarFlags: Promise<string[]> | undefined;
function tarExtra(): Promise<string[]> {
  tarFlags ??= (async () => {
    if (process.platform !== "win32") return [];
    const v = await run(["tar", "--version"], { allowFail: true });
    return /GNU tar/.test(v.stdout) ? ["--force-local"] : [];
  })();
  return tarFlags;
}

function safeKey(key: string): string {
  if (key.startsWith("/") || key.split("/").includes(".."))
    throw new Error(`unsicherer Schlüssel: ${key}`);
  return key;
}

/** Spiegelt den Bucket in ein tar (Layout wie `mc mirror` + tar: Schlüssel = Pfad). Liefert die Objektzahl. */
export async function mirrorToTar(t: S3Target, workDir: string, destTar: string): Promise<number> {
  const c = client(t);
  const keys = await listKeys(t, t.prefix);
  const root = join(workDir, "mirror");
  await mkdir(root, { recursive: true });
  for (const key of keys) {
    const path = join(root, safeKey(key));
    await mkdir(dirname(path), { recursive: true });
    await Bun.write(path, c.file(key));
  }
  await run(["tar", ...(await tarExtra()), "-C", root, "-cf", destTar, "."]);
  return keys.length;
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

/** Entpackt ein tar und lädt alle Dateien in den Bucket. Liefert die Objektzahl im Bucket danach. */
export async function restoreFromTar(
  t: S3Target,
  workDir: string,
  tarPath: string,
): Promise<number> {
  const dir = join(workDir, "extract");
  await mkdir(dir, { recursive: true });
  await run(["tar", ...(await tarExtra()), "-C", dir, "-xf", tarPath]);
  const c = client(t);
  for (const f of await walk(dir)) {
    await c.write(relative(dir, f).split("\\").join("/"), Bun.file(f));
  }
  return (await listKeys(t)).length;
}
