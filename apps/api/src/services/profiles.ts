import { eq } from "drizzle-orm";
import { type Db, schema } from "../db/index.ts";
import { notFound } from "../errors.ts";
import { inAccount } from "../scope.ts";

const { profiles } = schema;

export async function getProfileOr404(db: Db, accountId: string, id: string) {
  const [p] = await db
    .select()
    .from(profiles)
    .where(inAccount(profiles, accountId, eq(profiles.id, id)));
  if (!p) throw notFound("Profil nicht gefunden.");
  return p;
}

export const listProfiles = (db: Db, accountId: string) =>
  db.select().from(profiles).where(inAccount(profiles, accountId)).orderBy(profiles.createdAt);
