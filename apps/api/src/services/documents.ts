/** Dokumente lesen, anlegen und ändern. Gemeinsam genutzt von REST (`routes/documents.ts`) und MCP (`mcp/`). */
import {
  type CreateDocumentBackground,
  type CreateDocumentBody,
  DocumentLayout,
  isLayoutEmpty,
  type ListDocumentsQuery,
  type PatchDocumentBody,
  ProblemCode,
  QUOTA_DEFAULTS,
} from "@gng/api-contract";
import { PAGE_SIZES, type PageBackground } from "@gng/ink-core";
import { and, asc, count, desc, eq, lt, or, sql } from "drizzle-orm";
import { newId } from "../db/ids.ts";
import { type Db, schema } from "../db/index.ts";
import { notFound, ProblemError, quotaExceeded } from "../errors.ts";
import { iso } from "../http.ts";
import { inAccount } from "../scope.ts";
import { getProfileOr404 } from "./profiles.ts";
import { getWorksheetOr404 } from "./worksheets.ts";

const { documents, pages } = schema;
export const DOCUMENT_QUOTA = QUOTA_DEFAULTS.documents;
export const MAX_PAGES = 200;
export const DEFAULT_FORMAT = {
  size: "A4",
  orientation: "portrait",
  ...PAGE_SIZES.A4,
} as const;

type DocRow = typeof documents.$inferSelect;
type PageRow = typeof pages.$inferSelect;

export const pageOut = (p: PageRow) => ({
  id: p.id,
  position: p.position,
  format: p.format,
  background: p.background,
});

export async function documentOut(db: Db, accountId: string, d: DocRow) {
  const ps = await db
    .select()
    .from(pages)
    .where(inAccount(pages, accountId, eq(pages.documentId, d.id)))
    .orderBy(asc(pages.position));
  let engineVersion: string | null = null;
  let libraryVersion: number | null = null;
  if (d.libraryId) {
    const [l] = await db
      .select({ v: schema.glyphLibraries.version, e: schema.glyphLibraries.engineVersion })
      .from(schema.glyphLibraries)
      .where(
        inAccount(schema.glyphLibraries, accountId, eq(schema.glyphLibraries.id, d.libraryId)),
      );
    engineVersion = l?.e ?? null;
    libraryVersion = l?.v ?? null;
  }
  return {
    id: d.id,
    profileId: d.profileId,
    title: d.title,
    source: d.source,
    fieldTexts: d.fieldTexts,
    fieldOptions: d.fieldOptions,
    layout: DocumentLayout.parse(d.layout ?? {}),
    seed: d.seed,
    pen: d.pen,
    libraryId: d.libraryId,
    engineVersion,
    libraryVersion,
    revision: d.revision,
    pages: ps.map(pageOut),
    createdAt: iso(d.createdAt),
    updatedAt: iso(d.updatedAt),
  };
}

export async function getDocumentOr404(db: Db, accountId: string, id: string) {
  const [d] = await db
    .select()
    .from(documents)
    .where(inAccount(documents, accountId, eq(documents.id, id)));
  if (!d) throw notFound("Dokument nicht gefunden.");
  return d;
}

export type PageFormatRow = typeof pages.$inferSelect.format;

/** Seitenformat aus Abmessungen (Label A4/A5 nach nächster Fläche, Maße bleiben exakt). */
export function formatFromMm(widthMm: number, heightMm: number): PageFormatRow {
  const area = widthMm * heightMm;
  const a4 = PAGE_SIZES.A4.widthMm * PAGE_SIZES.A4.heightMm;
  const a5 = PAGE_SIZES.A5.widthMm * PAGE_SIZES.A5.heightMm;
  return {
    size: Math.abs(area - a4) <= Math.abs(area - a5) ? "A4" : "A5",
    orientation: widthMm > heightMm ? "landscape" : "portrait",
    widthMm,
    heightMm,
  };
}

/**
 * Hintergrund einer neuen Seite. Arbeitsblattseiten verlangen ein analysiertes Arbeitsblatt des Kontos
 * (422 sonst); das Seitenformat kommt aus den Maßen der Quellseite.
 */
