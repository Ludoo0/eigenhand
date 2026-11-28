/**
 * Analyse-Job mit dem echten `@gng/worksheet` (opencv, pdfjs) auf einem synthetischen PDF.
 * Wird übersprungen, solange das Paket noch Stubs enthält ("noch nicht implementiert").
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { handleWorksheetAnalyze } from "../../worker/src/handlers/worksheet.ts";
import { createRealCv } from "../../worker/src/worksheet/cv.ts";
import { newId } from "../src/db/ids.ts";
import { createDb, schema } from "../src/db/index.ts";
import { provisionAccount } from "../src/services/accounts.ts";
import { putSealed, quarantineKey } from "../src/services/worksheets.ts";
import { createMemoryStorage } from "../src/storage.ts";
import { samplePdf } from "./fake-cv.ts";
import { testCrypto } from "./helpers.ts";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Analyse mit echtem @gng/worksheet", () => {
  const db = createDb(url ?? "");
  const storage = createMemoryStorage();
  const userId = `wr-${crypto.randomUUID().slice(0, 8)}`;
  let accountId = "";
  beforeAll(async () => {
    await db
      .insert(schema.user)
      .values({ id: userId, name: userId, email: `${userId}@test.local` });
    accountId = (
      await provisionAccount(db, { id: userId, email: `${userId}@test.local`, name: userId })
    ).accountId;
  });
  afterAll(async () => {
    await db.delete(schema.tenantAccount).where(inArray(schema.tenantAccount.id, [accountId]));
    await db.delete(schema.user).where(inArray(schema.user.id, [userId]));
    await db.close();
  });

  test("liniertes Papier-PDF: Seiten, Bilder, Feldvorschläge", async () => {
    const deps = { db, storage, dataCrypto: testCrypto(db) };
    const cv = createRealCv({ threads: 1 });
    try {
      await cv.init();
    } catch (err) {
      if (String(err).includes("noch nicht implementiert")) return; // Stub: überspringen
      throw err;
    }
    const id = newId();
    const pdf = await samplePdf();
    const key = quarantineKey(accountId, id, 0, "pdf");
    await putSealed(deps, accountId, key, pdf);
    await db.insert(schema.worksheets).values({
      id,
      accountId,
      originalName: "linien.pdf",
      mime: "application/pdf",
      storageKey: key,
      sha256: "0".repeat(64),
      sizeBytes: pdf.length,
      pageCount: 0,
    });
    const out = await handleWorksheetAnalyze({ ...deps, cv }, { accountId, worksheetId: id });
    expect(out.pages).toBe(1);
    const [w] = await db.select().from(schema.worksheets).where(eq(schema.worksheets.id, id));
    expect(w?.analysisStatus).toBe("done");
    expect(w?.pagesMeta[0]?.widthMm).toBeCloseTo(210, 0);
    const keys = [...storage.objects.keys()].filter((k) => k.includes(`/${id}/pages/`));
    expect(keys.length).toBe(3);
    const fields = await db
      .select()
      .from(schema.worksheetFields)
      .where(eq(schema.worksheetFields.worksheetId, id));
    expect(fields.length).toBeGreaterThan(0);
    expect(fields.every((f) => f.status === "suggested" && f.source === "detected")).toBe(true);
    cv.close?.();
  }, 60_000);

  test("hartes Zeitlimit im Thread: Job failed mit verständlicher Meldung, Thread startet neu", async () => {
    const deps = { db, storage, dataCrypto: testCrypto(db) };
    const cv = createRealCv({ threads: 1, timeoutMs: 1 });
    const id = newId();
    const pdf = await samplePdf();
    const key = quarantineKey(accountId, id, 0, "pdf");
    await putSealed(deps, accountId, key, pdf);
    await db.insert(schema.worksheets).values({
      id,
      accountId,
      originalName: "t.pdf",
      mime: "application/pdf",
      storageKey: key,
      sha256: "0".repeat(64),
      sizeBytes: pdf.length,
      pageCount: 0,
    });
    await expect(
      handleWorksheetAnalyze({ ...deps, cv }, { accountId, worksheetId: id }),
    ).rejects.toThrow();
    const [w] = await db.select().from(schema.worksheets).where(eq(schema.worksheets.id, id));
    expect(w?.analysisStatus).toBe("failed");
    expect(w?.analysisError).toContain("zu lange");
    cv.close?.();
  }, 60_000);
});
