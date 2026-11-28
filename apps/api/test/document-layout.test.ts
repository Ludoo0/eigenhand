import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createDemoLibrary, layout, loadMathSupport } from "@gng/handwriting-engine";
import { parse } from "@gng/markup";
import { eq, inArray, sql } from "drizzle-orm";
import { handleExport } from "../../worker/src/handlers/export.ts";
import { createApp } from "../src/app.ts";
import { newId } from "../src/db/ids.ts";
import { createDb, schema } from "../src/db/index.ts";
import { createMemoryQueue } from "../src/queue.ts";
import { provisionAccount } from "../src/services/accounts.ts";
import { buildEngineParams, renderInk } from "../src/services/export-pipeline.ts";
import { loadLibrary, storeLibrary } from "../src/services/library.ts";
import { createMemoryStorage } from "../src/storage.ts";
import { grantLegal, testCrypto } from "./helpers.ts";

const url = process.env.DATABASE_URL;
const EMPTY = { text: {}, spacing: {}, margins: {}, style: {} };
const SOURCE = "Hallo Welt, das ist ein Test.";

describe.skipIf(!url)("Schrift & Layout pro Dokument", () => {
  const db = createDb(url ?? "");
  const queue = createMemoryQueue();
  const storage = createMemoryStorage();
  const userId = `l-${crypto.randomUUID().slice(0, 8)}`;
  let accountId = "";
  let profileId = "";
  let libraryId = "";
  const app = createApp({
    db,
    dataCrypto: testCrypto(db),
    queue,
    storage,
    sendMail: async () => {},
    getSession: async (h) =>
      h.get("x-test-user") ? { userId, email: `${userId}@test.local`, name: userId } : null,
  });
  const call = (method: string, path: string, body?: unknown) =>
    app.request(`/api/v1${path}`, {
      method,
      headers: { "x-test-user": "1", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  type Doc = { id: string; revision: number; layout: unknown };
  const newDoc = async (extra: object = {}) =>
    (await (
      await call("POST", "/documents", {
        profileId,
        title: "L",
        background: { kind: "paper", paper: { kind: "blank" } },
        ...extra,
      })
    ).json()) as Doc;
  const patch = (d: Doc, body: object) =>
    call("PATCH", `/documents/${d.id}`, { revision: d.revision, ...body });
  const rowOf = async (id: string) =>
    (await db.select().from(schema.documents).where(eq(schema.documents.id, id)))[0];

  beforeAll(async () => {
    await db
      .insert(schema.user)
      .values({ id: userId, name: userId, email: `${userId}@test.local` });
    accountId = (
      await provisionAccount(db, { id: userId, email: `${userId}@test.local`, name: userId })
    ).accountId;
    await grantLegal(db, accountId, userId);
    profileId = (
      (await (await call("POST", "/profiles", { displayName: "Demo" })).json()) as { id: string }
    ).id;
    libraryId = newId();
    await storeLibrary(
      { db, dataCrypto: testCrypto(db) },
      {
        accountId,
        library: { ...createDemoLibrary(7), id: libraryId, profileId, version: 1 },
      },
    );
  });
  afterAll(async () => {
    await db.delete(schema.tenantAccount).where(inArray(schema.tenantAccount.id, [accountId]));
    await db.delete(schema.user).where(inArray(schema.user.id, [userId]));
    await db.close();
  });

  test("Altdokument ({} in der DB) liefert leeres Layout", async () => {
    const d = await newDoc();
    expect(d.layout).toEqual(EMPTY);
    await db
      .update(schema.documents)
      .set({ layout: sql`'{}'::jsonb` })
      .where(eq(schema.documents.id, d.id));
    const g = (await (await call("GET", `/documents/${d.id}`)).json()) as Doc;
    expect(g.layout).toEqual(EMPTY);
  });

  test("Create übernimmt Layout, leeres Layout wird als {} gespeichert", async () => {
    const d = await newDoc({ layout: { margins: { leftMm: 30 } } });
    expect(d.layout).toEqual({ ...EMPTY, margins: { leftMm: 30 } });
    const e = await newDoc({ layout: { text: {} } });
    expect((await rowOf(e.id))?.layout as unknown).toEqual({});
  });

  test("Patch: setzen, ersetzen (kein Merge), weglassen, null, {}", async () => {
    let d = await newDoc();
    const set = await patch(d, {
      layout: { margins: { leftMm: 30, topMm: 20 }, style: { slantDeg: 5 } },
    });
    expect(set.status).toBe(200);
    d = (await set.json()) as Doc;
    expect(d.revision).toBe(2);
    expect(d.layout).toEqual({
      ...EMPTY,
      margins: { leftMm: 30, topMm: 20 },
      style: { slantDeg: 5 },
    });

    d = (await (await patch(d, { layout: { spacing: { wordScale: 1.5 } } })).json()) as Doc;
    expect(d.layout).toEqual({ ...EMPTY, spacing: { wordScale: 1.5 } });

    d = (await (await patch(d, { title: "neu" })).json()) as Doc;
    expect(d.layout).toEqual({ ...EMPTY, spacing: { wordScale: 1.5 } });

    d = (await (await patch(d, { layout: null })).json()) as Doc;
    expect(d.layout).toEqual(EMPTY);
    expect((await rowOf(d.id))?.layout as unknown).toEqual({});

    d = (await (await patch(d, { layout: { text: { lineStep: 2 } } })).json()) as Doc;
    expect((await rowOf(d.id))?.layout).toEqual({ ...EMPTY, text: { lineStep: 2 } });
    d = (await (await patch(d, { layout: {} })).json()) as Doc;
    expect(d.layout).toEqual(EMPTY);
    expect((await rowOf(d.id))?.layout as unknown).toEqual({});
  });

  test("Validierung: ungültige Werte werden abgelehnt, Dokument bleibt unverändert", async () => {
    const d = await newDoc();
    expect([400, 422]).toContain((await patch(d, { layout: { margins: { leftMm: 999 } } })).status);
    expect([400, 422]).toContain((await patch(d, { layout: { text: { karoCells: 3 } } })).status);
    const g = (await (await call("GET", `/documents/${d.id}`)).json()) as Doc;
    expect(g.revision).toBe(d.revision);
    expect(g.layout).toEqual(EMPTY);
    const bad = await call("POST", "/documents", {
      profileId,
      title: "x",
      background: { kind: "paper", paper: { kind: "blank" } },
      layout: { style: { neatness: 2 } },
    });
    expect([400, 422]).toContain(bad.status);
  });

  test("Revisionskonflikt wie bei source (409)", async () => {
    const d = await newDoc();
    expect((await patch(d, { layout: { style: { slantDeg: 3 } } })).status).toBe(200);
    expect((await patch(d, { layout: { style: { slantDeg: 4 } } })).status).toBe(409);
  });

  test("Duplizieren übernimmt das Layout", async () => {
    const d = await newDoc({ layout: { spacing: { letterMm: 0.5 } } });
    const dup = (await (await call("POST", `/documents/${d.id}/duplicate`)).json()) as Doc;
    expect(dup.layout).toEqual({ ...EMPTY, spacing: { letterMm: 0.5 } });
  });

  test("Export: Snapshot enthält das Layout und gilt trotz späterer Änderung", async () => {
    let d = await newDoc();
    d = (await (
      await patch(d, { source: SOURCE, layout: { margins: { leftMm: 40 } } })
    ).json()) as Doc;
    const res = await call("POST", `/documents/${d.id}/exports`, { format: "pdf" });
    expect(res.status).toBe(202);
    const exp = (await res.json()) as { export: { id: string }; job: { id: string } };
    expect((await patch(d, { layout: null })).status).toBe(200);
    const [row] = await db
      .select()
      .from(schema.exports)
      .where(eq(schema.exports.id, exp.export.id));
    expect(row?.snapshot?.layout?.margins).toEqual({ leftMm: 40 });
    const job = queue.jobs.find((j) => j.id === exp.job.id);
    await handleExport(
      { db, storage, dataCrypto: testCrypto(db), goodnotesEnabled: false },
      job?.data as { exportId: string; accountId: string },
    );
    const [done] = await db
      .select()
      .from(schema.exports)
      .where(eq(schema.exports.id, exp.export.id));
    expect(done?.status).toBe("ready");
  });

  test("Export-Pipeline: anderer linker Rand verschiebt die Striche", async () => {
    const library = await loadLibrary({ db, dataCrypto: testCrypto(db) }, accountId, libraryId);
    const base = {
      title: "t",
      source: SOURCE,
      seed: 1,
      pen: { color: "#000000", width: "medium" as const },
      renderParams: { neatness: 0.7, sizeScale: 1, slantDeg: 0, spacingScale: 1, fatigue: 0 },
      pages: [
        {
          format: {
            size: "A4" as const,
            orientation: "portrait" as const,
            widthMm: 210,
            heightMm: 297,
          },
          background: { kind: "paper" as const, paper: { kind: "blank" as const } },
        },
      ],
      library,
      requestedFormat: "pdf" as const,
      goodnotesEnabled: false,
    };
    const minX = async (leftMm: number) => {
      const { ink } = await renderInk({
        ...base,
        layout: { ...EMPTY, margins: { leftMm } },
      });
      let m = Number.POSITIVE_INFINITY;
      for (const s of ink.pages[0]?.strokes ?? []) for (const p of s.points) m = Math.min(m, p.x);
      return m;
    };
    const [a, b] = [await minX(10), await minX(40)];
    expect(b - a).toBeGreaterThan(20);

    // Ohne Layout bitgleich zur bisherigen Abbildung (buildEngineParams)
    const { ink } = await renderInk(base);
    await loadMathSupport();
    const old = layout(
      parse(SOURCE),
      { kind: "paper", paper: { kind: "blank" }, size: base.pages[0]!.format },
      library,
      buildEngineParams(base),
      1,
    );
    expect(JSON.stringify(ink.pages[0]?.strokes)).toBe(JSON.stringify(old.doc.pages[0]?.strokes));
  });
});
