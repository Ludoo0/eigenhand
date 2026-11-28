import { CreateProfileBody, IdParam, PatchProfileBody } from "@gng/api-contract";
import { count, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { newId } from "../db/ids.ts";
import { schema } from "../db/index.ts";
import { notFound, quotaExceeded } from "../errors.ts";
import { iso, jsonBody, params } from "../http.ts";
import { requireMember } from "../middleware/session.ts";
import { inAccount } from "../scope.ts";
import { computeCoverage } from "../services/library.ts";

const { profiles, glyphLibraries, documents, exports: exportsTable } = schema;

export const profilesRoutes = new Hono<AppEnv>();
profilesRoutes.use("/profiles/*", requireMember);
profilesRoutes.use("/profiles", requireMember);

export const profileOut = (p: typeof profiles.$inferSelect) => ({
  id: p.id,
  displayName: p.displayName,
  gradeLevel: p.gradeLevel,
  handedness: p.handedness,
  defaultPaper: p.defaultPaper,
  renderParams: p.renderParams,
  activeLibraryId: p.activeLibraryId,
  createdAt: iso(p.createdAt),
  updatedAt: iso(p.updatedAt),
});

export async function getProfileOr404(
  db: AppEnv["Variables"]["deps"]["db"],
  accountId: string,
  id: string,
) {
  const [p] = await db
    .select()
    .from(profiles)
    .where(inAccount(profiles, accountId, eq(profiles.id, id)));
  if (!p) throw notFound("Profil nicht gefunden.");
  return p;
}

profilesRoutes.get("/profiles", async (c) => {
  const rows = await c
    .get("deps")
    .db.select()
    .from(profiles)
    .where(inAccount(profiles, c.get("ctx").accountId))
    .orderBy(profiles.createdAt);
  return c.json({ items: rows.map(profileOut) });
});

profilesRoutes.post("/profiles", async (c) => {
  const body = await jsonBody(c, CreateProfileBody);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  const [acc] = await db
    .select({ q: schema.tenantAccount.quotaProfiles })
    .from(schema.tenantAccount)
    .where(eq(schema.tenantAccount.id, accountId));
  const [{ n } = { n: 0 }] = await db
    .select({ n: count() })
    .from(profiles)
    .where(inAccount(profiles, accountId));
  if (acc && n >= acc.q) throw quotaExceeded("profiles", n, acc.q, "Profil-Kontingent erreicht.");
  const [row] = await db
    .insert(profiles)
    .values({
      id: newId(),
      accountId,
      displayName: body.displayName,
      gradeLevel: body.gradeLevel,
      handedness: body.handedness,
      defaultPaper: body.defaultPaper,
      renderParams: body.renderParams,
    })
    .returning();
  if (!row) throw new Error("insert failed");
  return c.json(profileOut(row), 201);
});

profilesRoutes.get("/profiles/:id", async (c) => {
  const { id } = params(c, IdParam);
  const deps = c.get("deps");
  const { db } = deps;
  const { accountId } = c.get("ctx");
  const p = await getProfileOr404(db, accountId, id);
  let version: number | null = null;
  if (p.activeLibraryId) {
    const [l] = await db
      .select({ v: glyphLibraries.version })
      .from(glyphLibraries)
      .where(inAccount(glyphLibraries, accountId, eq(glyphLibraries.id, p.activeLibraryId)));
    version = l?.v ?? null;
  }
  return c.json({
    ...profileOut(p),
    coverage: await computeCoverage(deps, accountId, p.activeLibraryId),
    activeLibraryVersion: version,
  });
});

profilesRoutes.patch("/profiles/:id", async (c) => {
  const { id } = params(c, IdParam);
  const body = await jsonBody(c, PatchProfileBody);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  const cur = await getProfileOr404(db, accountId, id);
  const [row] = await db
    .update(profiles)
    .set({
      ...(body.displayName !== undefined && { displayName: body.displayName }),
      ...(body.gradeLevel !== undefined && { gradeLevel: body.gradeLevel }),
      ...(body.handedness !== undefined && { handedness: body.handedness }),
      ...(body.defaultPaper !== undefined && { defaultPaper: body.defaultPaper }),
      ...(body.renderParams !== undefined && {
        renderParams: { ...cur.renderParams, ...body.renderParams },
      }),
    })
    .where(inAccount(profiles, accountId, eq(profiles.id, id)))
    .returning();
  if (!row) throw notFound("Profil nicht gefunden.");
  return c.json(profileOut(row));
});

profilesRoutes.delete("/profiles/:id", async (c) => {
  const { id } = params(c, IdParam);
  const { db, storage } = c.get("deps");
  const { accountId } = c.get("ctx");
  await getProfileOr404(db, accountId, id);
  // Export-Dateien im Objektspeicher vorher entfernen (DB-Zeilen löschen per CASCADE).
  const docIds = (
    await db
      .select({ id: documents.id })
      .from(documents)
      .where(inAccount(documents, accountId, eq(documents.profileId, id)))
  ).map((d) => d.id);
  if (docIds.length > 0) {
    const files = await db
      .select({ key: exportsTable.storageKey })
      .from(exportsTable)
      .where(inAccount(exportsTable, accountId, inArray(exportsTable.documentId, docIds)));
    await Promise.all(files.map((f) => (f.key ? storage.remove(f.key).catch(() => {}) : null)));
  }
  await db.delete(profiles).where(inAccount(profiles, accountId, eq(profiles.id, id)));
  return c.body(null, 204);
});
