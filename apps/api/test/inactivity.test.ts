import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { migrate } from "../scripts/crypto-migrate.ts";
import { aad, sealStrokes } from "../src/crypto/index.ts";
import { createDb, schema } from "../src/db/index.ts";
import { provisionAccount } from "../src/services/accounts.ts";
import {
  markActive,
  resetActivityThrottle,
  runInactivityJob,
  touchActivity,
} from "../src/services/inactivity.ts";
import { createMemoryStorage } from "../src/storage.ts";
import { testCrypto } from "./helpers.ts";

const url = process.env.DATABASE_URL;
const DAY = 86_400_000;

describe.skipIf(!url)("Inaktive Konten (Postgres)", () => {
  const db = createDb(url ?? "");
  const storage = createMemoryStorage();
  const tag = crypto.randomUUID().slice(0, 8);
  const mails: { to: string; subject: string; text: string }[] = [];
  const sendMail = async (to: string, subject: string, text: string) => {
    mails.push({ to, subject, text });
  };
  const now = new Date();
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  const email = (u: string) => `${u}@test.local`;
  const created: { users: string[]; accounts: string[] } = { users: [], accounts: [] };

  async function mkUser(name: string, lastActiveDaysAgo: number, noticeDaysAgo?: number) {
    const id = `ia-${name}-${tag}`;
    await db.insert(schema.user).values({
      id,
      name: id,
      email: email(id),
      lastActiveAt: ago(lastActiveDaysAgo),
      inactivityNoticeAt: noticeDaysAgo === undefined ? null : ago(noticeDaysAgo),
    });
    created.users.push(id);
    return id;
  }
  async function mkAccount(owner: string, members: string[] = []) {
    const { accountId } = await provisionAccount(db, {
      id: owner,
      email: email(owner),
      name: owner,
    });
    created.accounts.push(accountId);
    for (const m of members)
      await db.insert(schema.accountMembers).values({ accountId, userId: m, role: "member" });
    return accountId;
  }
  const userRow = async (id: string) =>
    (await db.select().from(schema.user).where(eq(schema.user.id, id)))[0];
  const accountExists = async (id: string) =>
    (await db.select().from(schema.tenantAccount).where(eq(schema.tenantAccount.id, id))).length >
    0;
  const run = (adminEmails: string[] = []) =>
    runInactivityJob(
      { db, storage, sendMail, adminEmails, appOrigin: "https://app.test" },
      { now },
    );

  afterAll(async () => {
    await db.delete(schema.tenantAccount).where(inArray(schema.tenantAccount.id, created.accounts));
    await db.delete(schema.user).where(inArray(schema.user.id, created.users));
    await db
      .delete(schema.shreddedAccounts)
      .where(inArray(schema.shreddedAccounts.accountId, created.accounts));
    await db.close();
  });

  beforeAll(() => {
    resetActivityThrottle();
  });

  test("nach 12 Monaten kommt genau eine Erinnerung, aktive Personen nicht", async () => {
    mails.length = 0;
    const stale = await mkUser("stale", 400);
    const fresh = await mkUser("fresh", 10);
    await mkAccount(stale);
    await mkAccount(fresh);
    const r1 = await run();
    expect(r1.notices).toBe(1);
    expect(mails.map((m) => m.to)).toEqual([email(stale)]);
    expect(mails[0]?.text).toContain("https://app.test");
    expect(mails[0]?.text).toMatch(/\d{2}\.\d{2}\.\d{4}/);
    expect((await userRow(stale))?.inactivityNoticeAt).toBeInstanceOf(Date);
    expect((await userRow(fresh))?.inactivityNoticeAt).toBeNull();
    // zweiter Lauf: keine zweite Mail
    const r2 = await run();
    expect(r2.notices).toBe(0);
    expect(mails.length).toBe(1);
    // Audit ohne Inhalte
    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "inactivity.notice_sent"));
    expect(audits.some((a) => JSON.stringify(a.meta).includes(stale))).toBe(true);
    expect(JSON.stringify(audits.map((a) => a.meta))).not.toContain("@");
  });

  test("Anmeldung setzt die Erinnerung zurück, die Person wird nicht gelöscht", async () => {
    const u = await mkUser("back", 400, 40);
    await mkAccount(u);
    await markActive(db, u, now);
    expect((await userRow(u))?.inactivityNoticeAt).toBeNull();
    await run();
    expect(await userRow(u)).toBeDefined();
    // auch ohne Hook: Job erkennt Aktivität nach der Erinnerung
    const v = await mkUser("back2", 5, 40);
    const acc = await mkAccount(v);
    const r = await run();
    expect(r.resets).toBeGreaterThanOrEqual(1);
    expect((await userRow(v))?.inactivityNoticeAt).toBeNull();
    expect(await accountExists(acc)).toBe(true);
  });

  test("Frist noch nicht abgelaufen: nichts wird gelöscht", async () => {
    const u = await mkUser("wait", 400, 29);
    const acc = await mkAccount(u);
    await run();
    expect(await accountExists(acc)).toBe(true);
    expect(await userRow(u)).toBeDefined();
  });

  test("fälliges Mitglied wird entfernt, Konto und aktiver Owner bleiben", async () => {
    const owner = await mkUser("own1", 3);
    const member = await mkUser("mem1", 400, 31);
    const acc = await mkAccount(owner, [member]);
    const r = await run();
    expect(r.membersRemoved).toBeGreaterThanOrEqual(1);
    expect(await userRow(member)).toBeUndefined();
    expect(await userRow(owner)).toBeDefined();
    expect(await accountExists(acc)).toBe(true);
    const members = await db
      .select()
      .from(schema.accountMembers)
      .where(eq(schema.accountMembers.accountId, acc));
    expect(members.map((m) => m.userId)).toEqual([owner]);
  });

  test("fälliger Owner bleibt, solange ein Mitglied aktiv ist (Konto nie ohne Owner)", async () => {
    const owner = await mkUser("own2", 400, 31);
    const member = await mkUser("mem2", 3);
    const acc = await mkAccount(owner, [member]);
    const r = await run();
    expect(r.ownersKept).toBeGreaterThanOrEqual(1);
    expect(await userRow(owner)).toBeDefined();
    expect(await userRow(member)).toBeDefined();
    expect(await accountExists(acc)).toBe(true);
  });

  test("sind alle fällig, wird das ganze Konto geshreddert und gelöscht", async () => {
    const owner = await mkUser("own3", 400, 31);
    const member = await mkUser("mem3", 500, 60);
    const acc = await mkAccount(owner, [member]);
    // verschlüsselte Handschrift im Konto
    const c = testCrypto(db);
    const profile = crypto.randomUUID();
    await db.insert(schema.profiles).values({
      id: profile,
      accountId: acc,
      displayName: "p",
      defaultPaper: { kind: "blank" },
      renderParams: { neatness: 0.5, sizeScale: 1, slantDeg: 0, spacingScale: 1, fatigue: 0 },
    });
    const session = crypto.randomUUID();
    await db.insert(schema.sampleSessions).values({
      id: session,
      accountId: acc,
      profileId: profile,
      templateKey: "t",
      templateVersion: 1,
    });
    const cell = crypto.randomUUID();
    const sealed = await sealStrokes(c, acc, aad.sampleCell(cell), [
      { points: [{ x: 1, y: 1, t: 0 }] },
    ]);
    await db.insert(schema.sampleCells).values({
      id: cell,
      sessionId: session,
      accountId: acc,
      cellKey: "a:0",
      label: "a",
      guide: {},
      strokes: null,
      strokesEnc: sealed,
    });

    const r = await run();
    expect(r.accountsDeleted).toBeGreaterThanOrEqual(1);
    expect(await accountExists(acc)).toBe(false);
    expect(await userRow(owner)).toBeUndefined();
    expect(await userRow(member)).toBeUndefined();
    const [s] = await db
      .select()
      .from(schema.shreddedAccounts)
      .where(eq(schema.shreddedAccounts.accountId, acc));
    expect(s).toBeDefined();
    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.accountId, acc));
    expect(audits.map((a) => a.action)).toContain("inactivity.account_deleted");
    expect(audits.map((a) => a.action)).toContain("account.purged");
  });

  test("Admins aus ADMIN_EMAILS sind ausgenommen (keine Mail, keine Löschung)", async () => {
    mails.length = 0;
    const admin = await mkUser("adm", 900, 400);
    const acc = await mkAccount(admin);
    const r = await run([email(admin).toUpperCase()]);
    expect(mails.find((m) => m.to === email(admin))).toBeUndefined();
    expect(await accountExists(acc)).toBe(true);
    expect(await userRow(admin)).toBeDefined();
    expect(r.notices).toBe(0);
  });

  test("ist ein Admin im Konto, wird das Konto nicht gelöscht, das fällige Mitglied schon entfernt", async () => {
    const admin = await mkUser("adm2", 900, 400);
    const member = await mkUser("mem4", 900, 400);
    const acc = await mkAccount(admin, [member]);
    await run([email(admin)]);
    expect(await accountExists(acc)).toBe(true);
    expect(await userRow(member)).toBeUndefined();
  });

  test("Mailfehler: keine Erinnerung vermerkt, nächster Lauf versucht es erneut", async () => {
    const u = await mkUser("mailfail", 400);
    await mkAccount(u);
    const failing = await runInactivityJob(
      {
        db,
        storage,
        sendMail: async () => {
          throw new Error("smtp down");
        },
        adminEmails: [],
        appOrigin: "https://app.test",
      },
      { now },
    );
    expect(failing.mailErrors).toBeGreaterThanOrEqual(1);
    expect((await userRow(u))?.inactivityNoticeAt).toBeNull();
    mails.length = 0;
    await run();
    expect(mails.map((m) => m.to)).toContain(email(u));
  });

  test("Fristen sind überschreibbar", async () => {
    const u = await mkUser("short", 3);
    await mkAccount(u);
    mails.length = 0;
    const r = await runInactivityJob(
      { db, storage, sendMail, adminEmails: [], appOrigin: "https://app.test" },
      { now, noticeDays: 2, graceDays: 1 },
    );
    expect(r.notices).toBeGreaterThanOrEqual(1);
    expect(mails.map((m) => m.to)).toContain(email(u));
  });

  test("touchActivity: höchstens 1×/Tag, setzt Erinnerung zurück", async () => {
    resetActivityThrottle();
    const u = await mkUser("touch", 0.5);
    const before = (await userRow(u))?.lastActiveAt as Date;
    await touchActivity(db, u, now); // < 1 Tag her: keine Änderung
    expect((await userRow(u))?.lastActiveAt.getTime()).toBe(before.getTime());
    const old = await mkUser("touch2", 20, 5);
    resetActivityThrottle();
    await touchActivity(db, old, now);
    const row = await userRow(old);
    expect(row?.lastActiveAt.getTime()).toBe(now.getTime());
    expect(row?.inactivityNoticeAt).toBeNull();
  });

  test("crypto:migrate: verschlüsselt Klartext und Objekte, ist idempotent", async () => {
    const owner = await mkUser("mig", 1);
    const acc = await mkAccount(owner);
    const c = testCrypto(db);
    const profile = crypto.randomUUID();
    await db.insert(schema.profiles).values({
      id: profile,
      accountId: acc,
      displayName: "p",
      defaultPaper: { kind: "blank" },
      renderParams: { neatness: 0.5, sizeScale: 1, slantDeg: 0, spacingScale: 1, fatigue: 0 },
    });
    const session = crypto.randomUUID();
    await db.insert(schema.sampleSessions).values({
      id: session,
      accountId: acc,
      profileId: profile,
      templateKey: "t",
      templateVersion: 1,
    });
    const cell = crypto.randomUUID();
    const strokes = [{ points: [{ x: 1, y: 1, t: 0 }] }];
    await db.insert(schema.sampleCells).values({
      id: cell,
      sessionId: session,
      accountId: acc,
      cellKey: "a:0",
      label: "a",
      guide: {},
      strokes,
    });
    const key = `exports/${acc}/${crypto.randomUUID()}/x.pdf`;
    await storage.put(
      key,
      new TextEncoder().encode("%PDF-1.7 klartext klartext"),
      "application/pdf",
    );

    const r1 = await migrate(db, storage, c);
    expect(r1.errors).toEqual([]);
    expect(r1.sampleCells).toBeGreaterThanOrEqual(1);
    expect(r1.objects).toBeGreaterThanOrEqual(1);
    const [row] = await db.select().from(schema.sampleCells).where(eq(schema.sampleCells.id, cell));
    expect(row?.strokes).toBeNull();
    expect(row?.strokesEnc).toBeInstanceOf(Uint8Array);
    expect(await c.openJson(acc, aad.sampleCell(cell), row?.strokesEnc as Uint8Array)).toEqual(
      strokes,
    );
    const stored = (await storage.get(key)) as Uint8Array;
    expect(stored[0]).toBe(1);
    expect(new TextDecoder().decode(stored)).not.toContain("klartext");

    const r2 = await migrate(db, storage, c);
    expect(r2.sampleCells).toBe(0);
    expect(r2.objects).toBe(0);
    expect(r2.errors).toEqual([]);
  });
});
