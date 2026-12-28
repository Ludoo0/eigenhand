import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createDemoLibrary } from "@gng/handwriting-engine";
import { and, eq, inArray } from "drizzle-orm";
import {
  handleAccountExport,
  handlePurgeExpiredAccounts,
} from "../../worker/src/handlers/account.ts";
import { toExportWarnings } from "../../worker/src/handlers/export.ts";
import { createApp } from "../src/app.ts";
import { newId } from "../src/db/ids.ts";
import { createDb, schema } from "../src/db/index.ts";
import { createMemoryQueue } from "../src/queue.ts";
import { createRateLimiter } from "../src/ratelimit.ts";
import { applyInvitation, provisionAccount, sha256Hex } from "../src/services/accounts.ts";
import { currentVersion } from "../src/services/consents.ts";
import { storeLibrary } from "../src/services/library.ts";
import { createMemoryStorage } from "../src/storage.ts";
import { grantLegal, testCrypto } from "./helpers.ts";

const url = process.env.DATABASE_URL;

describe("Rate-Limiter", () => {
  test("Fixed Window, Retry-After, neues Fenster", () => {
    let t = 1_000_000;
    const rl = createRateLimiter(() => t);
    const rule = { id: "x", max: 2, windowSeconds: 60, by: "ip" } as const;
    expect(rl.hit(rule, "a").ok).toBe(true);
    expect(rl.hit(rule, "a").ok).toBe(true);
    const r = rl.hit(rule, "a");
    expect(r.ok).toBe(false);
    expect(r.retryAfterSeconds).toBe(60);
    expect(rl.hit(rule, "b").ok).toBe(true);
    t += 61_000;
    expect(rl.hit(rule, "a").ok).toBe(true);
  });
});

describe("Header und Metriken ohne DB", () => {
  const app = createApp();
  test("Security-Header auf API-Antworten", async () => {
    const res = await app.request("/healthz");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });
  test("Client-IP für better-auth: aus X-Forwarded-For, Spoofing des internen Headers wirkungslos", async () => {
    let seen: string | null = "unset";
    const mk = (trustProxy: boolean) =>
      createApp({
        db: undefined as never,
        dataCrypto: undefined as never,
        storage: undefined as never,
        queue: undefined as never,
        sendMail: async () => {},
        getSession: async () => null,
        config: { trustProxy },
        authHandler: async (req) => {
          seen = req.headers.get("x-gng-client-ip");
          return new Response("{}");
        },
      });
    const headers = { "x-forwarded-for": "198.51.100.9", "x-gng-client-ip": "6.6.6.6" };
    await mk(true).request("/api/auth/get-session", { headers });
    expect(seen).toBe("198.51.100.9");
    await mk(false).request("/api/auth/get-session", { headers });
    expect(seen).toBeNull();
  });
  test("/metrics ohne Token deaktiviert (404)", async () => {
    expect((await app.request("/metrics")).status).toBe(404);
  });
  test("Warnungen der Engine → Datensatz-Felder", () => {
    const w = toExportWarnings([
      { code: "missing_glyph", message: "x".repeat(400) },
      { code: "word_too_long", message: "w" },
      { code: "unbekannt", message: "u" },
    ]);
    expect(w.map((x) => x.code)).toEqual(["missing_glyph", "overflow"]);
    expect(w[0]?.message.length).toBe(300);
  });
});

