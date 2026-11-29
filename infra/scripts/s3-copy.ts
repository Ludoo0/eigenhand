/**
 * Kopiert alle Objekte eines S3-Buckets in einen anderen (Umstieg MinIO -> RustFS, ADR-0023). Beide Seiten
 * über die S3-API. Idempotent: Objekte, die im Ziel schon mit gleicher Größe vorliegen, werden übersprungen.
 * Quelle wird nie verändert. Am Ende: Vergleich von Objektzahl und Gesamtgröße (Exit 1 bei Abweichung).
 * Zusätzliche Objekte nur im Ziel werden gemeldet, aber nie gelöscht.
 *
 *   SRC_S3_ENDPOINT=http://minio-old:9000 SRC_S3_ACCESS_KEY=... SRC_S3_SECRET_KEY=... SRC_S3_BUCKET=eigenhand \
 *   DST_S3_ENDPOINT=http://s3:9000 DST_S3_ACCESS_KEY=... DST_S3_SECRET_KEY=... DST_S3_BUCKET=eigenhand \
 *   bun infra/scripts/s3-copy.ts
 *
 * DST_* fällt auf S3_* zurück (S3_ENDPOINT usw.), SRC_S3_REGION/DST_S3_REGION auf us-east-1.
 */
import { client, ensureBucket, type S3Target } from "./s3.ts";

interface Entry {
  key: string;
  size: number;
}

function target(side: "SRC" | "DST", env = process.env): S3Target {
  const get = (name: string, fallback?: string) =>
    env[`${side}_S3_${name}`] || (side === "DST" ? env[`S3_${name}`] : undefined) || fallback;
  const need = (name: string) => {
    const v = get(name);
    if (!v) throw new Error(`${side}_S3_${name} fehlt`);
    return v;
  };
  return {
    endpoint: need("ENDPOINT"),
    accessKey: need("ACCESS_KEY"),
    secretKey: need("SECRET_KEY"),
    bucket: need("BUCKET"),
    region: get("REGION", "us-east-1") as string,
    prefix: "",
  };
}

async function listAll(t: S3Target): Promise<Map<string, number>> {
  const c = client(t);
  const out = new Map<string, number>();
  let token: string | undefined;
  do {
    const r = await c.list({ continuationToken: token, maxKeys: 1000 });
    for (const o of r.contents ?? []) out.set(o.key, Number(o.size ?? 0));
    token = r.isTruncated ? r.nextContinuationToken : undefined;
  } while (token);
  return out;
}

const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

async function main() {
  const src = target("SRC");
  const dst = target("DST");
  if (src.endpoint === dst.endpoint && src.bucket === dst.bucket) {
    throw new Error("Quelle und Ziel sind identisch");
  }
  await ensureBucket(dst);
  const from = client(src);
  const to = client(dst);
  const before = await listAll(src);
  const have = await listAll(dst);
  console.log(
    `Quelle ${src.endpoint}/${src.bucket}: ${before.size} Objekte, ${total(before)} Bytes`,
  );
  console.log(`Ziel   ${dst.endpoint}/${dst.bucket}: ${have.size} Objekte vorhanden`);

  let copied = 0;
  let skipped = 0;
  const failed: string[] = [];
  const entries: Entry[] = [...before].map(([key, size]) => ({ key, size }));
  for (const { key, size } of entries) {
    if (have.get(key) === size) {
      skipped++;
      continue;
    }
    try {
      await to.write(key, new Uint8Array(await from.file(key).arrayBuffer()));
      copied++;
    } catch (e) {
      failed.push(`${key}: ${e instanceof Error ? e.message : e}`);
    }
  }

  const after = await listAll(dst);
  const missing = entries.filter((e) => after.get(e.key) !== e.size).map((e) => e.key);
  const extra = [...after.keys()].filter((k) => !before.has(k));
  console.log(`kopiert: ${copied}, übersprungen (schon da): ${skipped}, Fehler: ${failed.length}`);
  console.log(
    `Vergleich: Quelle ${before.size} Objekte/${total(before)} Bytes, Ziel ${after.size} Objekte/${total(after)} Bytes`,
  );
  if (extra.length > 0)
    console.log(`Hinweis: ${extra.length} Objekt(e) nur im Ziel (nicht gelöscht)`);
  for (const f of failed.slice(0, 10)) console.error(`  Fehler ${f}`);
  if (failed.length > 0 || missing.length > 0) {
    console.error(`KOPIE UNVOLLSTÄNDIG: ${missing.length} Objekt(e) fehlen oder weichen ab`);
    for (const k of missing.slice(0, 10)) console.error(`  ${k}`);
    process.exit(1);
  }
  console.log("KOPIE VOLLSTÄNDIG");
}

await main().catch((e) => {
  console.error(`s3-copy FEHLGESCHLAGEN: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
