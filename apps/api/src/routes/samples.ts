import {
  ActivateVersionParams,
  CellParams,
  type CellQuality,
  CellStrokesBody,
  CreateSampleSessionBody,
  IdParam,
  PatchGlyphVariantBody,
  ProblemCode,
  Uuid,
} from "@gng/api-contract";
import type { Stroke } from "@gng/ink-core";
import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { aad, readStrokes, sealStrokes } from "../crypto/index.ts";
import { newId } from "../db/ids.ts";
import { schema } from "../db/index.ts";
import type { Deps } from "../deps.ts";
import { notFound, ProblemError } from "../errors.ts";
import { iso, jsonBody, params } from "../http.ts";
import { requireMember } from "../middleware/session.ts";
import { inAccount } from "../scope.ts";
import { hasHandwritingConsent } from "../services/consents.ts";
import * as engine from "../services/engine.ts";
import { enqueueJob } from "../services/jobs.ts";
import {
  computeCoverage,
  effectiveHash,
  libraryVersions,
  loadLibrary,
} from "../services/library.ts";
import { getProfileOr404 } from "../services/profiles.ts";
import { profileOut } from "./profiles.ts";

const { sampleSessions, sampleCells, glyphLibraries, glyphs, glyphVariants, profiles } = schema;

export const samplesRoutes = new Hono<AppEnv>();
samplesRoutes.use("/sample-templates", requireMember);
samplesRoutes.use("/sample-sessions/*", requireMember);
samplesRoutes.use("/glyph-variants/*", requireMember);
samplesRoutes.use("/profiles/:id/*", requireMember);

/** Höchstgröße des Bodys einer Zelle (REQ-API-033). */
const MAX_CELL_BYTES = 512 * 1024;

samplesRoutes.get("/sample-templates", (c) =>
  c.json({
    items: engine.listTemplates().map((t) => ({
      key: t.key,
      version: t.version,
      title: t.title,
      description: t.description,
      cellCount: engine.cellCount(t),
    })),
  }),
);

type SessionRow = typeof sampleSessions.$inferSelect;
type CellRow = typeof sampleCells.$inferSelect;

const cellOut = (
  tc: engine.TemplateCell | undefined,
  row: CellRow | undefined,
  key: string,
  strokes: Stroke[],
) => ({
  cellKey: key,
  label: row?.label ?? tc?.label ?? "",
  guide: (row?.guide as engine.TemplateCell["guide"] | undefined) ??
    tc?.guide ?? {
      widthMm: 20,
      heightMm: 28,
      baselineMm: 17,
      xHeightMm: 6,
    },
  strokes,
  minVariants: tc?.field.minVariants ?? 0,
  quality: (row?.quality as CellQuality | null | undefined) ?? null,
  updatedAt: row ? iso(row.updatedAt) : null,
});

async function sessionOut(deps: Deps, accountId: string, s: SessionRow) {
  const { db, dataCrypto } = deps;
  const rows = await db
    .select()
    .from(sampleCells)
    .where(inAccount(sampleCells, accountId, eq(sampleCells.sessionId, s.id)));
  const strokesOf = new Map<string, Stroke[]>();
  for (const r of rows)
    strokesOf.set(r.cellKey, await readStrokes(dataCrypto, accountId, aad.sampleCell(r.id), r));
  const byKey = new Map(rows.map((r) => [r.cellKey, r]));
  const set = engine.getTemplate(s.templateKey);
  const tcells = set ? engine.templateCells(set) : [];
  const cells = tcells.map((tc) =>
    cellOut(tc, byKey.get(tc.cellKey), tc.cellKey, strokesOf.get(tc.cellKey) ?? []),
  );
  for (const r of rows)
    if (!tcells.some((t) => t.cellKey === r.cellKey))
      cells.push(cellOut(undefined, r, r.cellKey, strokesOf.get(r.cellKey) ?? []));
  return {
    id: s.id,
    profileId: s.profileId,
    templateKey: s.templateKey,
    templateVersion: s.templateVersion,
    status: s.status,
    cells,
    createdAt: iso(s.createdAt),
    completedAt: s.completedAt ? iso(s.completedAt) : null,
  };
}

async function getSessionOr404(
  db: AppEnv["Variables"]["deps"]["db"],
  accountId: string,
  id: string,
) {
  const [s] = await db
    .select()
    .from(sampleSessions)
    .where(inAccount(sampleSessions, accountId, eq(sampleSessions.id, id)));
  if (!s) throw notFound("Sitzung nicht gefunden.");
  return s;
}

