import { type Db, schema } from "@gng/api/db";
import { inAccount } from "@gng/api/scope";
import { purgeAccount, removeKeys } from "@gng/api/services/account-purge";
import { buildDataExportZip } from "@gng/api/services/data-export";
import { purgeProfileSamples } from "@gng/api/services/profile-purge";
import type { Storage } from "@gng/api/storage";
import { ACCOUNT_LIMITS } from "@gng/api-contract";
import { and, eq, isNotNull, lt, lte } from "drizzle-orm";

const { dataExports, tenantAccount, auditLog } = schema;

type Deps = { db: Db; storage: Storage };
const DAY = 24 * 3600 * 1000;

export interface AccountExportData {
  accountId: string;
  dataExportId: string;
}

/** Datenexport-Job (REQ-ACC-040): ZIP bauen und nach MinIO legen. */
export async function handleAccountExport(deps: Deps, data: AccountExportData): Promise<void> {
  const { db, storage } = deps;
  const where = inAccount(dataExports, data.accountId, eq(dataExports.id, data.dataExportId));
  try {
    const [row] = await db.select().from(dataExports).where(where);
    if (!row) throw new Error(`data export ${data.dataExportId} nicht gefunden`);
    await db.update(dataExports).set({ status: "running" }).where(where);
    const zip = await buildDataExportZip(deps, data.accountId);
    const key = `data-exports/${data.accountId}/${data.dataExportId}/gng-datenexport.zip`;
    await storage.put(key, zip, "application/zip");
    const now = Date.now();
    await db
      .update(dataExports)
      .set({
        status: "ready",
        storageKey: key,
        sizeBytes: zip.length,
        downloadExpiresAt: new Date(now + ACCOUNT_LIMITS.dataExportDownloadHours * 3600 * 1000),
        deleteAt: new Date(now + ACCOUNT_LIMITS.dataExportRetentionDays * DAY),
      })
      .where(where);
  } catch (err) {
    await db.update(dataExports).set({ status: "failed" }).where(where);
    throw err;
  }
}

/** Löscht Konten, deren Karenzzeit abgelaufen ist (REQ-ACC-041). Gibt die Anzahl zurück. */
export async function handlePurgeExpiredAccounts(deps: Deps): Promise<number> {
  const cutoff = new Date(Date.now() - ACCOUNT_LIMITS.deletionGraceDays * DAY);
  const due = await deps.db
    .select({ id: tenantAccount.id })
    .from(tenantAccount)
    .where(
      and(
        isNotNull(tenantAccount.deletionRequestedAt),
        lte(tenantAccount.deletionRequestedAt, cutoff),
      ),
    );
  let n = 0;
  for (const a of due) {
    await purgeAccount(deps, a.id);
    n++;
  }
  return n;
}

export interface ProfilePurgeData {
  accountId: string;
  profileId: string;
}

export async function handleProfilePurge(deps: Deps, data: ProfilePurgeData): Promise<void> {
  await purgeProfileSamples(deps, data.accountId, data.profileId);
}

/** Aufbewahrungsfristen: abgelaufene Datenexporte und Audit-Zeilen älter als 12 Monate. */
export async function handleRetention(
  deps: Deps,
): Promise<{ dataExports: number; auditRows: number }> {
  const { db, storage } = deps;
  const expired = await db
    .select()
    .from(dataExports)
    .where(and(isNotNull(dataExports.deleteAt), lt(dataExports.deleteAt, new Date())));
  let count = 0;
  for (const e of expired) {
    if (e.status === "expired" && !e.storageKey) continue;
    if (e.storageKey) await removeKeys(storage, [e.storageKey]);
    await db
      .update(dataExports)
      .set({ status: "expired", storageKey: null })
      .where(eq(dataExports.id, e.id));
    count++;
  }
  const since = new Date();
  since.setMonth(since.getMonth() - 12);
  const old = await db
    .delete(auditLog)
    .where(lt(auditLog.createdAt, since))
    .returning({ id: auditLog.id });
  return { dataExports: count, auditRows: old.length };
}
