/**
 * Arbeitsblätter (Spec 07 §3.5, ADR-0018): Upload (nur Größe und Magic Bytes, kein Parsing), Liste,
 * Seitenbilder, Felder, Entzerren, Löschen. Alle Abfragen laufen über `inAccount`.
 */
import { createHash } from "node:crypto";
import {
  CreateFieldBody,
  FieldParams,
  IdParam,
  ListWorksheetsQuery,
  PageImageParams,
  PageImageQuery,
  PatchFieldBody,
  ProblemCode,
  RATE_LIMITS,
  RectifyBody,
  UPLOAD_LIMITS,
} from "@gng/api-contract";
import { and, asc, desc, eq, lt, max, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { newId } from "../db/ids.ts";
import { schema } from "../db/index.ts";
import { conflict, notFound, ProblemError, quotaExceeded } from "../errors.ts";
import { jsonBody, params, query } from "../http.ts";
import { rateLimitPerAccount } from "../middleware/rate-limit.ts";
import { requireMember } from "../middleware/session.ts";
import { inAccount } from "../scope.ts";
import { enqueueJob } from "../services/jobs.ts";
import {
  DEFAULT_RASTER_WIDTH,
  extOf,
  fieldOut,
  getSealed,
  getWorksheetOr404,
  type KnownKind,
  MIME,
  PAGE_IMAGE_WIDTHS,
  pageImageKey,
  putSealed,
  quarantineKey,
  sniffKind,
  summaryOut,
  usedByDocuments,
  worksheetObjectKeys,
  worksheetOut,
} from "../services/worksheets.ts";
import { storageUsed } from "./me.ts";

const { worksheets, worksheetFields, tenantAccount } = schema;

export const worksheetsRoutes = new Hono<AppEnv>();
worksheetsRoutes.use("/worksheets/*", requireMember);
worksheetsRoutes.use("/worksheets", requireMember);

/** Multipart-Rahmen (Header, Feldnamen) zusätzlich zu den Nutzdaten. */
const MULTIPART_OVERHEAD = 64 * 1024;

const tooLarge = (what: string) =>
  new ProblemError(413, ProblemCode.payloadTooLarge, `${what} ist zu groß.`);

const usedSql = (table: typeof worksheets) =>
  sql<number>`(select count(distinct pg.document_id)::int from pages pg where pg.account_id = ${table.accountId} and pg.background->>'worksheetId' = ${table.id}::text)`;

// ---- Upload

worksheetsRoutes.post(
  "/worksheets",
  rateLimitPerAccount(RATE_LIMITS.uploadsPerAccount),
  async (c) => {
    const deps = c.get("deps");
    const { db } = deps;
    const { accountId } = c.get("ctx");

    const declared = Number(c.req.header("content-length") ?? "0");
    if (declared > UPLOAD_LIMITS.maxTotalBytes + MULTIPART_OVERHEAD) throw tooLarge("Der Upload");
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      throw new ProblemError(
        400,
        ProblemCode.validationFailed,
        "Erwartet multipart/form-data mit dem Feld „file“.",
      );
    }
    const entries = form.getAll(UPLOAD_LIMITS.formField);
    const files = entries.filter((e): e is File => typeof e !== "string");
    if (files.length === 0 || files.length !== entries.length)
      throw new ProblemError(
        400,
        ProblemCode.validationFailed,
        `Das Formularfeld „${UPLOAD_LIMITS.formField}“ mit mindestens einer Datei fehlt.`,
      );
    const totalDeclared = files.reduce((s, f) => s + f.size, 0);
    if (totalDeclared > UPLOAD_LIMITS.maxTotalBytes) throw tooLarge("Der Upload");

    // Typ je Datei über Magic Bytes, danach Größe je Typ.
    const items: { name: string; bytes: Uint8Array; kind: KnownKind }[] = [];
    for (const f of files) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const kind = sniffKind(bytes);
      if (kind === "heic")
        throw new ProblemError(
          415,
          ProblemCode.uploadHeicUnsupported,
          "HEIC/HEIF wird nicht unterstützt. Bitte als JPEG hochladen.",
        );
      if (kind === "unknown")
        throw new ProblemError(
          415,
          ProblemCode.unsupportedMediaType,
          "Nur PDF, JPEG, PNG und WebP werden unterstützt.",
        );
      const limit = kind === "pdf" ? UPLOAD_LIMITS.pdf.maxBytes : UPLOAD_LIMITS.image.maxBytes;
      if (bytes.length > limit) throw tooLarge(kind === "pdf" ? "Das PDF" : "Das Foto");
      items.push({ name: f.name || "arbeitsblatt", bytes, kind });
    }
    const pdfs = items.filter((i) => i.kind === "pdf").length;
    if (pdfs > 0 && items.length > 1)
      throw new ProblemError(
        422,
        ProblemCode.uploadTooManyFiles,
        "Entweder ein PDF oder mehrere Fotos, nicht gemischt.",
      );
    if (items.length > UPLOAD_LIMITS.maxImagesPerUpload)
      throw new ProblemError(
        422,
        ProblemCode.uploadTooManyFiles,
        `Höchstens ${UPLOAD_LIMITS.maxImagesPerUpload} Fotos je Upload.`,
      );

    // Kontingent Speicher (REQ-API-043): Originalgrößen zählen mit.
    const total = items.reduce((s, i) => s + i.bytes.length, 0);
    const [acc] = await db
      .select({ q: tenantAccount.quotaStorageBytes })
      .from(tenantAccount)
      .where(eq(tenantAccount.id, accountId));
    const used = await storageUsed(db, accountId);
    if (acc && used + total > acc.q)
      throw quotaExceeded("storageBytes", used, acc.q, "Speicher-Kontingent erreicht.");

    const id = newId();
    const first = items[0];
    if (!first) throw new Error("unreachable");
    const hash = createHash("sha256");
    const keys: string[] = [];
    try {
      for (const [i, it] of items.entries()) {
        hash.update(it.bytes);
        const key = quarantineKey(accountId, id, i, extOf(it.kind));
        await putSealed(deps, accountId, key, it.bytes, MIME[it.kind]);
        keys.push(key);
      }
      const baseName = first.name.replace(/^.*[\\/]/, "").slice(0, 180) || "arbeitsblatt";
      const originalName = items.length > 1 ? `${baseName} (+${items.length - 1})` : baseName;
      const [row] = await db
        .insert(worksheets)
        .values({
          id,
          accountId,
          originalName,
          mime: MIME[first.kind],
          storageKey: keys[0] as string,
          sha256: hash.digest("hex"),
          sizeBytes: total,
          pageCount: first.kind === "pdf" ? 0 : items.length,
          pagesMeta: [],
          analysisStatus: "pending",
        })
        .returning();
      if (!row) throw new Error("insert failed");
      const job = await enqueueJob(deps, {
        accountId,
        kind: "worksheet.analyze",
        subjectType: "worksheet",
        subjectId: id,
        data: { worksheetId: id },
      });
      return c.json({ worksheet: worksheetOut(row, 0), jobId: job.id }, 202);
    } catch (err) {
      await Promise.all(keys.map((k) => deps.storage.remove(k).catch(() => {})));
      await db.delete(worksheets).where(inAccount(worksheets, accountId, eq(worksheets.id, id)));
      throw err;
    }
  },
);

