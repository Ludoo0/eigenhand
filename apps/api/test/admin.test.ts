import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq, inArray } from "drizzle-orm";
import { createApp } from "../src/app.ts";
import { createAuth, sessionFromAuth } from "../src/auth.ts";
import { newId } from "../src/db/ids.ts";
import { createDb, schema } from "../src/db/index.ts";
import { env as appEnv, parseEnv } from "../src/env.ts";
import { freshUntil } from "../src/middleware/session.ts";
import { createMemoryQueue } from "../src/queue.ts";
import {
  mayReceiveMagicLink,
  provisionAccount,
  provisionAccountRestricted,
  sha256Hex,
} from "../src/services/accounts.ts";
import {
  consumeLoginCode,
  formatLoginCode,
  generateLoginCode,
  hashLoginCode,
  issueLoginCode,
  normalizeLoginCode,
} from "../src/services/login-codes.ts";
import { createMemoryStorage } from "../src/storage.ts";
import { grantLegal, TEST_KEY_B64, testCrypto } from "./helpers.ts";

const url = process.env.DATABASE_URL;

describe("Einmal-Code (rein)", () => {
  test("Alphabet, Länge, Normalisierung, Hash", () => {
    const c = generateLoginCode();
    expect(c).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(normalizeLoginCode(formatLoginCode(c).toLowerCase())).toBe(c);
    expect(hashLoginCode("s", c)).toBe(hashLoginCode("s", `${c.slice(0, 4)} - ${c.slice(4)}`));
    expect(hashLoginCode("s", c)).not.toBe(hashLoginCode("t", c));
    expect(hashLoginCode("s", c)).not.toContain(c);
  });
});

