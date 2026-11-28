/** Endgültige Kontolöschung (Spec 09 REQ-ACC-041, AK-ACC-6). */
import { eq, inArray } from "drizzle-orm";
import { type Db, schema } from "../db/index.ts";
import { inAccount } from "../scope.ts";
import type { Storage } from "../storage.ts";

const {
  tenantAccount,
  accountMembers,
  user,
  invitations,
  exports: ex,
  dataExports,
  worksheets,
  accountKeys,
  shreddedAccounts,
} = schema;

/** Löscht Objekte best effort; Fehler brechen nicht ab. Gibt die Anzahl gelöschter Keys zurück. */
export async function removeKeys(storage: Storage, keys: Iterable<string>): Promise<number> {
  let n = 0;
  for (const k of new Set(keys)) {
    try {
      await storage.remove(k);
      n++;
    } catch (err) {
      console.error(
        JSON.stringify({ level: "warn", msg: "storage remove failed", key: k, err: String(err) }),
      );
    }
  }
  return n;
}

export async function purgeAccount(
  deps: { db: Db; storage: Storage },
  accountId: string,
): Promise<void> {
  const { db, storage } = deps;

  // 0. Crypto-Shredding (ADR-0017): zuerst den Schlüssel vernichten und das Konto vermerken. Ab hier
  // sind alle verschlüsselten Striche und Objekte (auch in Backups ohne Schlüsselbund) unlesbar.
  await db.transaction(async (tx) => {
    await tx.delete(accountKeys).where(eq(accountKeys.accountId, accountId));
    await tx.insert(shreddedAccounts).values({ accountId }).onConflictDoNothing();
  });

  // 1. Storage
  const keys = new Set<string>();
  for (const prefix of [
    `exports/${accountId}/`,
    `data-exports/${accountId}/`,
    `worksheets/${accountId}/`,
  ]) {
    try {
      for (const k of await storage.list(prefix)) keys.add(k);
    } catch (err) {
      console.error(
        JSON.stringify({ level: "warn", msg: "storage list failed", prefix, err: String(err) }),
      );
    }
  }
  for (const r of await db.select({ k: ex.storageKey }).from(ex).where(inAccount(ex, accountId)))
    if (r.k) keys.add(r.k);
  for (const r of await db
    .select({ k: dataExports.storageKey })
    .from(dataExports)
    .where(inAccount(dataExports, accountId)))
    if (r.k) keys.add(r.k);
  const ws = await db.select().from(worksheets).where(inAccount(worksheets, accountId));
  for (const w of ws) {
    keys.add(w.storageKey);
    if (w.normalizedPdfKey) keys.add(w.normalizedPdfKey);
    for (const p of w.pagesMeta) if (p.rasterKey) keys.add(p.rasterKey);
  }
  const removed = await removeKeys(storage, keys);

  // 2. Datenbank
  const members = await db
    .select({ userId: accountMembers.userId })
    .from(accountMembers)
    .where(eq(accountMembers.accountId, accountId));
  const userIds = members.map((m) => m.userId);
  const [acc] = await db.select().from(tenantAccount).where(eq(tenantAccount.id, accountId));
  if (acc && !userIds.includes(acc.ownerUserId)) userIds.push(acc.ownerUserId);
  const emails = userIds.length
    ? (await db.select({ email: user.email }).from(user).where(inArray(user.id, userIds))).map(
        (u) => u.email,
      )
    : [];

  await db.transaction(async (tx) => {
    await tx.delete(tenantAccount).where(eq(tenantAccount.id, accountId));
    if (userIds.length) await tx.delete(user).where(inArray(user.id, userIds));
    if (emails.length) await tx.delete(invitations).where(inArray(invitations.email, emails));
    await tx.delete(invitations).where(eq(invitations.accountId, accountId));
  });

  await db.insert(schema.auditLog).values({
    accountId,
    action: "account.purged",
    subjectType: "account",
    subjectId: accountId,
    meta: {
      members: userIds.length,
      storageObjectsRemoved: removed,
      worksheets: ws.length,
      shredded: true,
    },
  });
}