// ---- Liste und Details

worksheetsRoutes.get("/worksheets", async (c) => {
  const q = query(c, ListWorksheetsQuery);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  let cursorCond: ReturnType<typeof or>;
  if (q.cursor) {
    try {
      const [ts, cid] = atob(q.cursor).split("|");
      const t = new Date(ts ?? "");
      if (Number.isNaN(t.getTime()) || !cid) throw new Error("bad");
      cursorCond = or(
        lt(worksheets.createdAt, t),
        and(eq(worksheets.createdAt, t), lt(worksheets.id, cid)),
      );
    } catch {
      throw new ProblemError(400, ProblemCode.validationFailed, "Ungültiger Cursor.");
    }
  }
  const rows = await db
    .select({ w: worksheets, used: usedSql(worksheets) })
    .from(worksheets)
    .where(inAccount(worksheets, accountId, cursorCond))
    .orderBy(desc(worksheets.createdAt), desc(worksheets.id))
    .limit(q.limit + 1);
  const items = rows.slice(0, q.limit);
  const last = items[items.length - 1];
  return c.json({
    items: items.map(({ w, used }) => summaryOut(w, used)),
    nextCursor:
      rows.length > q.limit && last ? btoa(`${last.w.createdAt.toISOString()}|${last.w.id}`) : null,
  });
});

