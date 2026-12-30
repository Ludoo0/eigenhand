import { createHash } from "node:crypto";
import { type Coverage, parseCellKey } from "@gng/api-contract";
import type { Glyph, GlyphLibrary } from "@gng/ink-core";
import { and, asc, desc, eq, inArray, max } from "drizzle-orm";
import { aad, type DataCrypto, readStrokes, sealStrokes } from "../crypto/index.ts";
import { newId } from "../db/ids.ts";
import { type Db, schema } from "../db/index.ts";
import { notFound, ProblemError } from "../errors.ts";
import { inAccount } from "../scope.ts";
import * as engine from "./engine.ts";

const { glyphLibraries, glyphs, glyphVariants, sampleCells, sampleSessions, profiles } = schema;

/** DB plus Verschlüsselung: alles, was Striche lesen oder schreiben will (ADR-0017). */
export type CryptoDeps = { db: Db; dataCrypto: DataCrypto };

/** Bibliothek aus den abgeschlossenen Sitzungen eines Profils bauen und speichern (Job `glyphs.build`). */
export async function buildAndStoreLibrary(
  deps: CryptoDeps,
  args: { accountId: string; profileId: string },
): Promise<{ libraryId: string; version: number }> {
  const { db, dataCrypto } = deps;
  const { accountId, profileId } = args;
  const sessions = await db
    .select()
    .from(sampleSessions)
    .where(
      inAccount(
        sampleSessions,
        accountId,
        eq(sampleSessions.profileId, profileId),
        eq(sampleSessions.status, "completed"),
      ),
    )
    .orderBy(asc(sampleSessions.createdAt));
  if (sessions.length === 0)
    throw new ProblemError(422, "export.no_glyphs", "Keine abgeschlossene Probe.");

  const cells = await db
    .select()
    .from(sampleCells)
    .where(
      inAccount(
        sampleCells,
        accountId,
        inArray(
          sampleCells.sessionId,
          sessions.map((s) => s.id),
        ),
      ),
    );
  const sessionOrder = new Map(sessions.map((s, i) => [s.id, i]));
  const sessionById = new Map(sessions.map((s) => [s.id, s]));

  // Spätere Sitzung gewinnt je (Vorlagen-Set, cellKey).
  const latest = new Map<string, (typeof cells)[number]>();
  for (const c of [...cells].sort(
    (a, b) => (sessionOrder.get(a.sessionId) ?? 0) - (sessionOrder.get(b.sessionId) ?? 0),
  )) {
    const s = sessionById.get(c.sessionId);
    latest.set(`${s?.templateKey}|${c.cellKey}`, c);
  }

  const cellOfVariant = new Map<string, string>();
  const samples: engine.NormalizedSample[] = [];
  const sentenceInputs: engine.SampleInput[] = [];
  for (const c of latest.values()) {
    const s = sessionById.get(c.sessionId);
    const set = s ? engine.getTemplate(s.templateKey) : undefined;
    const parsed = engine.parseCellKey(c.cellKey);
    const field = set?.fields.find((f) => f.key === parsed?.fieldKey);
    if (!parsed || !field) continue;
    const strokes = await readStrokes(dataCrypto, accountId, aad.sampleCell(c.id), c);
    if (strokes.length === 0) continue;
    const guide = c.guide as {
      widthMm: number;
      heightMm: number;
      baselineMm: number;
      xHeightMm: number;
    };
    const input: engine.SampleInput = {
      fieldKey: parsed.fieldKey,
      variant: parsed.variant,
      strokes,
      guide,
      id: newId(),
    };
    if (field.kind === "sentence") sentenceInputs.push(input);
    const ns = engine.normalizeSample(input);
    if (ns.variant) cellOfVariant.set(ns.variant.id, c.id);
    samples.push(ns);
  }

  const [{ v } = { v: 0 }] = await db
    .select({ v: max(glyphLibraries.version) })
    .from(glyphLibraries)
    .where(inAccount(glyphLibraries, accountId, eq(glyphLibraries.profileId, profileId)));
  const version = (v ?? 0) + 1;
  const libraryId = newId();
  const { library } = engine.buildLibrary({ id: libraryId, profileId, version, samples });
  if (library.glyphs.length === 0)
    throw new ProblemError(422, "export.no_glyphs", "Keine gültigen Proben für eine Bibliothek.");

  // Profil-Metriken (Wortabstand, Drift, Strichbreite) aus den Kontrollsätzen; ohne Sätze keine.
  const profile = sentenceInputs.length > 0 ? engine.computeProfileMetrics(sentenceInputs) : null;
  const stored: GlyphLibrary = {
    ...library,
    metrics: {
      ...library.metrics,
      ...(profile && { meanStrokeWidthMm: profile.meanStrokeWidthMm, profile }),
    },
  };

  await storeLibrary(deps, {
    accountId,
    library: stored,
    sourceSessionIds: sessions.map((s) => s.id),
    cellOfVariant,
  });
  return { libraryId, version };
}

