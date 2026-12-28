import {
  AddPageBody,
  CreateDocumentBody,
  IdParam,
  ListDocumentsQuery,
  PageParams,
  PatchDocumentBody,
  PatchPageBody,
  ProblemCode,
} from "@gng/api-contract";
import { and, asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { newId } from "../db/ids.ts";
import { type Db, schema } from "../db/index.ts";
import { notFound, ProblemError } from "../errors.ts";
import { jsonBody, params, query } from "../http.ts";
import { requireMember } from "../middleware/session.ts";
import { inAccount } from "../scope.ts";
import {
  createDocument,
  DEFAULT_FORMAT,
  documentOut,
  getDocumentOr404,
  listDocuments,
  MAX_PAGES,
  pageOut,
  patchDocument,
  toBackground,
} from "../services/documents.ts";

const { documents, pages, exports: exportsTable } = schema;

export const documentsRoutes = new Hono<AppEnv>();
documentsRoutes.use("/documents/*", requireMember);
documentsRoutes.use("/documents", requireMember);

documentsRoutes.get("/documents", async (c) => {
  const q = query(c, ListDocumentsQuery);
  return c.json(await listDocuments(c.get("deps").db, c.get("ctx").accountId, q));
});

documentsRoutes.post("/documents", async (c) => {
  const body = await jsonBody(c, CreateDocumentBody);
  return c.json(await createDocument(c.get("deps").db, c.get("ctx").accountId, body), 201);
});

documentsRoutes.get("/documents/:id", async (c) => {
  const { id } = params(c, IdParam);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  return c.json(await documentOut(db, accountId, await getDocumentOr404(db, accountId, id)));
});

documentsRoutes.patch("/documents/:id", async (c) => {
  const { id } = params(c, IdParam);
  const body = await jsonBody(c, PatchDocumentBody, 400_000);
  return c.json(await patchDocument(c.get("deps").db, c.get("ctx").accountId, id, body));
});

documentsRoutes.delete("/documents/:id", async (c) => {
  const { id } = params(c, IdParam);
  const { db, storage } = c.get("deps");
  const { accountId } = c.get("ctx");
  await getDocumentOr404(db, accountId, id);
  const files = await db
    .select({ key: exportsTable.storageKey })
    .from(exportsTable)
    .where(inAccount(exportsTable, accountId, eq(exportsTable.documentId, id)));
  await Promise.all(files.map((f) => (f.key ? storage.remove(f.key).catch(() => {}) : null)));
  await db.delete(documents).where(inAccount(documents, accountId, eq(documents.id, id)));
  return c.body(null, 204);
});

documentsRoutes.post("/documents/:id/duplicate", async (c) => {
  const { id } = params(c, IdParam);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  const src = await getDocumentOr404(db, accountId, id);
  const srcPages = await db
    .select()
    .from(pages)
    .where(inAccount(pages, accountId, eq(pages.documentId, id)))
    .orderBy(asc(pages.position));
  const newDocId = newId();
  const doc = await db.transaction(async (tx) => {
    const [d] = await tx
      .insert(documents)
      .values({
        id: newDocId,
        accountId,
        profileId: src.profileId,
        title: `${src.title} (Kopie)`.slice(0, 120),
        source: src.source,
        fieldTexts: src.fieldTexts,
        fieldOptions: src.fieldOptions,
        seed: src.seed,
        pen: src.pen,
        layout: src.layout,
        libraryId: src.libraryId,
      })
      .returning();
    if (srcPages.length > 0)
      await tx.insert(pages).values(
        srcPages.map((p) => ({
          id: newId(),
          documentId: newDocId,
          accountId,
          position: p.position,
          format: p.format,
          background: p.background,
        })),
      );
    return d;
  });
  if (!doc) throw new Error("insert failed");
  return c.json(await documentOut(db, accountId, doc), 201);
});

// ---- Seiten

/** Setzt die Reihenfolge neu (zweistufig, weil der Unique-Constraint nicht deferrable ist). */
async function reorder(tx: Pick<Db, "update">, accountId: string, orderedIds: string[]) {
  await tx
    .update(pages)
    .set({ position: sql`-${pages.position} - 1` })
    .where(
      and(
        eq(pages.accountId, accountId),
        sql`${pages.id} in (${sql.join(
          orderedIds.map((i) => sql`${i}::uuid`),
          sql`, `,
        )})`,
      ),
    );
  for (const [i, pid] of orderedIds.entries())
    await tx
      .update(pages)
      .set({ position: i })
      .where(and(eq(pages.accountId, accountId), eq(pages.id, pid)));
}

async function pagesOf(db: Pick<Db, "select">, accountId: string, docId: string) {
  return db
    .select()
    .from(pages)
    .where(inAccount(pages, accountId, eq(pages.documentId, docId)))
    .orderBy(asc(pages.position));
}

documentsRoutes.post("/documents/:id/pages", async (c) => {
  const { id } = params(c, IdParam);
  const body = await jsonBody(c, AddPageBody);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  await getDocumentOr404(db, accountId, id);
  const { background, format: bgFormat } = await toBackground(db, accountId, body.background);
  const existing = await pagesOf(db, accountId, id);
  if (existing.length >= MAX_PAGES)
    throw new ProblemError(422, ProblemCode.quotaExceeded, "Höchstens 200 Seiten je Dokument.");
  const at = Math.min(body.position ?? existing.length, existing.length);
  const pageId = newId();
  const format = body.format ?? bgFormat ?? existing[existing.length - 1]?.format ?? DEFAULT_FORMAT;
  const row = await db.transaction(async (tx) => {
    // Neue Seite zunächst ans Ende, danach in die Zielposition sortieren.
    const [p] = await tx
      .insert(pages)
      .values({
        id: pageId,
        documentId: id,
        accountId,
        position: existing.length,
        format,
        background,
      })
      .returning();
    const ids = existing.map((e) => e.id);
    ids.splice(at, 0, pageId);
    if (at !== existing.length) await reorder(tx, accountId, ids);
    await tx
      .update(documents)
      .set({ revision: sql`${documents.revision} + 1` })
      .where(inAccount(documents, accountId, eq(documents.id, id)));
    return p;
  });
  if (!row) throw new Error("insert failed");
  return c.json(pageOut({ ...row, position: at }), 201);
});

documentsRoutes.patch("/documents/:id/pages/:pageId", async (c) => {
  const { id, pageId } = params(c, PageParams);
  const body = await jsonBody(c, PatchPageBody);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  await getDocumentOr404(db, accountId, id);
  const existing = await pagesOf(db, accountId, id);
  const cur = existing.find((p) => p.id === pageId);
  if (!cur) throw notFound("Seite nicht gefunden.");
  const out = await db.transaction(async (tx) => {
    if (body.paper !== undefined || body.format !== undefined) {
      if (cur.background.kind !== "paper")
        throw new ProblemError(
          422,
          ProblemCode.validationFailed,
          "Nur Papierseiten haben einen Papiertyp.",
        );
      await tx
        .update(pages)
        .set({
          ...(body.paper !== undefined && { background: { kind: "paper", paper: body.paper } }),
          ...(body.format !== undefined && { format: body.format }),
        })
        .where(inAccount(pages, accountId, eq(pages.id, pageId)));
    }
    if (body.position !== undefined) {
      const ids = existing.map((p) => p.id).filter((x) => x !== pageId);
      ids.splice(Math.min(body.position, ids.length), 0, pageId);
      await reorder(tx, accountId, ids);
    }
    await tx
      .update(documents)
      .set({ revision: sql`${documents.revision} + 1` })
      .where(inAccount(documents, accountId, eq(documents.id, id)));
    const [p] = await tx
      .select()
      .from(pages)
      .where(inAccount(pages, accountId, eq(pages.id, pageId)));
    return p;
  });
  if (!out) throw notFound();
  return c.json(pageOut(out));
});

documentsRoutes.delete("/documents/:id/pages/:pageId", async (c) => {
  const { id, pageId } = params(c, PageParams);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  await getDocumentOr404(db, accountId, id);
  const existing = await pagesOf(db, accountId, id);
  if (!existing.some((p) => p.id === pageId)) throw notFound("Seite nicht gefunden.");
  if (existing.length <= 1)
    throw new ProblemError(
      422,
      ProblemCode.documentLastPage,
      "Die letzte Seite kann nicht entfernt werden.",
    );
  await db.transaction(async (tx) => {
    await tx.delete(pages).where(inAccount(pages, accountId, eq(pages.id, pageId)));
    await reorder(
      tx,
      accountId,
      existing.map((p) => p.id).filter((x) => x !== pageId),
    );
    await tx
      .update(documents)
      .set({ revision: sql`${documents.revision} + 1` })
      .where(inAccount(documents, accountId, eq(documents.id, id)));
  });
  return c.body(null, 204);
});
