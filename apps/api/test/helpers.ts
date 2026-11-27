import { newId } from "../src/db/ids.ts";
import type { Db } from "../src/db/index.ts";
import { schema } from "../src/db/index.ts";

/** Bestätigt die aktuellen Rechtstexte (terms/privacy) für ein Konto, damit `requireMember` durchlässt. */
export async function grantLegal(db: Db, accountId: string, userId: string): Promise<void> {
  for (const kind of ["terms", "privacy"] as const)
    await db.insert(schema.consents).values({
      id: newId(),
      accountId,
      kind,
      version: "1",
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