/** Speichert eine fertige Bibliothek (Glyphen, Varianten) und aktiviert sie für das Profil. */
export async function storeLibrary(
  deps: CryptoDeps,
  args: {
    accountId: string;
    library: GlyphLibrary;
    sourceSessionIds?: string[];
    cellOfVariant?: Map<string, string>;
  },
): Promise<void> {
  const { db, dataCrypto } = deps;
  const { accountId, library } = args;
  // Vor der Transaktion versiegeln (asynchron, DEK wird bei Bedarf angelegt).
  const sealed = new Map<string, Uint8Array>();
  for (const g of library.glyphs)
    for (const v of g.variants)
      sealed.set(v.id, await sealStrokes(dataCrypto, accountId, aad.glyphVariant(v.id), v.strokes));
  const libraryId = library.id;
  const profileId = library.profileId;
  const version = library.version;
  await db.transaction(async (tx) => {
    await tx.insert(glyphLibraries).values({
      id: libraryId,
      accountId,
      profileId,
      version,
      engineVersion: library.engineVersion,
      sourceSessionIds: args.sourceSessionIds ?? [],
      metrics: library.metrics,
      contentHash: library.contentHash,
    });
    for (const g of library.glyphs) {
      const glyphId = newId();
      await tx
        .insert(glyphs)
        .values({ id: glyphId, libraryId, accountId, key: g.key, kind: g.kind });
      await tx.insert(glyphVariants).values(
        g.variants.map((v2) => ({
          id: v2.id,
          glyphId,
          accountId,
          sourceCellId: args.cellOfVariant?.get(v2.id) ?? null,
          strokesEnc: sealed.get(v2.id) as Uint8Array,
          advance: v2.advance,
          entry: v2.entry,
          exit: v2.exit,
          bbox: v2.bbox,
        })),
      );
    }
    await tx
      .update(profiles)
      .set({ activeLibraryId: libraryId })
      .where(inAccount(profiles, accountId, eq(profiles.id, profileId)));
  });
}

/** Hash der wirksamen Bibliothek: Basis-Hash, bei deaktivierten Varianten zusätzlich deren IDs. */
export function effectiveHash(contentHash: string, disabledIds: string[]): string {
  if (disabledIds.length === 0) return contentHash;
  return createHash("sha256")
    .update(`${contentHash}:${[...disabledIds].sort().join(",")}`)
    .digest("hex");
}

/** Lädt eine Bibliothek als `GlyphLibrary` (nur aktivierte Varianten). */
export async function loadLibrary(
  deps: CryptoDeps,
  accountId: string,
  libraryId: string,
): Promise<GlyphLibrary> {
  const { db, dataCrypto } = deps;
  const [lib] = await db
    .select()
    .from(glyphLibraries)
    .where(inAccount(glyphLibraries, accountId, eq(glyphLibraries.id, libraryId)));
  if (!lib) throw notFound("Bibliothek nicht gefunden.");
  const gs = await db
    .select()
    .from(glyphs)
    .where(inAccount(glyphs, accountId, eq(glyphs.libraryId, libraryId)))
    .orderBy(asc(glyphs.key));
  const vs = gs.length
    ? await db
        .select()
        .from(glyphVariants)
        .where(
          inAccount(
            glyphVariants,
            accountId,
            inArray(
              glyphVariants.glyphId,
              gs.map((g) => g.id),
            ),
          ),
        )
    : [];
  const disabled = vs.filter((v) => !v.enabled).map((v) => v.id);
  const outGlyphs: Glyph[] = [];
  for (const g of gs) {
    const variants: Glyph["variants"] = [];
    const mine = vs
      .filter((v) => v.glyphId === g.id && v.enabled)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const v of mine)
      variants.push({
        id: v.id,
        strokes: await readStrokes(dataCrypto, accountId, aad.glyphVariant(v.id), v),
        advance: v.advance,
        entry: v.entry,
        exit: v.exit,
        bbox: v.bbox,
      });
    if (variants.length > 0) outGlyphs.push({ key: g.key, kind: g.kind, variants });
  }
  return {
    id: lib.id,
    profileId: lib.profileId,
    version: lib.version,
    engineVersion: lib.engineVersion,
    contentHash: effectiveHash(lib.contentHash, disabled),
    metrics: lib.metrics,
    glyphs: outGlyphs,
  };
}