samplesRoutes.post("/profiles/:id/sample-sessions", async (c) => {
  const { id } = params(c, IdParam);
  const body = await jsonBody(c, CreateSampleSessionBody);
  const deps = c.get("deps");
  const { db, dataCrypto } = deps;
  const { accountId } = c.get("ctx");
  await getProfileOr404(db, accountId, id);
  // AK-ACC-1: ohne Einwilligung zur Probenspeicherung für dieses Profil keine Probensitzung.
  if (!(await hasHandwritingConsent(db, accountId, id)))
    throw new ProblemError(
      422,
      ProblemCode.consentRequired,
      "Für dieses Profil fehlt die Einwilligung zur Speicherung der Handschriftproben.",
      { requiredConsents: ["handwriting_storage"] },
    );
  const set = engine.getTemplate(body.templateKey);
  if (!set) throw new ProblemError(400, ProblemCode.validationFailed, "Unbekanntes Vorlagen-Set.");
  const [row] = await db
    .insert(sampleSessions)
    .values({
      id: newId(),
      accountId,
      profileId: id,
      templateKey: set.key,
      templateVersion: set.version,
    })
    .returning();
  if (!row) throw new Error("insert failed");
  // Neue Sitzung startet mit den zuletzt gespeicherten Feldern früherer, abgeschlossener Sitzungen
  // desselben Sets, damit „ergänzen“ nicht mit leeren Feldern beginnt (spätere Sitzung gewinnt).
  const previous = await db
    .select({ cell: sampleCells })
    .from(sampleCells)
    .innerJoin(sampleSessions, eq(sampleSessions.id, sampleCells.sessionId))
    .where(
      and(
        eq(sampleCells.accountId, accountId),
        eq(sampleSessions.profileId, id),
        eq(sampleSessions.templateKey, set.key),
        eq(sampleSessions.status, "completed"),
      ),
    )
    .orderBy(sampleSessions.createdAt);
  const latest = new Map<string, { cell: (typeof previous)[number]["cell"]; strokes: Stroke[] }>();
  for (const r of previous) {
    const strokes = await readStrokes(dataCrypto, accountId, aad.sampleCell(r.cell.id), r.cell);
    if (strokes.length > 0) latest.set(r.cell.cellKey, { cell: r.cell, strokes });
  }
  if (latest.size > 0) {
    const values = [];
    for (const { cell, strokes } of latest.values()) {
      const id = newId();
      values.push({
        id,
        sessionId: row.id,
        accountId,
        cellKey: cell.cellKey,
        label: cell.label,
        guide: cell.guide,
        strokesEnc: await sealStrokes(dataCrypto, accountId, aad.sampleCell(id), strokes),
        quality: cell.quality,
      });
    }
    await db.insert(sampleCells).values(values);
  }
  return c.json(await sessionOut(deps, accountId, row), 201);
});

samplesRoutes.get("/sample-sessions/:id", async (c) => {
  const { id } = params(c, IdParam);
  const deps = c.get("deps");
  const { accountId } = c.get("ctx");
  return c.json(await sessionOut(deps, accountId, await getSessionOr404(deps.db, accountId, id)));
});

/** REQ-SMP-021/022: Rohstriche unverändert speichern; Druck ist optional (Stift ohne Drucksensor). */
function pressureAvailable(strokes: { points: { p?: number }[] }[]): boolean {
  const ps = strokes
    .flatMap((s) => s.points.map((p) => p.p))
    .filter((p): p is number => p !== undefined);
  return ps.length > 1 && ps.some((p) => p !== ps[0]);
}

