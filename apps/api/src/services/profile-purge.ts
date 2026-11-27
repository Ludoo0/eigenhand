/** Proben eines Profils löschen (Spec 09 REQ-ACC-031). Dokumente bleiben erhalten. */
import { eq, inArray } from "drizzle-orm";
import { type Db, schema } from "../db/index.ts";
import { inAccount } from "../scope.ts";
import type { Storage } from "../storage.ts";
import { removeKeys } from "./account-purge.ts";

const { exports: ex, sampleCells, sampleSessions, glyphLibraries, profiles } = schema;

export async function purgeProfileSamples(
  deps: { db: Db; storage: Storage },
  accountId: string,
  profileId: string,
): Promise<void> {
  const { db, storage } = deps;
  const libs = await db
    .select({ id: glyphLibraries.id })
    .from(glyphLibraries)
    .where(inAccount(glyphLibraries, accountId, eq(glyphLibraries.profileId, profileId)));
  const libIds = libs.map((l) => l.id);
  const exportRows = libIds.length
    ? await db
        .select({ id: ex.id, key: ex.storageKey })
        .from(ex)
        .where(inAccount(ex, accountId, inArray(ex.libraryId, libIds)))
    : [];

  await removeKeys(
    storage,
    exportRows.map((e) => e.key).filter((k): k is string => !!k),
  );

  await db.transaction(async (tx) => {
    if (exportRows.length)
      await tx.delete(ex).where(
        inAccount(
          ex,
          accountId,
          inArray(
            ex.id,
            exportRows.map((e) => e.id),
          ),
        ),
      );
    await tx
      .update(profiles)
      .set({ activeLibraryId: null })
      .where(inAccount(profiles, accountId, eq(profiles.id, profileId)));
    if (libIds.length)
      await tx
        .delete(glyphLibraries)
        .where(inAccount(glyphLibraries, accountId, eq(glyphLibraries.profileId, profileId)));
    const sessions = await tx
      .select({ id: sampleSessions.id })
      .from(sampleSessions)
      .where(inAccount(sampleSessions, accountId, eq(sampleSessions.profileId, profileId)));
    if (sessions.length) {
      await tx.delete(sampleCells).where(
        inAccount(
          sampleCells,
          accountId,
          inArray(
            sampleCells.sessionId,
            sessions.map((s) => s.id),
          ),
        ),
      );
      await tx
        .delete(sampleSessions)
        .where(inAccount(sampleSessions, accountId, eq(sampleSessions.profileId, profileId)));
    }
  });

  await db.insert(schema.auditLog).values({
    accountId,
    action: "profile.samples_purged",
    subjectType: "profile",
    subjectId: profileId,
    meta: { libraries: libIds.length, exports: exportRows.length },
  });
}
