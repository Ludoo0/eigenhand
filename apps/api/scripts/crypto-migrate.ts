/**
 * Bestandsdaten verschlüsseln (ADR-0017): DEKs anlegen, Klartext-Striche in `strokes_enc` überführen und
 * bestehende MinIO-Objekte (Exporte, Datenexporte) verschlüsseln. Idempotent und batchweise.
 *
 * Aufruf (Repo-Wurzel): `bun run crypto:migrate` = `bun --env-file=.env apps/api/scripts/crypto-migrate.ts`
 * Die Zieldatenbank kommt aus `DATABASE_URL`, der Schlüssel aus `DATA_MASTER_KEY`.
 * Exit-Code 1 bei Fehlern oder wenn Klartext übrig bleibt.
 */
import { eq, isNotNull } from "drizzle-orm";
import {
  aad,
  countPlaintextRows,
  createDataCrypto,
  type DataCrypto,
  isSealed,
  parseMasterKey,
  sealObject,
  sealStrokes,
} from "../src/crypto/index.ts";
import { createDb, schema } from "../src/db/index.ts";
import { env } from "../src/env.ts";
import { createS3Storage, type Storage } from "../src/storage.ts";

const BATCH = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MigrateReport {
  keys: number;
  sampleCells: number;
  glyphVariants: number;
  objects: number;
  objectsAlreadySealed: number;
  errors: string[];
}

export async function migrate(
  db: ReturnType<typeof createDb>,
  storage: Storage,
  crypto: DataCrypto,
  log: (s: string) => void = () => {},
): Promise<MigrateReport> {
  const r: MigrateReport = {
    keys: 0,
    sampleCells: 0,
    glyphVariants: 0,
    objects: 0,
    objectsAlreadySealed: 0,
    errors: [],
  };
  const { sampleCells, glyphVariants, tenantAccount, accountKeys } = schema;

  // 1. DEKs für alle Konten
  const have = new Set(
    (await db.select({ id: accountKeys.accountId }).from(accountKeys)).map((k) => k.id),
  );
  const accounts = await db.select({ id: tenantAccount.id }).from(tenantAccount);
  const known = new Set(accounts.map((a) => a.id));
  for (const a of accounts) {
    if (have.has(a.id)) continue;
    try {
      await crypto.ensureKey(a.id);
      r.keys++;
    } catch (err) {
      r.errors.push(`key ${a.id}: ${String(err)}`);
    }
  }
  log(`Schlüssel angelegt: ${r.keys}`);

  // 2. sample_cells
  const failedCells = new Set<string>();
  for (;;) {
    const rows = (
      await db
        .select({
          id: sampleCells.id,
          accountId: sampleCells.accountId,
          strokes: sampleCells.strokes,
        })
        .from(sampleCells)
        .where(isNotNull(sampleCells.strokes))
        .limit(BATCH + failedCells.size)
    ).filter((x) => !failedCells.has(x.id));
    if (rows.length === 0) break;
    for (const row of rows.slice(0, BATCH)) {
      try {
        const enc = await sealStrokes(
          crypto,
          row.accountId,
          aad.sampleCell(row.id),
          row.strokes ?? [],
        );
        await db
          .update(sampleCells)
          .set({ strokesEnc: enc, strokes: null })
          .where(eq(sampleCells.id, row.id));
        r.sampleCells++;
      } catch (err) {
        failedCells.add(row.id);
        r.errors.push(`sample_cells ${row.id}: ${String(err)}`);
      }
    }
    log(`sample_cells: ${r.sampleCells}`);
  }

  // 3. glyph_variants
  const failedVariants = new Set<string>();
  for (;;) {
    const rows = (
      await db
        .select({
          id: glyphVariants.id,
          accountId: glyphVariants.accountId,
          strokes: glyphVariants.strokes,
        })
        .from(glyphVariants)
        .where(isNotNull(glyphVariants.strokes))
        .limit(BATCH + failedVariants.size)
    ).filter((x) => !failedVariants.has(x.id));
    if (rows.length === 0) break;
    for (const row of rows.slice(0, BATCH)) {
      try {
        const enc = await sealStrokes(
          crypto,
          row.accountId,
          aad.glyphVariant(row.id),
          row.strokes ?? [],
        );
        await db
          .update(glyphVariants)
          .set({ strokesEnc: enc, strokes: null })
          .where(eq(glyphVariants.id, row.id));
        r.glyphVariants++;
      } catch (err) {
        failedVariants.add(row.id);
        r.errors.push(`glyph_variants ${row.id}: ${String(err)}`);
      }
    }
    log(`glyph_variants: ${r.glyphVariants}`);
  }

  // 4. MinIO-Objekte: `exports/<account>/...`, `data-exports/<account>/...` und `worksheets/<account>/...`
  for (const prefix of ["exports/", "data-exports/", "worksheets/"]) {
    const keys = await storage.list(prefix);
    for (const key of keys) {
      const accountId = key.split("/")[1] ?? "";
      try {
        const bytes = await storage.get(key);
        if (isSealed(bytes)) {
          r.objectsAlreadySealed++;
          continue;
        }
        if (!UUID.test(accountId) || !known.has(accountId))
          throw new Error("Konto unbekannt (verwaistes Objekt), nicht verschlüsselt");
        await storage.put(
          key,
          await sealObject(crypto, accountId, key, bytes),
          "application/octet-stream",
        );
        r.objects++;
      } catch (err) {
        r.errors.push(`object ${key}: ${String(err)}`);
      }
    }
    log(`Objekte (${prefix}): ${r.objects} verschlüsselt`);
  }
  return r;
}

if (import.meta.main) {
  const db = createDb(env.DATABASE_URL);
  const storage = createS3Storage({
    endpoint: env.S3_ENDPOINT,
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
  });
  const crypto = createDataCrypto(db, parseMasterKey(env.DATA_MASTER_KEY));
  const report = await migrate(db, storage, crypto, (s) => console.log(s));
  const left = await countPlaintextRows(db);
  console.log(
    JSON.stringify(
      {
        encrypted: {
          keys: report.keys,
          sampleCells: report.sampleCells,
          glyphVariants: report.glyphVariants,
          objects: report.objects,
        },
        alreadySealedObjects: report.objectsAlreadySealed,
        plaintextRowsRemaining: left,
        errors: report.errors.length,
      },
      null,
      2,
    ),
  );
  for (const e of report.errors) console.error(e);
  await db.close();
  process.exit(report.errors.length > 0 || left.total > 0 ? 1 : 0);
}