samplesRoutes.put("/sample-sessions/:id/cells/:cellKey", async (c) => {
  const { id, cellKey } = params(c, CellParams);
  const body = await jsonBody(c, CellStrokesBody, MAX_CELL_BYTES);
  const { db, dataCrypto } = c.get("deps");
  const { accountId } = c.get("ctx");
  const s = await getSessionOr404(db, accountId, id);
  const set = engine.getTemplate(s.templateKey);
  const tc = set ? engine.findCell(set, cellKey) : undefined;
  if (!tc) throw notFound("Feld nicht in der Vorlage.");
  if (s.status !== "open")
    throw new ProblemError(409, ProblemCode.sessionNotOpen, "Die Sitzung ist nicht mehr offen.");

  let quality: CellQuality | null = null;
  try {
    const p = engine.parseCellKey(cellKey);
    const ns = engine.normalizeSample({
      fieldKey: p?.fieldKey ?? cellKey,
      variant: p?.variant ?? 0,
      strokes: body.strokes,
      guide: tc.guide,
    });
    quality = {
      valid: ns.valid,
      issues: ns.issues.map((i) => i.message),
      stats: {
        inkLengthMm: ns.stats.inkLengthMm,
        strokeCount: ns.stats.strokeCount,
        slantDeg: ns.stats.slantDeg,
        topAboveBaselineMm: ns.stats.topAboveBaselineMm,
      },
    };
  } catch {
    quality = null;
  }

  // Die AAD bindet die Zeilen-ID: bei einer bestehenden Zelle deren ID verwenden, sonst eine neue.
  const [existing] = await db
    .select({ id: sampleCells.id })
    .from(sampleCells)
    .where(
      inAccount(
        sampleCells,
        accountId,
        eq(sampleCells.sessionId, id),
        eq(sampleCells.cellKey, cellKey),
      ),
    );
  const cellId = existing?.id ?? newId();
  let strokesEnc = await sealStrokes(dataCrypto, accountId, aad.sampleCell(cellId), body.strokes);
  let [row] = await db
    .insert(sampleCells)
    .values({
      id: cellId,
      sessionId: id,
      accountId,
      cellKey,
      label: tc.label,
      guide: { ...tc.guide },
      strokes: null,
      strokesEnc,
      quality,
    })
    .onConflictDoUpdate({
      target: [sampleCells.sessionId, sampleCells.cellKey],
      set: { strokes: null, strokesEnc, quality, updatedAt: new Date() },
      setWhere: eq(sampleCells.accountId, accountId),
    })
    .returning();
  // Paralleler Erstschreiber hat die Zeile mit anderer ID angelegt: mit deren ID neu versiegeln.
  if (row && row.id !== cellId) {
    strokesEnc = await sealStrokes(dataCrypto, accountId, aad.sampleCell(row.id), body.strokes);
    [row] = await db
      .update(sampleCells)
      .set({ strokesEnc })
      .where(inAccount(sampleCells, accountId, eq(sampleCells.id, row.id)))
      .returning();
  }
  await db
    .update(sampleSessions)
    .set({
      deviceInfo: {
        ...s.deviceInfo,
        userAgent: body.device.userAgent,
        pointerType: body.device.pointerType,
        ...(body.device.dpr !== undefined && { dpr: body.device.dpr }),
        ...(body.device.mmPerPx !== undefined && { mmPerPx: body.device.mmPerPx }),
        ...(body.device.canvasPx !== undefined && { canvasPx: body.device.canvasPx }),
        pressureAvailable: pressureAvailable(body.strokes),
      },
    })
    .where(inAccount(sampleSessions, accountId, eq(sampleSessions.id, id)));
  return c.json(cellOut(tc, row, cellKey, body.strokes));
});

samplesRoutes.delete("/sample-sessions/:id/cells/:cellKey", async (c) => {
  const { id, cellKey } = params(c, CellParams);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  const s = await getSessionOr404(db, accountId, id);
  if (s.status !== "open")
    throw new ProblemError(409, ProblemCode.sessionNotOpen, "Die Sitzung ist nicht mehr offen.");
  await db
    .delete(sampleCells)
    .where(
      inAccount(
        sampleCells,
        accountId,
        eq(sampleCells.sessionId, id),
        eq(sampleCells.cellKey, cellKey),
      ),
    );
  return c.body(null, 204);
});

samplesRoutes.post("/sample-sessions/:id/complete", async (c) => {
  const { id } = params(c, IdParam);
  const deps = c.get("deps");
  const { accountId } = c.get("ctx");
  const s = await getSessionOr404(deps.db, accountId, id);
  if (s.status === "abandoned")
    throw new ProblemError(409, ProblemCode.sessionNotOpen, "Die Sitzung wurde abgebrochen.");
  const cells = await deps.db
    .select({
      id: sampleCells.id,
      strokes: sampleCells.strokes,
      strokesEnc: sampleCells.strokesEnc,
    })
    .from(sampleCells)
    .where(inAccount(sampleCells, accountId, eq(sampleCells.sessionId, id)));
  let hasStrokes = false;
  for (const x of cells) {
    const st = await readStrokes(deps.dataCrypto, accountId, aad.sampleCell(x.id), x);
    if (st.length > 0) {
      hasStrokes = true;
      break;
    }
  }
  if (!hasStrokes)
    throw new ProblemError(
      422,
      ProblemCode.sessionEmpty,
      "Die Sitzung enthält noch keine Striche.",
    );
  if (s.status === "open")
    await deps.db
      .update(sampleSessions)
      .set({ status: "completed", completedAt: new Date() })
      .where(inAccount(sampleSessions, accountId, eq(sampleSessions.id, id)));
  const job = await enqueueJob(deps, {
    accountId,
    kind: "glyphs.build",
    subjectType: "profile",
    subjectId: s.profileId,
    data: { profileId: s.profileId, sessionId: id },
  });
  return c.json(job, 202);
});