describe.skipIf(!url)("Admin-Bereich", () => {
  const db = createDb(url ?? "");
  const tag = crypto.randomUUID().slice(0, 8);
  const id = (p: string) => `${p}-${tag}`;
  const email = (p: string) => `${id(p)}@test.local`;
  const [ADM, OWN, OTH, NEWU, GUEST] = ["adm", "own", "oth", "newu", "guest"].map(id) as [
    string,
    string,
    string,
    string,
    string,
  ];
  const userIds = [ADM, OWN, OTH, NEWU, GUEST];
  const mails: { to: string; text: string }[] = [];
  let accOwn = "";
  let accOth = "";
  const app = createApp({
    db,
    dataCrypto: testCrypto(db),
    queue: createMemoryQueue(),
    storage: createMemoryStorage(),
    sendMail: async (to, _s, text) => {
      mails.push({ to, text });
    },
    authHandler: async () => new Response("{}"),
    config: { adminEmails: [email("adm")], rateLimitEnabled: false },
    getSession: async (h) => {
      const u = h.get("x-test-user");
      if (!u) return null;
      return {
        userId: u,
        email: `${u}@test.local`,
        name: u,
        authenticatedAt:
          h.get("x-test-fresh") === "1" ? new Date() : new Date(Date.now() - 3_600_000),
      };
    },
  });
  const call = (as: string | null, method: string, path: string, body?: unknown, fresh = false) =>
    app.request(`/api/v1${path}`, {
      method,
      headers: {
        ...(as ? { "x-test-user": as } : {}),
        ...(fresh ? { "x-test-fresh": "1" } : {}),
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const json = async <T>(r: Response) => (await r.json()) as T;
  const tokenOf = (text: string) => /invitations\/([a-f0-9]+)/.exec(text)?.[1] ?? "";

  beforeAll(async () => {
    for (const u of userIds.filter((x) => x !== NEWU))
      await db.insert(schema.user).values({ id: u, name: u, email: `${u}@test.local` });
    accOwn = (await provisionAccount(db, { id: OWN, email: email("own"), name: OWN })).accountId;
    accOth = (await provisionAccount(db, { id: OTH, email: email("oth"), name: OTH })).accountId;
    await provisionAccount(db, { id: ADM, email: email("adm"), name: ADM });
    for (const [a, u] of [
      [accOwn, OWN],
      [accOth, OTH],
    ] as const)
      await grantLegal(db, a, u);
  });

  afterAll(async () => {
    const accs = (
      await db
        .select({ id: schema.accountMembers.accountId })
        .from(schema.accountMembers)
        .where(inArray(schema.accountMembers.userId, userIds))
    ).map((r) => r.id);
    await db.delete(schema.invitations).where(inArray(schema.invitations.invitedByUserId, userIds));
    if (accs.length)
      await db.delete(schema.tenantAccount).where(inArray(schema.tenantAccount.id, accs));
    await db.delete(schema.auditLog).where(inArray(schema.auditLog.actorUserId, userIds));
    await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    await db.close();
  });

  test("Autorisierung: nur Admin (normaler Nutzer und anonym nicht)", async () => {
    const some = crypto.randomUUID();
    for (const [m, p, b] of [
      ["GET", "/admin/users"],
      ["GET", "/admin/invitations"],
      ["POST", "/admin/invitations", {}],
      ["DELETE", `/admin/invitations/${some}`],
      ["POST", `/admin/users/${OTH}/disable`, {}],
      ["POST", `/admin/users/${OTH}/sign-out`, {}],
      ["POST", `/admin/users/${OTH}/login-code`, {}],
      ["POST", `/admin/users/${OTH}/deletion`, { confirmEmail: email("oth") }],
      ["DELETE", `/admin/users/${OTH}/deletion`],
    ] as [string, string, unknown?][]) {
      expect((await call(OWN, m, p, b, true)).status, `owner ${m} ${p}`).toBe(403);
      expect((await call(null, m, p, b)).status, `anon ${m} ${p}`).toBe(401);
    }
  });

  test("Admin-Link: neues Konto ohne E-Mail, Token nur als Hash, bindet sich an die erste Person", async () => {
    const r = await call(ADM, "POST", "/admin/invitations", {});
    expect(r.status).toBe(201);
    const inv = await json<{ id: string; link: string; email: string | null }>(r);
    expect(inv).toMatchObject({ email: null });
    expect(inv).not.toHaveProperty("kind");
    const token = tokenOf(inv.link);
    expect(token.length).toBeGreaterThanOrEqual(32);
    const [row] = await db
      .select()
      .from(schema.invitations)
      .where(eq(schema.invitations.id, inv.id));
    expect(row?.tokenHash).toBe(sha256Hex(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row?.emailLocked).toBe(false);
    // Öffentliche Info, ohne Anmeldung
    const info = await call(null, "GET", `/invitations/${token}`);
    expect(info.status).toBe(200);
    expect(await json(info)).toEqual({
      email: null,
      emailLocked: false,
      expiresAt: expect.any(String),
    });
    // Magic Link: ohne Token an unbekannte Adresse geht keine Mail raus, mit Token schon (bindet)
    const env = parseEnv({ DATA_MASTER_KEY: TEST_KEY_B64 });
    expect(await mayReceiveMagicLink(db, env, email("newu"))).toBe(false);
    expect(await mayReceiveMagicLink(db, env, email("newu"), token)).toBe(true);
    expect(await mayReceiveMagicLink(db, env, email("newu"))).toBe(true);
    // Zwischenzeitlich anderer Tippfehler-Fall: erneut binden ist erlaubt, solange nicht angenommen
    expect(await mayReceiveMagicLink(db, env, email("guest"), token)).toBe(true);
    expect(await mayReceiveMagicLink(db, env, email("newu"), token)).toBe(true);
    // Der Nutzer entsteht (hier simuliert) und bekommt per Einladung sein Konto
    await db.insert(schema.user).values({ id: NEWU, name: NEWU, email: email("newu") });
    const prov = await provisionAccountRestricted(
      db,
      { id: NEWU, email: email("newu"), name: NEWU },
      false,
    );
    expect(prov).toHaveProperty("accountId");
    // Einmalig: Token verbraucht, zweite Person kann ihn nicht mehr nutzen
    expect((await call(null, "GET", `/invitations/${token}`)).status).toBe(404);
    expect(await mayReceiveMagicLink(db, env, "ghost@test.local", token)).toBe(false);
    expect((await call(GUEST, "POST", `/invitations/${token}/accept`)).status).toBe(404);
    // Der Einlöser sieht die Annahme idempotent als Erfolg
    const again = await call(NEWU, "POST", `/invitations/${token}/accept`);
    expect(again.status).toBe(200);
    expect(await json(again)).toEqual({ ok: true });
  });

  test("Admin-Link mit E-Mail: gebunden, Mail, falsche Person scheitert", async () => {
    mails.length = 0;
    const r = await call(ADM, "POST", "/admin/invitations", { email: email("guest") });
    expect(r.status).toBe(201);
    expect(mails.at(-1)?.to).toBe(email("guest"));
    const token = tokenOf(mails.at(-1)?.text ?? "");
    expect(await json(await call(null, "GET", `/invitations/${token}`))).toMatchObject({
      email: email("guest"),
    });
    const env = parseEnv({ DATA_MASTER_KEY: TEST_KEY_B64 });
    expect(await mayReceiveMagicLink(db, env, email("other-x"), token)).toBe(false);
    expect((await call(OTH, "POST", `/invitations/${token}/accept`)).status).toBe(404);
    // widerrufen
    const list = await json<{ items: { id: string; email: string | null }[] }>(
      await call(ADM, "GET", "/admin/invitations"),
    );
    const mine = list.items.find((i) => i.email === email("guest"));
    expect(mine).toBeTruthy();
    expect((await call(ADM, "DELETE", `/admin/invitations/${mine?.id}`)).status).toBe(204);
    expect((await call(null, "GET", `/invitations/${token}`)).status).toBe(404);
  });

  test("Admin-Link: ohne Mitglieder-Zweig, Annahme legt ein eigenes Konto an, vorhandener Zugang wird abgelehnt", async () => {
    // Das frühere Ziel „bestehendes Konto“ (accountId) gibt es nicht mehr: das Feld wird ignoriert.
    const r = await call(ADM, "POST", "/admin/invitations", { accountId: accOwn });
    expect(r.status).toBe(201);
    const inv = await json<{ id: string; link: string }>(r);
    const [row] = await db
      .select()
      .from(schema.invitations)
      .where(eq(schema.invitations.id, inv.id));
    expect(row).toMatchObject({ kind: "account", accountId: null });
    const token = tokenOf(inv.link);
    expect((await call(null, "POST", `/invitations/${token}/accept`)).status).toBe(401);
    // Wer schon einen Zugang hat (hier OWN), bekommt kein zweites Konto per Einladung.
    const dup = await call(OWN, "POST", `/invitations/${token}/accept`);
    expect(dup.status).toBe(409);
    expect(await json(dup)).toMatchObject({ code: "invitation.already_member" });
    // Eine E-Mail mit vorhandenem Zugang kann nicht eingeladen werden.
    expect((await call(ADM, "POST", "/admin/invitations", { email: email("own") })).status).toBe(
      409,
    );
    // GUEST löst den Link ein: genau ein eigenes Konto als owner.
    const acc = await call(GUEST, "POST", `/invitations/${token}/accept`);
    expect(acc.status).toBe(200);
    expect(await json(acc)).toEqual({ ok: true });
    const mems = await db
      .select()
      .from(schema.accountMembers)
      .where(eq(schema.accountMembers.userId, GUEST));
    expect(mems).toHaveLength(1);
    expect(mems[0]?.role).toBe("owner");
    expect(mems[0]?.accountId).not.toBe(accOwn);
  });

  test("Ein Nutzer, ein Konto: zweite Mitgliedschaft scheitert am Unique-Index", async () => {
    await expect(
      (async () => {
        await db
          .insert(schema.accountMembers)
          .values({ accountId: accOth, userId: OWN, role: "member" });
      })(),
    ).rejects.toThrow();
    await expect(
      (async () => {
        await db
          .insert(schema.accountMembers)
          .values({ accountId: accOwn, userId: OWN, role: "owner" });
      })(),
    ).rejects.toThrow();
  });

  test("Abgelaufener Link ungültig", async () => {
    const r = await call(ADM, "POST", "/admin/invitations", {});
    const inv = await json<{ id: string; link: string }>(r);
    await db
      .update(schema.invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.invitations.id, inv.id));
    expect((await call(null, "GET", `/invitations/${tokenOf(inv.link)}`)).status).toBe(404);
    expect(
      await mayReceiveMagicLink(
        db,
        parseEnv({ DATA_MASTER_KEY: TEST_KEY_B64 }),
        "nobody@test.local",
        tokenOf(inv.link),
      ),
    ).toBe(false);
  });

  test("Entfernte Endpunkte: Mitglieder, Owner-Einladungen, Admin-Konten", async () => {
    for (const [m, p] of [
      ["GET", "/account/members"],
      ["GET", "/account/invitations"],
      ["POST", "/account/invitations"],
      ["GET", "/admin/accounts"],
      ["POST", `/admin/accounts/${accOth}/disable`],
    ] as const)
      expect((await call(ADM, m, p, m === "POST" ? {} : undefined, true)).status, `${m} ${p}`).toBe(
        404,
      );
  });

  test("Nutzerliste mit Kennzahlen und Löschstatus", async () => {
    const users = await json<{
      items: {
        id: string;
        profileCount: number;
        documentCount: number;
        storageBytes: number;
        deletionRequestedAt: string | null;
      }[];
    }>(await call(ADM, "GET", "/admin/users"));
    const own = users.items.find((u) => u.id === OWN);
    expect(own).toMatchObject({
      profileCount: 0,
      documentCount: 0,
      storageBytes: 0,
      deletionRequestedAt: null,
    });
    expect(own).not.toHaveProperty("accounts");
  });

  test("Nutzer sperren/entsperren, Selbstschutz, Abmelden erzwingen, Passkeys zurücksetzen", async () => {
    expect((await call(ADM, "POST", `/admin/users/${ADM}/disable`, {})).status).toBe(403);
    expect(
      await json<{ code: string }>(await call(ADM, "POST", `/admin/users/${ADM}/disable`, {})),
    ).toMatchObject({
      code: "admin.self_action",
    });
    await db.insert(schema.session).values({
      id: newId(),
      token: `t-${tag}`,
      userId: OTH,
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    await db.insert(schema.passkey).values({
      id: newId(),
      publicKey: "pk",
      userId: OTH,
      credentialID: `c-${tag}`,
      counter: 0,
      deviceType: "singleDevice",
      backedUp: false,
    });
    expect((await call(ADM, "POST", `/admin/users/${OTH}/disable`, {})).status).toBe(204);
    expect(
      await db.select().from(schema.session).where(eq(schema.session.userId, OTH)),
    ).toHaveLength(0);
    const [u] = await db.select().from(schema.user).where(eq(schema.user.id, OTH));
    expect(u?.disabledAt).not.toBeNull();
    expect((await call(ADM, "POST", `/admin/users/${OTH}/enable`, {})).status).toBe(204);
    // Passkeys zurücksetzen braucht frische Anmeldung
    expect(
      (await call(ADM, "POST", `/admin/users/${OTH}/sign-out`, { resetPasskeys: true })).status,
    ).toBe(403);
    expect((await call(ADM, "POST", `/admin/users/${OTH}/sign-out`, {})).status).toBe(204);
    expect(
      await db.select().from(schema.passkey).where(eq(schema.passkey.userId, OTH)),
    ).toHaveLength(1);
    expect(
      (await call(ADM, "POST", `/admin/users/${OTH}/sign-out`, { resetPasskeys: true }, true))
        .status,
    ).toBe(204);
    expect(
      await db.select().from(schema.passkey).where(eq(schema.passkey.userId, OTH)),
    ).toHaveLength(0);
    const audits = await db
      .select({ a: schema.auditLog.action })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.actorUserId, ADM)));
    for (const a of [
      "admin.user_disabled",
      "admin.user_enabled",
      "admin.user_signed_out_passkeys_reset",
    ])
      expect(audits.map((x) => x.a)).toContain(a);
  });

  test("Löschung durch Admin: frisch, E-Mail des Nutzers, Karenzzeit, abbrechbar, nicht der eigene Zugang", async () => {
    const url = `/admin/users/${OTH}/deletion`;
    // Ohne frische Anmeldung
    const stale = await call(ADM, "POST", url, { confirmEmail: email("oth") });
    expect(stale.status).toBe(403);
    expect(await json(stale)).toMatchObject({ code: "auth.reauth_required" });
    // Falsche E-Mail (auch die des Admins zählt nicht), ungültiges Format
    for (const wrong of ["falsch@test.local", email("adm")])
      expect((await call(ADM, "POST", url, { confirmEmail: wrong }, true)).status).toBe(400);
    expect((await call(ADM, "POST", url, { confirmEmail: "keine-mail" }, true)).status).toBe(400);
    // Richtig, ohne Groß/Klein; Sessions des Nutzers enden
    await db.insert(schema.session).values({
      id: newId(),
      token: `d-${tag}`,
      userId: OTH,
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    mails.length = 0;
    const ok = await call(ADM, "POST", url, { confirmEmail: email("oth").toUpperCase() }, true);
    expect(ok.status).toBe(202);
    const d = await json<{ requestedAt: string; effectiveAt: string }>(ok);
    expect(new Date(d.effectiveAt).getTime()).toBeGreaterThan(new Date(d.requestedAt).getTime());
    expect(mails.at(-1)?.to).toBe(email("oth"));
    expect(
      await db.select().from(schema.session).where(eq(schema.session.userId, OTH)),
    ).toHaveLength(0);
    const [after] = await db
      .select()
      .from(schema.tenantAccount)
      .where(eq(schema.tenantAccount.id, accOth));
    expect(after?.deletionRequestedAt).not.toBeNull();
    // Liste zeigt den Antrag; zweiter Antrag: 409
    const list = await json<{ items: { id: string; deletionRequestedAt: string | null }[] }>(
      await call(ADM, "GET", "/admin/users"),
    );
    expect(list.items.find((u) => u.id === OTH)?.deletionRequestedAt).not.toBeNull();
    expect((await call(ADM, "POST", url, { confirmEmail: email("oth") }, true)).status).toBe(409);
    // Abbrechen
    expect((await call(ADM, "DELETE", url)).status).toBe(204);
    expect((await call(ADM, "DELETE", url)).status).toBe(404);
    expect((await call(ADM, "DELETE", `/admin/users/nope-${tag}/deletion`)).status).toBe(404);
    // Der eigene Zugang ist ausgeschlossen
    const self = await call(
      ADM,
      "POST",
      `/admin/users/${ADM}/deletion`,
      { confirmEmail: email("adm") },
      true,
    );
    expect(self.status).toBe(403);
    expect(await json(self)).toMatchObject({ code: "admin.self_action" });
    const unknown = await call(
      ADM,
      "POST",
      `/admin/users/nope-${tag}/deletion`,
      { confirmEmail: "x@y.de" },
      true,
    );
    expect(unknown.status).toBe(404);
  });

  test("Einmal-Code: frisch nötig, nicht für sich selbst, Hash, einmalig, Ablauf", async () => {
    expect((await call(ADM, "POST", `/admin/users/${OTH}/login-code`, {})).status).toBe(403);
    expect((await call(ADM, "POST", `/admin/users/${ADM}/login-code`, {}, true)).status).toBe(403);
    expect((await call(ADM, "POST", `/admin/users/nope-${tag}/login-code`, {}, true)).status).toBe(
      404,
    );
    const r = await call(ADM, "POST", `/admin/users/${OTH}/login-code`, {}, true);
    expect(r.status).toBe(201);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const out = await json<{ code: string; link: string; expiresAt: string }>(r);
    expect(out.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(out.link).toContain(`/login?code=${out.code.replace("-", "")}`);
    const mins = (new Date(out.expiresAt).getTime() - Date.now()) / 60_000;
    expect(mins).toBeGreaterThan(14);
    expect(mins).toBeLessThanOrEqual(15);
    const rows = await db.select().from(schema.loginCodes).where(eq(schema.loginCodes.userId, OTH));
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(out.code.replace("-", ""));
    const secret = appEnv.BETTER_AUTH_SECRET;
    expect(await consumeLoginCode(db, secret, "ZZZZ-ZZZZ")).toBeNull();
    expect(await consumeLoginCode(db, secret, out.code.toLowerCase())).toMatchObject({
      userId: OTH,
      createdByUserId: ADM,
    });
    expect(await consumeLoginCode(db, secret, out.code)).toBeNull(); // einmalig
    // Abgelaufen
    const second = await issueLoginCode(db, secret, OTH, ADM);
    await db
      .update(schema.loginCodes)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.loginCodes.id, second.id));
    expect(await consumeLoginCode(db, secret, second.code)).toBeNull();
    // Neuer Code macht den alten ungültig
    const a = await issueLoginCode(db, secret, OTH, ADM);
    const b = await issueLoginCode(db, secret, OTH, ADM);
    expect(await consumeLoginCode(db, secret, a.code)).toBeNull();
    expect(await consumeLoginCode(db, secret, b.code)).not.toBeNull();
  });

  test("Code-Login über better-auth: Sitzung nicht frisch, Audit, gesperrt scheitert", async () => {
    const e = parseEnv({ DATA_MASTER_KEY: TEST_KEY_B64, RATE_LIMIT_ENABLED: "false" });
    const auth = createAuth(db, e, async () => {});
    const redeem = (code: string) =>
      auth.handler(
        new Request(`${e.API_ORIGIN}/api/auth/login-code/redeem`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: e.APP_ORIGIN.split(",")[0] ?? "" },
          body: JSON.stringify({ code }),
        }),
      );
    const secret = e.BETTER_AUTH_SECRET;
    const { code } = await issueLoginCode(db, secret, OTH, ADM);
    const res = await redeem(formatLoginCode(code));
    expect(res.status).toBe(200);
    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    expect(cookie).toContain("session_token");
    const su = await sessionFromAuth(auth, new Headers({ cookie }));
    expect(su?.userId).toBe(OTH);
    // ADR-0021: für die App nie frisch, für better-auth schon (Passkey anlegen nach Geräteverlust).
    expect(su?.viaLoginCode).toBe(true);
    expect(
      freshUntil({ authenticatedAt: su?.authenticatedAt, viaLoginCode: su?.viaLoginCode }),
    ).toBeNull();
    expect(Date.now() - (su?.authenticatedAt?.getTime() ?? 0)).toBeLessThan(60_000);
    const authGet = (path: string, init?: RequestInit) =>
      auth.handler(
        new Request(`${e.API_ORIGIN}/api/auth${path}`, {
          ...init,
          headers: {
            cookie,
            origin: e.APP_ORIGIN.split(",")[0] ?? "",
            "content-type": "application/json",
          },
        }),
      );
    const regOpts = await authGet("/passkey/generate-register-options");
    expect(regOpts.status).toBe(200);
    const unlink = await authGet("/unlink-account", {
      method: "POST",
      body: JSON.stringify({ providerId: "credential" }),
    });
    expect(unlink.status).toBe(403);
    expect(((await unlink.json()) as { code?: string }).code).toBe("SESSION_NOT_FRESH");
    const [al] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(eq(schema.auditLog.actorUserId, OTH), eq(schema.auditLog.action, "auth.code_login")),
      );
    expect(al).toBeTruthy();
    // Zweites Einlösen derselben Eingabe schlägt fehl
    expect((await redeem(code)).status).toBe(400);
    // Gesperrter Nutzer: Code wird verbraucht, aber keine Sitzung
    await db.update(schema.user).set({ disabledAt: new Date() }).where(eq(schema.user.id, OTH));
    const c2 = await issueLoginCode(db, secret, OTH, ADM);
    const blocked = await redeem(c2.code);
    expect(blocked.status).toBe(403);
    expect(blocked.headers.getSetCookie().length).toBe(0);
    await db.update(schema.user).set({ disabledAt: null }).where(eq(schema.user.id, OTH));
  });

  test("Geschlossene Registrierung: unbekannte Adresse bekommt keine Mail, Admin-Bootstrap schon", async () => {
    const e = parseEnv({ DATA_MASTER_KEY: TEST_KEY_B64, ADMIN_EMAILS: "boot@test.local" });
    expect(e.OPEN_SIGNUP).toBe(false);
    expect(await mayReceiveMagicLink(db, e, "unknown@test.local")).toBe(false);
    expect(await mayReceiveMagicLink(db, e, "boot@test.local")).toBe(true);
    expect(await mayReceiveMagicLink(db, e, email("own"))).toBe(true);
  });
});