worksheetsRoutes.get("/worksheets/:id", async (c) => {
  const { id } = params(c, IdParam);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  const w = await getWorksheetOr404(db, accountId, id);
  return c.json(worksheetOut(w, await usedByDocuments(db, accountId, id)));
});

// ---- Seitenbild

worksheetsRoutes.get("/worksheets/:id/pages/:n/image", async (c) => {
  const { id, n } = params(c, PageImageParams);
  const q = query(c, PageImageQuery);
  const deps = c.get("deps");
  const { accountId } = c.get("ctx");
  const w = await getWorksheetOr404(deps.db, accountId, id);
  const meta = w.pagesMeta[n];
  if (!meta?.rasterKey) throw notFound("Seite nicht gefunden.");
  const wanted = q.w ?? DEFAULT_RASTER_WIDTH;
  const width =
    PAGE_IMAGE_WIDTHS.find((x) => x >= wanted) ??
    (PAGE_IMAGE_WIDTHS[PAGE_IMAGE_WIDTHS.length - 1] as number);
  let bytes: Uint8Array;
  try {
    bytes = await getSealed(deps, accountId, pageImageKey(accountId, id, n, width));
  } catch {
    throw notFound("Seitenbild nicht gefunden.");
  }
  const etag = `"${createHash("sha1").update(bytes).digest("hex")}"`;
  const headers = {
    etag,
    "cache-control": "private, no-cache",
    "x-content-type-options": "nosniff",
  };
  const inm = c.req.header("if-none-match");
  if (inm && inm.split(",").some((t) => t.trim() === etag))
    return new Response(null, { status: 304, headers });
  return new Response(bytes as BodyInit, {
    headers: { ...headers, "content-type": "image/webp", "content-length": String(bytes.length) },
  });
});

// ---- Neu analysieren

worksheetsRoutes.post("/worksheets/:id/analyze", async (c) => {
  const { id } = params(c, IdParam);
  const deps = c.get("deps");
  const { accountId } = c.get("ctx");
  const w = await getWorksheetOr404(deps.db, accountId, id);
  if (w.analysisStatus === "pending" || w.analysisStatus === "running")
    throw conflict("worksheet.busy", "Das Arbeitsblatt wird gerade analysiert.");
  await deps.db
    .update(worksheets)
    .set({ analysisStatus: "pending", analysisError: null })
    .where(inAccount(worksheets, accountId, eq(worksheets.id, id)));
  const job = await enqueueJob(deps, {
    accountId,
    kind: "worksheet.analyze",
    subjectType: "worksheet",
    subjectId: id,
    data: { worksheetId: id },
  });
  return c.json({ job }, 202);
});

// ---- Entzerren

worksheetsRoutes.post("/worksheets/:id/rectify", async (c) => {
  const { id } = params(c, IdParam);
  const body = await jsonBody(c, RectifyBody);
  const deps = c.get("deps");
  const { db } = deps;
  const { accountId } = c.get("ctx");
  const w = await getWorksheetOr404(db, accountId, id);
  if (w.mime === "application/pdf")
    throw new ProblemError(
      422,
      ProblemCode.worksheetNotPhoto,
      "Entzerren geht nur bei Foto-Arbeitsblättern.",
    );
  if (w.analysisStatus === "pending" || w.analysisStatus === "running")
    throw conflict("worksheet.busy", "Das Arbeitsblatt wird gerade analysiert.");
  if (w.analysisStatus === "failed" && w.pageCount === 0)
    throw new ProblemError(422, ProblemCode.validationFailed, "Die Analyse ist fehlgeschlagen.");
  if (body.pageIndex >= w.pageCount)
    throw new ProblemError(422, ProblemCode.validationFailed, "Die Seite gibt es nicht.");
  await db
    .update(worksheets)
    .set({ analysisStatus: "pending", analysisError: null })
    .where(inAccount(worksheets, accountId, eq(worksheets.id, id)));
  const job = await enqueueJob(deps, {
    accountId,
    kind: "worksheet.rectify",
    subjectType: "worksheet",
    subjectId: id,
    data: {
      worksheetId: id,
      pageIndex: body.pageIndex,
      corners: body.corners,
      target: body.target,
      scanLook: body.scanLook,
    },
  });
  return c.json({ job }, 202);
});

// ---- Felder

