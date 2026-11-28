import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import {
  aad,
  createDataCrypto,
  DecryptError,
  isSealed,
  KeyUnavailableError,
  openObject,
  openWithKey,
  parseMasterKey,
  readStrokes,
  sealObject,
  sealStrokes,
  sealWithKey,
} from "../src/crypto/index.ts";
import { createDb, schema } from "../src/db/index.ts";
import { purgeAccount } from "../src/services/account-purge.ts";
import { provisionAccount } from "../src/services/accounts.ts";
import { cleanupExpiredTokens } from "../src/services/retention.ts";
import { createMemoryStorage } from "../src/storage.ts";
import { TEST_KEY_B64, TEST_MASTER_KEY, testCrypto } from "./helpers.ts";

const enc = new TextEncoder();
const strokes = [
  {
    points: [
      { x: 1, y: 2, t: 0 },
      { x: 2, y: 3, t: 5 },
    ],
  },
];

describe("Krypto-Primitive", () => {
  const key = new Uint8Array(32).fill(3);

  test("Roundtrip, Format 0x01 ‖ IV12 ‖ CT ‖ Tag16", () => {
    const sealed = sealWithKey(key, "sample_cells:1", enc.encode("hallo"));
    expect(sealed[0]).toBe(1);
    expect(sealed.length).toBe(1 + 12 + 5 + 16);
    expect(isSealed(sealed)).toBe(true);
    expect(new TextDecoder().decode(openWithKey(key, "sample_cells:1", sealed))).toBe("hallo");
  });

  test("zufälliger IV: gleicher Klartext, anderes Chiffrat", () => {
    const a = sealWithKey(key, "x", enc.encode("a"));
    const b = sealWithKey(key, "x", enc.encode("a"));
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });

  test("falsche AAD, Manipulation und falscher Schlüssel schlagen fehl", () => {
    const sealed = sealWithKey(key, "sample_cells:1", enc.encode("geheim"));
    expect(() => openWithKey(key, "sample_cells:2", sealed)).toThrow(DecryptError);
    const bad = sealed.slice();
    bad[14] = (bad[14] ?? 0) ^ 1;
    expect(() => openWithKey(key, "sample_cells:1", bad)).toThrow(DecryptError);
    const tag = sealed.slice();
    tag[tag.length - 1] = (tag[tag.length - 1] ?? 0) ^ 1;
    expect(() => openWithKey(key, "sample_cells:1", tag)).toThrow(DecryptError);
    expect(() => openWithKey(new Uint8Array(32).fill(4), "sample_cells:1", sealed)).toThrow(
      DecryptError,
    );
  });

  test("Master-Key wird validiert", () => {
    expect(parseMasterKey(TEST_KEY_B64).length).toBe(32);
    expect(() => parseMasterKey("")).toThrow();
    expect(() => parseMasterKey("abc")).toThrow();
    expect(() => parseMasterKey(Buffer.alloc(16).toString("base64"))).toThrow();
    expect(() => parseMasterKey(Buffer.alloc(33).toString("base64"))).toThrow();
  });

  test("PDF und ZIP gelten nicht als Chiffrat", () => {
    expect(isSealed(enc.encode("%PDF-1.7 und noch mehr Text hier drin"))).toBe(false);
    expect(isSealed(new Uint8Array([0x50, 0x4b, 3, 4, ...new Array(40).fill(0)]))).toBe(false);
  });
});

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Krypto mit Postgres (DEK, Shredding, Fallback, Aufräumen)", () => {
  const db = createDb(url ?? "");
  const tag = crypto.randomUUID().slice(0, 8);
  const userIds = [`cr-a-${tag}`, `cr-b-${tag}`];
  const accounts: string[] = [];

  beforeAll(async () => {
    for (const u of userIds) {
      await db.insert(schema.user).values({ id: u, name: u, email: `${u}@test.local` });
      accounts.push(
        (await provisionAccount(db, { id: u, email: `${u}@test.local`, name: u })).accountId,
      );
    }
  });

  afterAll(async () => {
    await db.delete(schema.tenantAccount).where(inArray(schema.tenantAccount.id, accounts));
    await db
      .delete(schema.shreddedAccounts)
      .where(inArray(schema.shreddedAccounts.accountId, accounts));
    await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    await db.close();
  });

  test("DEK wird lazy und race-sicher angelegt (eine Zeile, alle lesen denselben Schlüssel)", async () => {
    const a = accounts[0] as string;
    const instances = [1, 2, 3, 4, 5].map(() => createDataCrypto(db, TEST_MASTER_KEY));
    const sealed = await Promise.all(
      instances.map((c) => c.seal(a, "obj:x", enc.encode("parallel"))),
    );
    const rows = await db
      .select()
      .from(schema.accountKeys)
      .where(eq(schema.accountKeys.accountId, a));
    expect(rows.length).toBe(1);
    expect(rows[0]?.kekId).toBe("k1");
    // Jede Instanz kann jedes Chiffrat lesen -> alle nutzen denselben DEK
    const reader = createDataCrypto(db, TEST_MASTER_KEY);
    for (const s of sealed)
      expect(new TextDecoder().decode(await reader.open(a, "obj:x", s))).toBe("parallel");
  });

  test("Konten haben getrennte Schlüssel: fremder DEK entschlüsselt nicht", async () => {
    const [a, b] = accounts as [string, string];
    const c = testCrypto(db);
    const sealed = await c.seal(a, "obj:y", enc.encode("nur A"));
    await c.ensureKey(b);
    await expect(c.open(b, "obj:y", sealed)).rejects.toThrow(DecryptError);
  });

  test("Striche: Roundtrip, Fallback auf Klartext, falsche Zeilen-ID fällt auf", async () => {
    const a = accounts[0] as string;
    const c = testCrypto(db);
    const encd = await sealStrokes(c, a, aad.sampleCell("id-1"), strokes);
    expect(
      await readStrokes(c, a, aad.sampleCell("id-1"), { strokes: null, strokesEnc: encd }),
    ).toEqual(strokes);
    // Klartext-Altbestand
    expect(await readStrokes(c, a, aad.sampleCell("id-2"), { strokes, strokesEnc: null })).toEqual(
      strokes,
    );
    expect(
      await readStrokes(c, a, aad.sampleCell("id-2"), { strokes: null, strokesEnc: null }),
    ).toEqual([]);
    // Chiffrat in andere Zeile kopiert
    await expect(
      readStrokes(c, a, aad.sampleCell("id-2"), { strokes: null, strokesEnc: encd }),
    ).rejects.toThrow(DecryptError);
  });

  test("Objekte: verschlüsselt mit AAD obj:<key>, Altobjekte im Klartext bleiben lesbar", async () => {
    const a = accounts[0] as string;
    const c = testCrypto(db);
    const pdf = enc.encode("%PDF-1.7 Beispielinhalt Beispielinhalt");
    const sealed = await sealObject(c, a, "exports/a/1/x.pdf", pdf);
    expect(isSealed(sealed)).toBe(true);
    expect(await openObject(c, a, "exports/a/1/x.pdf", sealed)).toEqual(pdf);
    await expect(openObject(c, a, "exports/a/2/x.pdf", sealed)).rejects.toThrow(DecryptError);
    expect(await openObject(c, a, "exports/a/1/x.pdf", pdf)).toEqual(pdf);
  });

  test("Shredding: nach purgeAccount ist nichts mehr lesbar, neues Versiegeln ist verboten", async () => {
    const tag2 = crypto.randomUUID().slice(0, 8);
    const uid = `cr-s-${tag2}`;
    await db.insert(schema.user).values({ id: uid, name: uid, email: `${uid}@test.local` });
    const { accountId } = await provisionAccount(db, {
      id: uid,
      email: `${uid}@test.local`,
      name: uid,
    });
    const storage = createMemoryStorage();
    const c = testCrypto(db);
    const sealed = await sealStrokes(c, accountId, aad.glyphVariant("v1"), strokes);
    expect(
      (
        await db
          .select()
          .from(schema.accountKeys)
          .where(eq(schema.accountKeys.accountId, accountId))
      ).length,
    ).toBe(1);

    await purgeAccount({ db, storage }, accountId);

    expect(
      (
        await db
          .select()
          .from(schema.accountKeys)
          .where(eq(schema.accountKeys.accountId, accountId))
      ).length,
    ).toBe(0);
    const [gone] = await db
      .select()
      .from(schema.shreddedAccounts)
      .where(eq(schema.shreddedAccounts.accountId, accountId));
    expect(gone?.shreddedAt).toBeInstanceOf(Date);
    // Frische Instanz (kein Cache), z. B. nach Restore eines Dumps ohne Schlüsselbund
    const fresh = testCrypto(db);
    await expect(fresh.open(accountId, aad.glyphVariant("v1"), sealed)).rejects.toThrow(
      KeyUnavailableError,
    );
    await expect(fresh.seal(accountId, "obj:z", enc.encode("x"))).rejects.toThrow(
      KeyUnavailableError,
    );
    await db
      .delete(schema.shreddedAccounts)
      .where(eq(schema.shreddedAccounts.accountId, accountId));
  });

  test("Aufräumen: abgelaufene Tokens, Sessions, Codes und alte Einladungen, Zähler je Kategorie", async () => {
    const [a] = accounts as [string];
    const now = new Date();
    const past = (days: number) => new Date(now.getTime() - days * 86_400_000);
    const future = (days: number) => new Date(now.getTime() + days * 86_400_000);
    const uid = userIds[0] as string;
    const t = crypto.randomUUID().slice(0, 8);
    await cleanupExpiredTokens(db, now); // Altlasten anderer Tests vorab entfernen

    await db.insert(schema.verification).values([
      { id: `v-old-${t}`, identifier: "i", value: "v", expiresAt: past(1) },
      { id: `v-new-${t}`, identifier: "i", value: "v", expiresAt: future(1) },
    ]);
    await db.insert(schema.session).values([
      { id: `s-old-${t}`, token: `tok-old-${t}`, userId: uid, expiresAt: past(1) },
      { id: `s-new-${t}`, token: `tok-new-${t}`, userId: uid, expiresAt: future(1) },
    ]);
    const id = () => crypto.randomUUID();
    await db.insert(schema.loginCodes).values([
      { id: id(), userId: uid, codeHash: `h1-${t}`, expiresAt: past(1) },
      { id: id(), userId: uid, codeHash: `h2-${t}`, expiresAt: future(1), usedAt: past(0) },
      { id: id(), userId: uid, codeHash: `h3-${t}`, expiresAt: future(1) },
    ]);
    const inv = (email: string, over: Partial<typeof schema.invitations.$inferInsert>) => ({
      id: id(),
      accountId: a,
      email: `${email}-${t}@x.local`,
      tokenHash: `th-${email}-${t}`,
      expiresAt: future(5),
      ...over,
    });
    await db.insert(schema.invitations).values([
      inv("exp-old", { expiresAt: past(40) }), // abgelaufen seit 40 Tagen -> weg
      inv("exp-new", { expiresAt: past(5) }), // erst 5 Tage abgelaufen -> bleibt
      inv("acc-old", { expiresAt: future(5), acceptedAt: past(31) }), // angenommen vor 31 Tagen -> weg
      inv("acc-new", { acceptedAt: past(2) }), // bleibt
      inv("open", {}), // offen -> bleibt
    ]);

    const n = await cleanupExpiredTokens(db, now);
    expect(n.verifications).toBe(1);
    expect(n.sessions).toBe(1);
    expect(n.loginCodes).toBe(2);
    expect(n.invitations).toBe(2);
    // Die frischen Zeilen sind noch da
    const left = await db
      .select()
      .from(schema.invitations)
      .where(eq(schema.invitations.accountId, a));
    expect(left.map((x) => x.tokenHash).sort()).toEqual(
      [`th-exp-new-${t}`, `th-acc-new-${t}`, `th-open-${t}`].sort(),
    );
    await db.delete(schema.verification).where(eq(schema.verification.id, `v-new-${t}`));
    await db.delete(schema.loginCodes).where(eq(schema.loginCodes.codeHash, `h3-${t}`));
  });
});