export async function toBackground(
  db: Db,
  accountId: string,
  bg: CreateDocumentBackground,
): Promise<{ background: PageBackground; format?: PageFormatRow }> {
  if (bg.kind === "paper") return { background: { kind: "paper", paper: bg.paper } };
  const pageIndex = bg.pageIndex ?? 0;
  const w = await getWorksheetOr404(db, accountId, bg.worksheetId);
  const meta = worksheetPageMeta(w, pageIndex);
  return {
    background: { kind: "worksheet", worksheetId: w.id, pageIndex },
    format: formatFromMm(meta.widthMm, meta.heightMm),
  };
}

function assertWorksheetReady(w: Awaited<ReturnType<typeof getWorksheetOr404>>) {
  if (w.analysisStatus !== "done")
    throw new ProblemError(
      422,
      ProblemCode.validationFailed,
      w.analysisStatus === "failed"
        ? "Das Arbeitsblatt konnte nicht analysiert werden."
        : "Das Arbeitsblatt wird noch analysiert.",
    );
}

function worksheetPageMeta(w: Awaited<ReturnType<typeof getWorksheetOr404>>, pageIndex: number) {
  assertWorksheetReady(w);
  const meta = w.pagesMeta[pageIndex];
  if (!meta)
    throw new ProblemError(
      422,
      ProblemCode.validationFailed,
      "Die Arbeitsblatt-Seite gibt es nicht.",
    );
  return meta;
}

/** Leeres/zurückgesetztes Layout wird immer als `{}` gespeichert (Spec 07). */
const storedLayout = (l: DocumentLayout | null | undefined): DocumentLayout =>
  isLayoutEmpty(l) ? ({} as DocumentLayout) : (l as DocumentLayout);

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1;

export async function listDocuments(db: Db, accountId: string, q: ListDocumentsQuery) {
  let cursorCond: ReturnType<typeof or>;
  if (q.cursor) {
    try {
      const [ts, id] = atob(q.cursor).split("|");
      const t = new Date(ts ?? "");
      if (Number.isNaN(t.getTime()) || !id) throw new Error("bad");
      cursorCond = or(
        lt(documents.updatedAt, t),
        and(eq(documents.updatedAt, t), lt(documents.id, id)),
      );
    } catch {
      throw new ProblemError(400, ProblemCode.validationFailed, "Ungültiger Cursor.");
    }
  }
  const rows = await db
    .select({
      d: documents,
      // Spalten ausdrücklich qualifiziert: drizzle lässt Tabellennamen in Einzeltabellen-Selects weg
      pageCount: sql<number>`(select count(*)::int from "pages" pg where pg."document_id" = "documents"."id")`,
      worksheetId: sql<
        string | null
      >`(select p2."background"->>'worksheetId' from "pages" p2 where p2."document_id" = "documents"."id" and p2."background"->>'kind' = 'worksheet' order by p2."position" limit 1)`,
    })
    .from(documents)
    .where(
      inAccount(
        documents,
        accountId,
        q.profileId ? eq(documents.profileId, q.profileId) : undefined,
        cursorCond,
      ),
    )
    .orderBy(desc(documents.updatedAt), desc(documents.id))
    .limit(q.limit + 1);
  const more = rows.length > q.limit;
  const items = rows.slice(0, q.limit);
  const last = items[items.length - 1];
  return {
    items: items.map(({ d, pageCount, worksheetId }) => ({
      id: d.id,
      ...(worksheetId && { worksheetId }),
      profileId: d.profileId,
      title: d.title,
      pageCount,
      revision: d.revision,
      createdAt: iso(d.createdAt),
      updatedAt: iso(d.updatedAt),
    })),
    nextCursor: more && last ? btoa(`${last.d.updatedAt.toISOString()}|${last.d.id}`) : null,
  };
}

