import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { inflateRawSync } from "node:zlib";
import { eq, inArray } from "drizzle-orm";
import { createDb, schema } from "../src/db/index.ts";
import { purgeAccount } from "../src/services/account-purge.ts";
import { provisionAccount } from "../src/services/accounts.ts";
import { buildDataExportZip } from "../src/services/data-export.ts";
import { purgeProfileSamples } from "../src/services/profile-purge.ts";
import { createMemoryStorage } from "../src/storage.ts";
import { testCrypto } from "./helpers.ts";

const url = process.env.DATABASE_URL;

function listZip(zip: Uint8Array): Map<string, string> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true);
    const elen = v.getUint16(p + 30, true);
    const clen = v.getUint16(p + 32, true);
    const lho = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nlen));
    const start = lho + 30 + v.getUint16(lho + 26, true) + v.getUint16(lho + 28, true);
    out.set(name, new TextDecoder().decode(inflateRawSync(zip.subarray(start, start + csize))));
    p += 46 + nlen + elen + clen;
  }
  return out;
}

describe.skipIf(!url)("Datenexport und Löschung (Postgres)", () => {
  const db = createDb(url ?? "");
  const storage = createMemoryStorage();
  const tag = crypto.randomUUID().slice(0, 8);
  const users = [`dx-a-${tag}`, `dx-b-${tag}`];
  const accounts: string[] = [];
  const ids: { profile: string; session: string; lib: string; doc: string; exp: string }[] = [];

  async function seed(accountId: string) {
    const id = () => crypto.randomUUID();
    const profile = id();
    const session = id();
    const lib = id();
    const doc = id();
    const exp = id();
    await db.insert(schema.profiles).values({
      id: profile,
      accountId,
      displayName: `Profil ${accountId.slice(0, 4)}`,
      defaultPaper: { kind: "blank" },
      renderParams: { neatness: 0.5, sizeScale: 1, slantDeg: 0, spacingScale: 1, fatigue: 0 },
    });
    await db.insert(schema.sampleSessions).values({
      id: session,
      accountId,
      profileId: profile,
      templateKey: "t",
      templateVersion: 1,
      status: "completed",
    });
    await db.insert(schema.sampleCells).values({
      id: id(),
      sessionId: session,
      accountId,
      cellKey: "a",
      label: "SECRET-" + accountId,
      guide: {},
      strokes: [
        {
          points: [
            { x: 1, y: 2, t: 0 },
            { x: 2, y: 3, t: 5 },
          ],
        },
      ],
    });
    await db.insert(schema.glyphLibraries).values({
      id: lib,
      accountId,
      profileId: profile,
      version: 1,
      engineVersion: "t",
      metrics: {
        xHeightMm: 3,
        ascenderRatio: 1,
        descenderRatio: 1,
        meanSlantDeg: 0,
        meanStrokeWidthMm: 0.5,
      },
      contentHash: "h",
    });
    await db
      .update(schema.profiles)
      .set({ activeLibraryId: lib })
      .where(eq(schema.profiles.id, profile));
    await db.insert(schema.documents).values({
      id: doc,
      accountId,
      profileId: profile,
      title: `Doc ${accountId}`,
      seed: 1,
      pen: { color: "#000000", width: "medium" },
      libraryId: lib,
    });
    const key = `exports/${accountId}/${exp}/out.pdf`;
    await storage.put(key, new Uint8Array([1, 2, 3]), "application/pdf");
    await db.insert(schema.exports).values({
      id: exp,
      accountId,
      documentId: doc,
      requestedFormat: "pdf",
      libraryId: lib,
      seed: 1,
      storageKey: key,
      status: "ready",
      expiresAt: new Date(Date.now() + 3600_000),
    });
    await storage.put(
      `worksheets/${accountId}/x/original.pdf`,
      new Uint8Array([9]),
      "application/pdf",
    );
    await db.insert(schema.auditLog).values({ accountId, action: "test.seed" });
    ids.push({ profile, session, lib, doc, exp });
  }

  beforeAll(async () => {
    for (const u of users)
      await db.insert(schema.user).values({ id: u, name: u, email: `${u}@test.local` });
    for (const u of users)
      accounts.push(
        (await provisionAccount(db, { id: u, email: `${u}@test.local`, name: u })).accountId,
      );
    for (const a of accounts) await seed(a);
  });

  afterAll(async () => {
    await db.delete(schema.auditLog).where(inArray(schema.auditLog.accountId, accounts));
    await db.delete(schema.tenantAccount).where(inArray(schema.tenantAccount.id, accounts));
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await db.close();
  });

  test("Datenexport-ZIP enthält nur Daten des eigenen Kontos", async () => {
    const [a, b] = accounts as [string, string];
    const zip = await buildDataExportZip({ db, storage, dataCrypto: testCrypto(db) }, a);
    const files = listZip(zip);
    const names = [...files.keys()];
    expect(names).toContain("account.json");
    expect(names).toContain("README.txt");
    expect(names).toContain("audit-log.json");
    expect(names.some((n) => /^profiles\/.+\/samples\/.+\.inkml$/.test(n))).toBe(true);
    expect(names.some((n) => /^documents\/.+\.json$/.test(n))).toBe(true);
    expect(names.some((n) => n.includes("/libraries/"))).toBe(true);
    const all = [...files.values()].join("\n");
    expect(all).toContain(`SECRET-${a}`);
    expect(all).not.toContain(b);
    expect(all).not.toContain("tokenHash");
    expect(files.get("account.json")).toContain(`${users[0]}@test.local`);
  });

  test("purgeProfileSamples löscht Proben, Bibliotheken und Exporte, Dokument bleibt", async () => {
    const a = accounts[0] as string;
    const i = ids[0];
    if (!i) throw new Error("seed");
    await purgeProfileSamples({ db, storage }, a, i.profile);
    expect(
      await db.select().from(schema.sampleCells).where(eq(schema.sampleCells.accountId, a)),
    ).toHaveLength(0);
    expect(
      await db.select().from(schema.sampleSessions).where(eq(schema.sampleSessions.accountId, a)),
    ).toHaveLength(0);
    expect(
      await db.select().from(schema.glyphLibraries).where(eq(schema.glyphLibraries.accountId, a)),
    ).toHaveLength(0);
    expect(
      await db.select().from(schema.exports).where(eq(schema.exports.accountId, a)),
    ).toHaveLength(0);
    expect(storage.objects.has(`exports/${a}/${i.exp}/out.pdf`)).toBe(false);
    const [doc] = await db.select().from(schema.documents).where(eq(schema.documents.id, i.doc));
    expect(doc?.libraryId).toBeNull();
    const [p] = await db.select().from(schema.profiles).where(eq(schema.profiles.id, i.profile));
    expect(p?.activeLibraryId).toBeNull();
    // anderes Konto unberührt
    const b = accounts[1] as string;
    expect(
      await db.select().from(schema.sampleCells).where(eq(schema.sampleCells.accountId, b)),
    ).toHaveLength(1);
  });

  test("purgeAccount entfernt alle Zeilen und Objekte, anderes Konto bleibt", async () => {
    const [a, b] = accounts as [string, string];
    await purgeAccount({ db, storage }, a);
    const tables = [
      schema.profiles,
      schema.sampleSessions,
      schema.sampleCells,
      schema.glyphLibraries,
      schema.documents,
      schema.exports,
      schema.accountMembers,
      schema.consents,
    ] as const;
    for (const t of tables) {
      const col = "accountId" in t ? t.accountId : undefined;
      if (col) expect(await db.select().from(t).where(eq(col, a))).toHaveLength(0);
    }
    expect(
      await db.select().from(schema.tenantAccount).where(eq(schema.tenantAccount.id, a)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(schema.user)
        .where(eq(schema.user.id, users[0] as string)),
    ).toHaveLength(0);
    expect([...storage.objects.keys()].filter((k) => k.includes(a))).toHaveLength(0);
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.accountId, a));
    expect(audit.some((r) => r.action === "account.purged")).toBe(true);
    // Konto B intakt
    expect(
      await db.select().from(schema.documents).where(eq(schema.documents.accountId, b)),
    ).toHaveLength(1);
    expect([...storage.objects.keys()].filter((k) => k.includes(b)).length).toBeGreaterThan(0);
  });
});
