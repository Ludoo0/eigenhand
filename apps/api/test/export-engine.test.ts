import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readGoodnotes, validateGoodnotes } from "@gng/goodnotes";
import { createDemoLibrary } from "@gng/handwriting-engine";
import { inArray } from "drizzle-orm";
import { handleExport } from "../../worker/src/handlers/export.ts";
import { createApp } from "../src/app.ts";
import { newId } from "../src/db/ids.ts";
import { createDb, schema } from "../src/db/index.ts";
import { createMemoryQueue } from "../src/queue.ts";
import { provisionAccount } from "../src/services/accounts.ts";
import { storeLibrary } from "../src/services/library.ts";
import { createMemoryStorage } from "../src/storage.ts";
import { grantLegal, testCrypto } from "./helpers.ts";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Export mit echter Engine und Demo-Bibliothek", () => {
  const db = createDb(url ?? "");
  const queue = createMemoryQueue();
  const storage = createMemoryStorage();
  const userId = `e-${crypto.randomUUID().slice(0, 8)}`;
  let accountId = "";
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

  beforeAll(async () => {
    await db
      .insert(schema.user)
      .values({ id: userId, name: userId, email: `${userId}@test.local` });
    accountId = (
      await provisionAccount(db, { id: userId, email: `${userId}@test.local`, name: userId })
    ).accountId;
    await grantLegal(db, accountId, userId);
  });
  afterAll(async () => {
    await db.delete(schema.tenantAccount).where(inArray(schema.tenantAccount.id, [accountId]));
    await db.delete(schema.user).where(inArray(schema.user.id, [userId]));
    await db.close();
  });

  test("exportierte .goodnotes enthält Striche", async () => {
    const profile = (await (await call("POST", "/profiles", { displayName: "Demo" })).json()) as {
      id: string;
    };
    const lib = createDemoLibrary(7);
    await storeLibrary(
      { db, dataCrypto: testCrypto(db) },
      {
        accountId,
        library: { ...lib, id: newId(), profileId: profile.id, version: 1 },
      },
    );

    const doc = (await (
      await call("POST", "/documents", {
        profileId: profile.id,
        title: "Demo",
        background: { kind: "paper", paper: { kind: "ruled", lineatur: "adult", marginMm: 0 } },
      })
    ).json()) as { id: string; revision: number };
    const patched = await call("PATCH", `/documents/${doc.id}`, {
      revision: doc.revision,
      source: "Hallo Welt, das ist ein Test.",
    });
    expect(patched.status).toBe(200);

    const res = await call("POST", `/documents/${doc.id}/exports`, { format: "goodnotes" });
    expect(res.status).toBe(202);
    const exp = (await res.json()) as { export: { id: string }; job: { id: string } };
    const job = queue.jobs.find((j) => j.id === exp.job.id);
    const out = await handleExport(
      { db, storage, dataCrypto: testCrypto(db), goodnotesEnabled: true },
      job?.data as { exportId: string; accountId: string },
    );
    expect(out.exportId).toBe(exp.export.id);

    const meta = (await (await call("GET", `/exports/${exp.export.id}`)).json()) as {
      format: string;
      fallbackReason: string | null;
    };
    expect(meta.format, String(meta.fallbackReason)).toBe("goodnotes");
    expect(meta.fallbackReason).toBeNull();

    const file = new Uint8Array(
      await (await call("GET", `/exports/${exp.export.id}/file`)).arrayBuffer(),
    );
    const v = validateGoodnotes(file);
    expect(v.ok, v.issues.join("; ")).toBe(true);
    expect(v.strokes).toBeGreaterThan(0);
    expect(readGoodnotes(file).pages.length).toBeGreaterThan(0);
  });
});