/** Legt ein Dokument an; `source` ist der Markup-Text (REST legt leer an und speichert ihn per PATCH). */
export async function createDocument(
  db: Db,
  accountId: string,
  body: CreateDocumentBody,
  source = "",
) {
  const profile = await getProfileOr404(db, accountId, body.profileId);
  // Seiten des neuen Dokuments: Papier = eine Seite; Arbeitsblatt = genau die Quellseiten (+ extraPages).
  const specs: { background: PageBackground; format: PageFormatRow }[] = [];
  if (body.background.kind === "paper")
    specs.push({
      background: { kind: "paper", paper: body.background.paper },
      format: DEFAULT_FORMAT,
    });
  else {
    const w = await getWorksheetOr404(db, accountId, body.background.worksheetId);
    assertWorksheetReady(w);
    const wanted =
      body.background.pageIndex !== undefined
        ? [body.background.pageIndex]
        : w.pagesMeta.map((_, i) => i);
    for (const i of wanted) {
      const meta = worksheetPageMeta(w, i);
      specs.push({
        background: { kind: "worksheet", worksheetId: w.id, pageIndex: i },
        format: formatFromMm(meta.widthMm, meta.heightMm),
      });
    }
    const last = specs[specs.length - 1];
    if (body.extraPages && last)
      for (let i = 0; i < body.extraPages.count; i++)
        specs.push({
          background: { kind: "paper", paper: body.extraPages.paper },
          format: last.format,
        });
  }
  if (specs.length === 0)
    throw new ProblemError(422, ProblemCode.validationFailed, "Das Arbeitsblatt hat keine Seiten.");
  if (specs.length > MAX_PAGES)
    throw new ProblemError(422, ProblemCode.quotaExceeded, "Höchstens 200 Seiten je Dokument.");
  const [{ n } = { n: 0 }] = await db
    .select({ n: count() })
    .from(documents)
    .where(inAccount(documents, accountId));
  if (n >= DOCUMENT_QUOTA)
    throw quotaExceeded("documents", n, DOCUMENT_QUOTA, "Dokument-Kontingent erreicht.");
  const id = newId();
  const doc = await db.transaction(async (tx) => {
    const [d] = await tx
      .insert(documents)
      .values({
        id,
        accountId,
        profileId: profile.id,
        title: body.title,
        source,
        seed: randomSeed(),
        pen: body.pen,
        layout: storedLayout(body.layout),
        libraryId: profile.activeLibraryId,
      })
      .returning();
    await tx.insert(pages).values(
      specs.map((sp, position) => ({
        id: newId(),
        documentId: id,
        accountId,
        position,
        format: sp.format,
        background: sp.background,
      })),
    );
    return d;
  });
  if (!doc) throw new Error("insert failed");
  return documentOut(db, accountId, doc);
}

/** Ändert ein Dokument; bei veralteter `revision` 409 `document.revision_conflict` (REQ-API-032). */
export async function patchDocument(
  db: Db,
  accountId: string,
  id: string,
  body: PatchDocumentBody,
) {
  const [row] = await db
    .update(documents)
    .set({
      revision: sql`${documents.revision} + 1`,
      ...(body.title !== undefined && { title: body.title }),
      ...(body.source !== undefined && { source: body.source }),
      ...(body.fieldTexts !== undefined && { fieldTexts: body.fieldTexts }),
      ...(body.fieldOptions !== undefined && { fieldOptions: body.fieldOptions }),
      ...(body.seed !== undefined && { seed: body.seed }),
      ...(body.pen !== undefined && { pen: body.pen }),
      ...(body.layout !== undefined && { layout: storedLayout(body.layout) }),
    })
    .where(
      inAccount(documents, accountId, eq(documents.id, id), eq(documents.revision, body.revision)),
    )
    .returning();
  if (!row) {
    await getDocumentOr404(db, accountId, id); // 404, falls es das Dokument nicht gibt
    throw new ProblemError(
      409,
      ProblemCode.documentRevisionConflict,
      "Das Dokument wurde inzwischen geändert.",
    );
  }
  // Papier und Format gelten für alle Seiten (Papier nur bei Papierseiten).
  if (body.paper !== undefined || body.format !== undefined) {
    const paper = body.paper;
    const format = body.format;
    await db
      .update(pages)
      .set({
        ...(format !== undefined && { format }),
        ...(paper !== undefined && {
          background: sql`case when ${pages.background}->>'kind' = 'paper' then ${JSON.stringify({ kind: "paper", paper })}::jsonb else ${pages.background} end`,
        }),
      })
      .where(
        inAccount(
          pages,
          accountId,
          eq(pages.documentId, id),
          // Das Format der Arbeitsblattseiten kommt vom Blatt und bleibt unverändert.
          format !== undefined ? sql`${pages.background}->>'kind' = 'paper'` : undefined,
        ),
      );
  }
  return documentOut(db, accountId, row);
}