/**
 * Abdeckung der aktiven Bibliothek (Spec 02 §6) über `computeCoverage` der Engine: Jede aktivierte
 * Variante zählt als gültige Probe ihres Felds (Feld über die Quellzelle).
 */
export async function computeCoverage(
  deps: CryptoDeps,
  accountId: string,
  libraryId: string | null,
): Promise<Coverage> {
  const { db, dataCrypto } = deps;
  const samples: { fieldKey: string; valid: boolean }[] = [];
  if (libraryId) {
    const rows = await db
      .select({ cellKey: sampleCells.cellKey })
      .from(glyphVariants)
      .innerJoin(glyphs, eq(glyphs.id, glyphVariants.glyphId))
      .innerJoin(sampleCells, eq(sampleCells.id, glyphVariants.sourceCellId))
      .where(
        and(
          eq(glyphs.libraryId, libraryId),
          eq(glyphs.accountId, accountId),
          eq(glyphVariants.enabled, true),
        ),
      );
    for (const r of rows) {
      const p = parseCellKey(r.cellKey);
      if (p) samples.push({ fieldKey: p.fieldKey, valid: true });
    }
    // Kontrollsätze erzeugen keine Glyphen-Varianten (glyphKind null), zählen aber als geschrieben,
    // sobald ihre Zelle in einer Quell-Sitzung der Bibliothek Striche hat.
    const [lib] = await db
      .select({ sources: glyphLibraries.sourceSessionIds })
      .from(glyphLibraries)
      .where(and(eq(glyphLibraries.id, libraryId), eq(glyphLibraries.accountId, accountId)));
    if (lib && lib.sources.length > 0) {
      const sentenceCells = await db
        .select({
          id: sampleCells.id,
          cellKey: sampleCells.cellKey,
          strokes: sampleCells.strokes,
          strokesEnc: sampleCells.strokesEnc,
        })
        .from(sampleCells)
        .innerJoin(sampleSessions, eq(sampleSessions.id, sampleCells.sessionId))
        .where(
          and(
            eq(sampleCells.accountId, accountId),
            inArray(sampleCells.sessionId, lib.sources),
            inArray(sampleSessions.templateKey, ["saetze", "saetze_en"]),
          ),
        );
      const seen = new Set<string>();
      for (const r of sentenceCells) {
        const p = parseCellKey(r.cellKey);
        if (!p || seen.has(r.cellKey)) continue;
        const st = await readStrokes(dataCrypto, accountId, aad.sampleCell(r.id), r);
        if (st.length === 0) continue;
        seen.add(r.cellKey);
        samples.push({ fieldKey: p.fieldKey, valid: true });
      }
    }
  }
  const report = engine.computeCoverage(samples, 2);
  const bySet: Coverage["bySet"] = {};
  for (const set of report.sets) {
    const required = set.items.reduce((n, i) => n + i.wanted, 0);
    const captured = set.items.reduce((n, i) => n + Math.min(i.variants, i.wanted), 0);
    if (required > 0) bySet[set.set] = { captured, required, ratio: captured / required };
  }
  return {
    libraryId,
    ratio: report.ratio,
    missing: report.missing,
    sparse: report.sparse.map((i) => ({ key: i.fieldKey, variants: i.variants, wanted: i.wanted })),
    bySet,
  };
}

export async function libraryVersions(db: Db, accountId: string, profileId: string) {
  return db
    .select()
    .from(glyphLibraries)
    .where(inAccount(glyphLibraries, accountId, eq(glyphLibraries.profileId, profileId)))
    .orderBy(desc(glyphLibraries.version));
}
