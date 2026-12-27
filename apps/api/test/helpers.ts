import { createDataCrypto } from "../src/crypto/index.ts";
import { newId } from "../src/db/ids.ts";
import type { Db } from "../src/db/index.ts";
import { schema } from "../src/db/index.ts";
import { currentVersion } from "../src/services/consents.ts";

/** Bestätigt die aktuellen Rechtstexte (terms/privacy) für ein Konto, damit `requireMember` durchlässt. */
export async function grantLegal(db: Db, accountId: string, userId: string): Promise<void> {
  for (const kind of ["terms", "privacy"] as const)
    await db.insert(schema.consents).values({
      id: newId(),
      accountId,
      kind,
      version: currentVersion(kind),
      granted: true,
      grantedByUserId: userId,
    });
}

/** Einwilligung zur Probenspeicherung für ein Profil (AK-ACC-1). */
export async function grantHandwriting(
  db: Db,
  accountId: string,
  userId: string,
  profileId: string,
): Promise<void> {
  await db.insert(schema.consents).values({
    id: newId(),
    accountId,
    profileId,
    kind: "handwriting_storage",
    version: "1",
    granted: true,
    grantedByUserId: userId,
  });
}

/** Fester Testschlüssel (nur Tests, 32 Byte). */
export const TEST_MASTER_KEY = Buffer.alloc(32, 7);
export const TEST_KEY_B64 = TEST_MASTER_KEY.toString("base64");

/** Krypto-Modul mit Testschlüssel auf der Test-DB. */
export const testCrypto = (db: Db) => createDataCrypto(db, TEST_MASTER_KEY);