// ---- Glyphenbibliothek

samplesRoutes.get("/profiles/:id/glyph-library", async (c) => {
  const { id } = params(c, IdParam);
  const deps = c.get("deps");
  const { db } = deps;
  const { accountId } = c.get("ctx");
  const p = await getProfileOr404(db, accountId, id);
  if (!p.activeLibraryId) throw notFound("Noch keine Glyphenbibliothek.");
  const lib = await loadLibrary(deps, accountId, p.activeLibraryId);
  const etag = `"${lib.contentHash}"`;
  if (c.req.header("if-none-match") === etag) {
    return c.body(null, 304, { ETag: etag });
  }
  c.header("ETag", etag);
  c.header("Cache-Control", "private, no-cache");
  return c.json(lib);
});

samplesRoutes.get("/profiles/:id/glyph-library/versions", async (c) => {
  const { id } = params(c, IdParam);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  const p = await getProfileOr404(db, accountId, id);
  const rows = await libraryVersions(db, accountId, id);
  return c.json({
    items: rows.map((l) => ({
      id: l.id,
      version: l.version,
      engineVersion: l.engineVersion,
      contentHash: l.contentHash,
      active: l.id === p.activeLibraryId,
      createdAt: iso(l.createdAt),
    })),
  });
});

samplesRoutes.post("/profiles/:id/glyph-library/versions/:v/activate", async (c) => {
  const { id, v } = params(c, ActivateVersionParams);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  await getProfileOr404(db, accountId, id);
  const [lib] = await db
    .select()
    .from(glyphLibraries)
    .where(
      inAccount(
        glyphLibraries,
        accountId,
        eq(glyphLibraries.profileId, id),
        eq(glyphLibraries.version, v),
      ),
    );
  if (!lib) throw notFound("Version nicht gefunden.");
  const [row] = await db
    .update(profiles)
    .set({ activeLibraryId: lib.id })
    .where(inAccount(profiles, accountId, eq(profiles.id, id)))
    .returning();
  if (!row) throw notFound();
  return c.json(profileOut(row));
});

samplesRoutes.patch("/glyph-variants/:id", async (c) => {
  const { id } = params(c, IdParam);
  const body = await jsonBody(c, PatchGlyphVariantBody);
  const { db } = c.get("deps");
  const { accountId } = c.get("ctx");
  const [hit] = await db
    .select({ libraryId: glyphs.libraryId })
    .from(glyphVariants)
    .innerJoin(glyphs, eq(glyphs.id, glyphVariants.glyphId))
    .where(inAccount(glyphVariants, accountId, eq(glyphVariants.id, id)));
  if (!hit) throw notFound("Variante nicht gefunden.");
  await db
    .update(glyphVariants)
    .set({ enabled: body.enabled })
    .where(inAccount(glyphVariants, accountId, eq(glyphVariants.id, id)));
  const [lib] = await db
    .select({ hash: glyphLibraries.contentHash })
    .from(glyphLibraries)
    .where(inAccount(glyphLibraries, accountId, eq(glyphLibraries.id, hit.libraryId)));
  const disabled = await db
    .select({ id: glyphVariants.id })
    .from(glyphVariants)
    .innerJoin(glyphs, eq(glyphs.id, glyphVariants.glyphId))
    .where(
      and(
        eq(glyphs.libraryId, hit.libraryId),
        eq(glyphVariants.enabled, false),
        eq(glyphVariants.accountId, accountId),
      ),
    );
  return c.json({
    id,
    enabled: body.enabled,
    libraryContentHash: effectiveHash(
      lib?.hash ?? "",
      disabled.map((d) => d.id),
    ),
  });
});

samplesRoutes.get("/profiles/:id/coverage", async (c) => {
  const { id } = params(c, IdParam);
  const deps = c.get("deps");
  const { accountId } = c.get("ctx");
  const p = await getProfileOr404(deps.db, accountId, id);
  return c.json(await computeCoverage(deps, accountId, p.activeLibraryId));
});

void desc;