describe.skipIf(!url)("Phase 4: Autorisierung, Konten, Datenschutz", () => {
  const db = createDb(url ?? "");
  const queue = createMemoryQueue();
  const storage = createMemoryStorage();
  const tag = crypto.randomUUID().slice(0, 8);
  const O = `o-${tag}`;
  const S = `s-${tag}`;
  const ADMIN = `admin-${tag}`;
  const NEW = `new-${tag}`;
  const J = `join-${tag}`;
  const userIds = [O, S, ADMIN, NEW, J];
  const email = (id: string) => `${id}@test.local`;
  let accO = "";
  let accS = "";
  let accAdmin = "";
  const mails: { to: string; text: string }[] = [];
  const sessionIds = new Map<string, string>();

  const app = createApp({
    db,
    dataCrypto: testCrypto(db),
    queue,
    storage,
    sendMail: async (to, _s, text) => {
      mails.push({ to, text });
    },
    authHandler: async () => new Response("{}"),
    config: { adminEmails: [email(ADMIN)], metricsToken: "tok", rateLimitEnabled: true },
    getSession: async (h) => {
      const id = h.get("x-test-user");
      if (!id) return null;
      return {
        userId: id,
        email: email(id),
        name: id,
        sessionId: sessionIds.get(id),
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
  const code = async (r: Response) => ((await r.json()) as { code: string }).code;

  beforeAll(async () => {
    for (const id of userIds)
      await db.insert(schema.user).values({ id, name: id, email: email(id) });
    accO = (await provisionAccount(db, { id: O, email: email(O), name: O })).accountId;
    accS = (await provisionAccount(db, { id: S, email: email(S), name: S })).accountId;
    accAdmin = (await provisionAccount(db, { id: ADMIN, email: email(ADMIN), name: ADMIN }))
      .accountId;
    for (const [a, u] of [
      [accO, O],
      [accS, S],
      [accAdmin, ADMIN],
    ] as const)
      await grantLegal(db, a, u);
  });

  afterAll(async () => {
    await db
      .delete(schema.invitations)
      .where(inArray(schema.invitations.email, userIds.map(email)));
    await db
      .delete(schema.tenantAccount)
      .where(inArray(schema.tenantAccount.id, [accO, accS, accAdmin]));
    const created = await db
      .select({ id: schema.accountMembers.accountId })
      .from(schema.accountMembers)
      .where(eq(schema.accountMembers.userId, NEW));
    if (created.length)
      await db.delete(schema.tenantAccount).where(
        inArray(
          schema.tenantAccount.id,
          created.map((c) => c.id),
        ),
      );
    await db
      .delete(schema.auditLog)
      .where(inArray(schema.auditLog.accountId, [accO, accS, accAdmin]));
    await db.delete(schema.user).where(inArray(schema.user.id, userIds));
    await db.close();
  });

  test("Mandantentrennung (REQ-ACC-024) und Admin-Endpunkte: jeder sieht nur das eigene Konto", async () => {
    const mk = await call(O, "POST", "/profiles", { displayName: "Nur-O" });
    expect(mk.status).toBe(201);
    const profile = ((await mk.json()) as { id: string }).id;
    // S sieht das Profil von O weder in der Liste noch per ID; es gibt keinen Weg, es zu ändern oder zu löschen.
    const list = (await (await call(S, "GET", "/profiles")).json()) as { items: { id: string }[] };
    expect(list.items.map((i) => i.id)).not.toContain(profile);
    expect((await call(S, "GET", `/profiles/${profile}`)).status).toBe(404);
    expect((await call(S, "PATCH", `/profiles/${profile}`, { displayName: "x" })).status).toBe(404);
    expect((await call(S, "DELETE", `/profiles/${profile}`)).status).toBe(404);
    // /account und /me gehören zum jeweiligen Nutzer, ohne Mitglieder und Rollen (ADR-0022)
    const accS_ = (await (await call(S, "GET", "/account")).json()) as Record<string, unknown>;
    expect(accS_.id).toBe(accS);
    for (const k of ["name", "ownerUserId", "members", "invitations"])
      expect(accS_, k).not.toHaveProperty(k);
    expect(accS_.quota).not.toHaveProperty("members");
    const meS = (await (await call(S, "GET", "/me")).json()) as Record<string, unknown>;
    expect(meS.accountId).toBe(accS);
    expect(meS).not.toHaveProperty("role");
    // Admin-Endpunkte nur für ADMIN_EMAILS
    expect((await call(O, "GET", "/admin/users")).status).toBe(403);
    expect((await call(null, "GET", "/admin/users")).status).toBe(401);
    expect((await call(O, "POST", `/admin/users/${S}/disable`, {})).status).toBe(403);
    expect(
      (await call(O, "POST", `/admin/users/${S}/deletion`, { confirmEmail: email(S) }, true))
        .status,
    ).toBe(403);
    // Entfernte Mitglieder-/Einladungs-Endpunkte
    for (const [m, p] of [
      ["GET", "/account/members"],
      ["PATCH", `/account/members/${S}`],
      ["DELETE", `/account/members/${S}`],
      ["GET", "/account/invitations"],
      ["POST", "/account/invitations"],
      ["DELETE", `/account/invitations/${crypto.randomUUID()}`],
    ] as const)
      expect((await call(O, m, p, m === "GET" ? undefined : {}, true)).status, `${m} ${p}`).toBe(
        404,
      );
  });

  test("Reauth: ohne frische Anmeldung 403 auth.reauth_required", async () => {
    const r = await call(O, "POST", "/account/data-export", {});
    expect(r.status).toBe(403);
    expect(await code(r)).toBe("auth.reauth_required");
    const d = await call(O, "POST", "/account/deletion", { confirmEmail: email(O) });
    expect(d.status).toBe(403);
    expect(await code(d)).toBe("auth.reauth_required");
    const me = (await (await call(O, "GET", "/me", undefined, true)).json()) as {
      freshUntil: string | null;
    };
    expect(me.freshUntil).not.toBeNull();
    expect(
      ((await (await call(O, "GET", "/me")).json()) as { freshUntil: null }).freshUntil,
    ).toBeNull();
  });

  test("Einladung (Admin): Token nur als SHA-256, Ablauf", async () => {
    const r = await call(ADMIN, "POST", "/admin/invitations", { email: email(NEW) });
    expect(r.status).toBe(201);
    const token = /\/invitations\/([0-9a-f]+)/.exec(mails.at(-1)?.text ?? "")?.[1] ?? "";
    expect(token.length).toBeGreaterThanOrEqual(32);
    const [row] = await db
      .select()
      .from(schema.invitations)
      .where(eq(schema.invitations.email, email(NEW)));
    expect(row?.tokenHash).toBe(sha256Hex(token));
    expect(row?.tokenHash).not.toBe(token);
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row).toMatchObject({ kind: "account", accountId: null });
    const days = ((row?.expiresAt.getTime() ?? 0) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    // abgelaufen → ungültig
    await db
      .update(schema.invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.invitations.id, row?.id ?? ""));
    const acc = await call(NEW, "POST", `/invitations/${token}/accept`);
    expect(acc.status).toBe(404);
    expect(await code(acc)).toBe("invitation.invalid");
    await db.delete(schema.invitations).where(eq(schema.invitations.email, email(NEW)));
  });

  test("Einladung annehmen: eigenes Konto, idempotent, wenn der Auto-Beitritt das Token schon verbraucht hat", async () => {
    expect((await call(ADMIN, "POST", "/admin/invitations", { email: email(J) })).status).toBe(201);
    const token = /\/invitations\/([0-9a-f]+)/.exec(mails.at(-1)?.text ?? "")?.[1] ?? "";
    // Erster Login: Auto-Annahme (wie im better-auth-Hook) legt das eigene Konto an und verbraucht das Token
    const joined = await provisionAccount(db, { id: J, email: email(J), name: J });
    expect(Object.keys(joined)).toEqual(["accountId"]);
    expect(joined.accountId).not.toBe(accO);
    const [m] = await db
      .select()
      .from(schema.accountMembers)
      .where(eq(schema.accountMembers.userId, J));
    expect(m).toMatchObject({ accountId: joined.accountId, role: "owner" });
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(eq(schema.auditLog.actorUserId, J), eq(schema.auditLog.action, "invitation.accepted")),
      );
    expect(audited?.accountId).toBe(joined.accountId);
    // Danach die Seite /invitations/<token>: Erfolg statt "abgelaufen"
    for (let i = 0; i < 2; i++) {
      const r = await call(J, "POST", `/invitations/${token}/accept`);
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ ok: true });
    }
    // Fremde Person und unbekanntes Token bleiben Fehler
    expect((await call(S, "POST", `/invitations/${token}/accept`)).status).toBe(404);
    expect((await call(J, "POST", `/invitations/${"0".repeat(64)}/accept`)).status).toBe(404);
    await db.delete(schema.invitations).where(eq(schema.invitations.email, email(J)));
    await db.delete(schema.tenantAccount).where(eq(schema.tenantAccount.id, joined.accountId));
  });

  test("Admin: Einladung für neuen Nutzer, Annahme ohne Mitglieder-Zweig, Konto-Sperre wirkt", async () => {
    const r = await call(ADMIN, "POST", "/admin/invitations", { email: email(NEW) });
    expect(r.status).toBe(201);
    expect(await r.clone().json()).not.toHaveProperty("kind");
    const [inv] = await db
      .select()
      .from(schema.invitations)
      .where(eq(schema.invitations.email, email(NEW)));
    expect(inv?.accountId).toBeNull();
    // Selbst eine (Alt-)Einladung mit accountId und kind=member legt nur ein eigenes Konto an
    const legacy = {
      ...(inv as NonNullable<typeof inv>),
      kind: "member" as const,
      accountId: accO,
    };
    const created = await applyInvitation(db, legacy, { id: NEW, email: email(NEW), name: NEW });
    expect(Object.keys(created)).toEqual(["accountId"]);
    expect(created.accountId).not.toBe(accO);
    const mems = await db
      .select()
      .from(schema.accountMembers)
      .where(eq(schema.accountMembers.accountId, accO));
    expect(mems.map((x) => x.userId)).toEqual([O]);

    // Altbestand: gesperrtes Konto (tenant_accounts.disabled_at) wird weiter durchgesetzt
    await db
      .update(schema.tenantAccount)
      .set({ disabledAt: new Date() })
      .where(eq(schema.tenantAccount.id, accS));
    const blocked = await call(S, "GET", "/profiles");
    expect(blocked.status).toBe(403);
    expect(await code(blocked)).toBe("account.disabled");
    await db
      .update(schema.tenantAccount)
      .set({ disabledAt: null })
      .where(eq(schema.tenantAccount.id, accS));
    expect((await call(S, "GET", "/profiles")).status).toBe(200);
    // Nutzer sperren (ADR-0022: pro Nutzer) und entsperren
    expect((await call(ADMIN, "POST", `/admin/users/${S}/disable`, {})).status).toBe(204);
    expect((await call(ADMIN, "POST", `/admin/users/${ADMIN}/disable`, {})).status).toBe(403);
    expect((await call(ADMIN, "POST", `/admin/users/${S}/enable`, {})).status).toBe(204);
  });

  test("consent.required ohne aktuelle Rechtstexte, danach frei", async () => {
    await db.delete(schema.consents).where(eq(schema.consents.accountId, accS));
    const r = await call(S, "GET", "/profiles");
    expect(r.status).toBe(422);
    const b = (await r.json()) as { code: string; requiredConsents: string[] };
    expect(b.code).toBe("consent.required");
    expect(b.requiredConsents.sort()).toEqual(["privacy", "terms"]);
    expect((await call(S, "GET", "/me")).status).toBe(200);
    for (const kind of ["terms", "privacy"] as const)
      expect(
        (
          await call(S, "POST", "/account/consents", {
            kind,
            version: currentVersion(kind),
            granted: true,
          })
        ).status,
      ).toBe(201);
    expect(
      (await call(S, "POST", "/account/consents", { kind: "terms", version: "0", granted: true }))
        .status,
    ).toBe(422);
    expect((await call(S, "GET", "/profiles")).status).toBe(200);
  });

  test("Rechtstexte bestätigt jede Person selbst; Profil-Einwilligungen für Profile des eigenen Kontos", async () => {
    await db
      .delete(schema.consents)
      .where(and(eq(schema.consents.accountId, accS), eq(schema.consents.grantedByUserId, S)));
    const r = await call(S, "GET", "/profiles");
    expect(r.status).toBe(422);
    expect(((await r.json()) as { requiredConsents: string[] }).requiredConsents.sort()).toEqual([
      "privacy",
      "terms",
    ]);
    // Status lesen und terms/privacy für sich erteilen
    const cur = (await (await call(S, "GET", "/account/consents/current")).json()) as {
      items: { kind: string; granted: boolean }[];
    };
    expect(cur.items.find((i) => i.kind === "terms")?.granted).toBe(false);
    for (const kind of ["terms", "privacy"] as const)
      expect(
        (
          await call(S, "POST", "/account/consents", {
            kind,
            version: currentVersion(kind),
            granted: true,
          })
        ).status,
      ).toBe(201);
    expect((await call(S, "GET", "/profiles")).status).toBe(200);
    // Widerruf der Rechtstexte nur durch Löschen des Kontos
    expect(
      (await call(S, "POST", "/account/consents", { kind: "terms", version: "1", granted: false }))
        .status,
    ).toBe(422);
    // Profil-Einwilligung: jede Person für ihr eigenes Profil (früher nur Owner, ADR-0022)
    const mk = await call(S, "POST", "/profiles", { displayName: "Eigenes" });
    const own = ((await mk.json()) as { id: string }).id;
    const grant = await call(S, "POST", "/account/consents", {
      kind: "research_use",
      version: "1",
      granted: true,
      profileId: own,
    });
    expect(grant.status).toBe(201);
    // fremdes oder unbekanntes Profil: 404, ohne Profil: 400
    const [foreign] = await db
      .select({ id: schema.profiles.id })
      .from(schema.profiles)
      .where(eq(schema.profiles.accountId, accO));
    for (const profileId of [foreign?.id ?? crypto.randomUUID(), crypto.randomUUID()])
      expect(
        (
          await call(S, "POST", "/account/consents", {
            kind: "research_use",
            version: "1",
            granted: true,
            profileId,
          })
        ).status,
      ).toBe(404);
    expect(
      (
        await call(S, "POST", "/account/consents", {
          kind: "research_use",
          version: "1",
          granted: true,
        })
      ).status,
    ).toBe(400);
    // Aufräumen: das Profil zählt sonst im Profil-Kontingent-Test mit
    await db.delete(schema.consents).where(eq(schema.consents.profileId, own));
    expect((await call(S, "DELETE", `/profiles/${own}`)).status).toBe(204);
  });

  test("Sessions: auflisten, andere beenden, fremde nicht", async () => {
    const mk = async (userId: string, id: string) => {
      await db.insert(schema.session).values({
        id,
        userId,
        token: `tok-${id}`,
        expiresAt: new Date(Date.now() + 86_400_000),
        ipAddress: "203.0.113.77",
        userAgent: "Mozilla/5.0 (iPad; CPU OS 18_2) AppleWebKit Safari/605.1",
      });
    };
    const s1 = `s1-${tag}`;
    const s2 = `s2-${tag}`;
    const sx = `sx-${tag}`;
    await mk(O, s1);
    await mk(O, s2);
    await mk(S, sx);
    sessionIds.set(O, s1);
    const list = (await (await call(O, "GET", "/me/sessions")).json()) as {
      items: { id: string; current: boolean; ipHint: string; device: string }[];
    };
    expect(list.items.map((i) => i.id).sort()).toEqual([s1, s2]);
    expect(list.items.find((i) => i.id === s1)?.current).toBe(true);
    expect(list.items[0]?.ipHint).toBe("203.0.113.x");
    expect(list.items[0]?.device).toBe("Safari · iPadOS");
    expect((await call(O, "DELETE", `/me/sessions/${sx}`)).status).toBe(404);
    expect((await call(O, "DELETE", "/me/sessions")).status).toBe(204);
    const after = (await (await call(O, "GET", "/me/sessions")).json()) as {
      items: { id: string }[];
    };
    expect(after.items.map((i) => i.id)).toEqual([s1]);
    expect((await call(O, "DELETE", `/me/sessions/${s1}`)).status).toBe(204);
    await db.delete(schema.session).where(inArray(schema.session.userId, [O, S]));
  });

  test("Kontingent Profile: quota.exceeded mit Stand und Limit", async () => {
    await db
      .update(schema.tenantAccount)
      .set({ quotaProfiles: 1 })
      .where(eq(schema.tenantAccount.id, accS));
    expect(
      (await call(S, "POST", "/profiles", { displayName: "A", handedness: "left" })).status,
    ).toBe(201);
    const r = await call(S, "POST", "/profiles", { displayName: "B" });
    expect(r.status).toBe(422);
    expect(((await r.json()) as { quota: unknown }).quota).toEqual({
      resource: "profiles",
      used: 1,
      limit: 1,
    });
    const list = (await (await call(S, "GET", "/profiles")).json()) as {
      items: { handedness: string }[];
    };
    expect(list.items[0]?.handedness).toBe("left");
  });

  test("Rate Limit: Magic Link 5 je Stunde je E-Mail, 429 mit Retry-After", async () => {
    const post = (mailAddr: string) =>
      app.request("/api/auth/sign-in/magic-link", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": `198.51.100.${tag.length}`,
        },
        body: JSON.stringify({ email: mailAddr }),
      });
    for (let i = 0; i < 5; i++) expect((await post(`rl-${tag}@test.local`)).status).toBe(200);
    const r = await post(`RL-${tag}@test.local`);
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    const b = (await r.json()) as { code: string; retryAfterSeconds: number };
    expect(b.code).toBe("rate_limited");
    expect(b.retryAfterSeconds).toBeGreaterThan(0);
  });

  test("Metriken mit Token inkl. Fallback-Rate", async () => {
    expect(
      (await app.request("/metrics", { headers: { authorization: "Bearer falsch" } })).status,
    ).toBe(401);
    const r = await app.request("/metrics", { headers: { authorization: "Bearer tok" } });
    expect(r.status).toBe(200);
    const t = await r.text();
    expect(t).toContain("gng_export_fallback_ratio");
    expect(t).toContain("gng_database_up 1");
  });

  test("Datenexport: Job, ZIP mit InkML, Download, in_progress", async () => {
    expect((await call(O, "POST", "/account/data-export", {})).status).toBe(403); // nicht frisch
    const r = await call(O, "POST", "/account/data-export", {}, true);
    expect(r.status).toBe(202);
    const { dataExport, job } = (await r.json()) as {
      dataExport: { id: string; status: string };
      job: { kind: string };
    };
    expect(job.kind).toBe("account.export");
    expect(dataExport.status).toBe("queued");
    const dup = await call(O, "POST", "/account/data-export", {}, true);
    expect(dup.status).toBe(409);
    expect(await code(dup)).toBe("data_export.in_progress");
    expect((await call(O, "GET", "/account/data-export/file")).status).toBe(409);
    await handleAccountExport(
      { db, storage, dataCrypto: testCrypto(db) },
      { accountId: accO, dataExportId: dataExport.id },
    );
    const st = (await (await call(O, "GET", "/account/data-export")).json()) as { status: string };
    expect(st.status).toBe("ready");
    const file = await call(O, "GET", "/account/data-export/file");
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("application/zip");
    const bytes = new Uint8Array(await file.arrayBuffer());
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect((await call(S, "GET", "/account/data-export/file")).status).toBe(404);
  });

  test("Widerruf handwriting_storage startet Purge-Job (frisch nötig)", async () => {
    const p = (await (await call(O, "POST", "/profiles", { displayName: "P" })).json()) as {
      id: string;
    };
    const grant = await call(O, "POST", "/account/consents", {
      kind: "handwriting_storage",
      version: "1",
      granted: true,
      profileId: p.id,
    });
    expect(grant.status).toBe(201);
    const revokeStale = await call(O, "POST", "/account/consents", {
      kind: "handwriting_storage",
      version: "1",
      granted: false,
      profileId: p.id,
    });
    expect(revokeStale.status).toBe(403);
    expect(await code(revokeStale)).toBe("auth.reauth_required");
    const n = queue.jobs.length;
    const rev = await call(
      O,
      "POST",
      "/account/consents",
      { kind: "handwriting_storage", version: "1", granted: false, profileId: p.id },
      true,
    );
    expect(rev.status).toBe(201);
    expect(queue.jobs.length).toBe(n + 1);
    expect(queue.jobs.at(-1)?.name).toBe("profile.purge_samples");
  });

  test("Export rendert einen Revisions-Snapshot", async () => {
    const p = (await (await call(O, "POST", "/profiles", { displayName: "Snap" })).json()) as {
      id: string;
    };
    await storeLibrary(
      { db, dataCrypto: testCrypto(db) },
      {
        accountId: accO,
        library: { ...createDemoLibrary(3), id: newId(), profileId: p.id, version: 1 },
      },
    );
    const d = (await (
      await call(O, "POST", "/documents", {
        profileId: p.id,
        title: "T",
        background: { kind: "paper", paper: { kind: "blank" } },
      })
    ).json()) as { id: string; revision: number };
    const patched = (await (
      await call(O, "PATCH", `/documents/${d.id}`, { revision: d.revision, source: "Version eins" })
    ).json()) as { revision: number };
    const ex = (await (
      await call(O, "POST", `/documents/${d.id}/exports`, { format: "pdf" })
    ).json()) as { export: { id: string; documentRevision: number } };
    expect(ex.export.documentRevision).toBe(patched.revision);
    await call(O, "PATCH", `/documents/${d.id}`, {
      revision: patched.revision,
      source: "Version zwei",
    });
    const [row] = await db.select().from(schema.exports).where(eq(schema.exports.id, ex.export.id));
    expect(row?.snapshot?.source).toBe("Version eins");
  });

  test("Kontolöschung: Bestätigung mit eigener E-Mail, Karenzzeit, Abbruch, Purge nach Ablauf", async () => {
    const del = (body: unknown, fresh = true) => call(S, "POST", "/account/deletion", body, fresh);
    // Falsche oder fremde E-Mail, ungültiges Format, alter Vertrag (confirmName)
    expect((await del({ confirmEmail: "falsch@test.local" })).status).toBe(400);
    expect((await del({ confirmEmail: email(O) })).status).toBe(400);
    expect((await del({ confirmEmail: "keine-mail" })).status).toBe(400);
    expect((await del({ confirmName: "Konto" })).status).toBe(400);
    // Ohne frische Anmeldung
    expect((await del({ confirmEmail: email(S) }, false)).status).toBe(403);
    // Richtig, ohne Groß/Klein
    const r = await del({ confirmEmail: email(S).toUpperCase() });
    expect(r.status).toBe(202);
    const d = (await r.json()) as { requestedAt: string; effectiveAt: string };
    expect((Date.parse(d.effectiveAt) - Date.parse(d.requestedAt)) / 86_400_000).toBe(7);
    expect(await code(await del({ confirmEmail: email(S) }))).toBe("account.deletion_pending");
    expect(
      ((await (await call(S, "GET", "/account/deletion")).json()) as { deletion: unknown })
        .deletion,
    ).not.toBeNull();
    // Abbruch in der Karenzzeit
    expect((await call(S, "DELETE", "/account/deletion")).status).toBe(204);
    expect(
      ((await (await call(S, "GET", "/account/deletion")).json()) as { deletion: unknown })
        .deletion,
    ).toBeNull();
    // Nach Ablauf wird gelöscht; vor Ablauf nicht
    await del({ confirmEmail: email(S) });
    expect(await handlePurgeExpiredAccounts({ db, storage, dataCrypto: testCrypto(db) })).toBe(0);
    await db
      .update(schema.tenantAccount)
      .set({ deletionRequestedAt: new Date(Date.now() - 8 * 86_400_000) })
      .where(eq(schema.tenantAccount.id, accS));
    expect(
      await handlePurgeExpiredAccounts({ db, storage, dataCrypto: testCrypto(db) }),
    ).toBeGreaterThanOrEqual(1);
    expect(
      (await db.select().from(schema.tenantAccount).where(eq(schema.tenantAccount.id, accS)))
        .length,
    ).toBe(0);
    expect((await db.select().from(schema.user).where(eq(schema.user.id, S))).length).toBe(0);
  });
});