worksheetsRoutes.get("/worksheets/:id/fields", async (c) => {
  const { id } = params(c, IdParam);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  await getWorksheetOr404(db, accountId, id);
  const rows = await db
    .select()
    .from(worksheetFields)
    .where(inAccount(worksheetFields, accountId, eq(worksheetFields.worksheetId, id)))
    .orderBy(asc(worksheetFields.orderIndex), asc(worksheetFields.pageIndex));
  return c.json({ items: rows.map(fieldOut) });
});

worksheetsRoutes.post("/worksheets/:id/fields", async (c) => {
  const { id } = params(c, IdParam);
  const body = await jsonBody(c, CreateFieldBody);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  const w = await getWorksheetOr404(db, accountId, id);
  if (body.pageIndex >= Math.max(w.pageCount, 1))
    throw new ProblemError(422, ProblemCode.validationFailed, "Die Seite gibt es nicht.");
  const [m] = await db
    .select({ m: max(worksheetFields.orderIndex) })
    .from(worksheetFields)
    .where(inAccount(worksheetFields, accountId, eq(worksheetFields.worksheetId, id)));
  const [row] = await db
    .insert(worksheetFields)
    .values({
      id: newId(),
      worksheetId: id,
      accountId,
      pageIndex: body.pageIndex,
      kind: body.kind,
      rect: body.rect,
      linePitchMm: body.linePitchMm ?? null,
      source: "manual",
      status: "confirmed",
      confidence: null,
      orderIndex: body.orderIndex ?? (m?.m ?? -1) + 1,
    })
    .returning();
  if (!row) throw new Error("insert failed");
  return c.json(fieldOut(row), 201);
});

worksheetsRoutes.patch("/worksheets/:id/fields/:fieldId", async (c) => {
  const { id, fieldId } = params(c, FieldParams);
  const body = await jsonBody(c, PatchFieldBody);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  await getWorksheetOr404(db, accountId, id);
  const geometry =
    body.kind !== undefined || body.rect !== undefined || body.linePitchMm !== undefined;
  const [row] = await db
    .update(worksheetFields)
    .set({
      ...(body.kind !== undefined && { kind: body.kind }),
      ...(body.rect !== undefined && { rect: body.rect }),
      ...(body.linePitchMm !== undefined && { linePitchMm: body.linePitchMm }),
      ...(body.orderIndex !== undefined && { orderIndex: body.orderIndex }),
      // Wer ein Feld bearbeitet, bestätigt es (außer Status wird ausdrücklich gesetzt).
      ...(body.status !== undefined
        ? { status: body.status }
        : geometry && { status: "confirmed" as const }),
    })
    .where(
      inAccount(
        worksheetFields,
        accountId,
        eq(worksheetFields.id, fieldId),
        eq(worksheetFields.worksheetId, id),
      ),
    )
    .returning();
  if (!row) throw notFound("Feld nicht gefunden.");
  return c.json(fieldOut(row));
});

worksheetsRoutes.delete("/worksheets/:id/fields/:fieldId", async (c) => {
  const { id, fieldId } = params(c, FieldParams);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  await getWorksheetOr404(db, accountId, id);
  const rows = await db
    .delete(worksheetFields)
    .where(
      inAccount(
        worksheetFields,
        accountId,
        eq(worksheetFields.id, fieldId),
        eq(worksheetFields.worksheetId, id),
      ),
    )
    .returning({ id: worksheetFields.id });
  if (rows.length === 0) throw notFound("Feld nicht gefunden.");
  return c.body(null, 204);
});

// ---- Löschen

worksheetsRoutes.delete("/worksheets/:id", async (c) => {
  const { id } = params(c, IdParam);
  const { db, storage } = c.get("deps");
  const { accountId } = c.get("ctx");
  const w = await getWorksheetOr404(db, accountId, id);
  if ((await usedByDocuments(db, accountId, id)) > 0)
    throw new ProblemError(
      409,
      ProblemCode.worksheetInUse,
      "Das Arbeitsblatt wird noch von Dokumenten verwendet.",
    );
  const keys = await worksheetObjectKeys(storage, w);
  await db.delete(worksheets).where(inAccount(worksheets, accountId, eq(worksheets.id, id)));
  await Promise.all(keys.map((k) => storage.remove(k).catch(() => {})));
  return c.body(null, 204);
});
