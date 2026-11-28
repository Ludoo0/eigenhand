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
  const M = `m-${tag}`;
  const S = `s-${tag}`;
  const ADMIN = `admin-${tag}`;
  const NEW = `new-${tag}`;
  const J = `join-${tag}`;
  const userIds = [O, M, S, ADMIN, NEW, J];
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
    // M wird per Einladung Mitglied von O
    const [inv] = await db
      .insert(schema.invitations)
      .values({
        id: newId(),
        accountId: accO,
        email: email(M),
        tokenHash: sha256Hex(`seed-${tag}`),
        expiresAt: new Date(Date.now() + 86_400_000),
      })
      .returning();
    if (!inv) throw new Error("invitation");
    await applyInvitation(db, inv, { id: M, email: email(M), name: M });
    for (const [a, u] of [
      [accO, O],
      [accS, S],
      [accAdmin, ADMIN],
      [accO, M],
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

  test("Autorisierungs-Matrix: member darf Owner-Aktionen nicht (AK-ACC-4)", async () => {
    expect((await call(M, "GET", "/me")).status).toBe(200);
    for (const [m, p, b] of [
      ["POST", "/account/invitations", { email: "x@test.local" }],
      ["POST", "/account/deletion", { confirmName: "x" }],
      ["POST", "/account/data-export", {}],
      [
        "POST",
        "/account/consents",
        {
          kind: "handwriting_storage",
          version: "1",
          granted: true,
          profileId: crypto.randomUUID(),
        },
      ],
      ["GET", "/account/invitations", undefined],
      ["PATCH", `/account/members/${O}`, { role: "owner" }],
      ["DELETE", `/account/members/${O}`, undefined],
    ] as const) {
      const r = await call(M, m, p, b, true);
      expect(r.status, `${m} ${p}`).toBe(403);
    }
    expect((await call(M, "GET", "/account/members")).status).toBe(200);
    expect((await call(M, "GET", "/profiles")).status).toBe(200);
  });

  test("fremdes Konto und Admin-Endpunkte", async () => {
    const mem = (await (await call(S, "GET", "/account/members")).json()) as {
      items: { userId: string }[];
    };
    expect(mem.items.map((i) => i.userId)).toEqual([S]);
    expect((await call(O, "GET", "/admin/accounts")).status).toBe(403);
    expect((await call(null, "GET", "/admin/accounts")).status).toBe(401);
    expect((await call(O, "POST", `/admin/accounts/${accS}/disable`, {})).status).toBe(403);
  });

  test("Reauth: ohne frische Anmeldung 403 auth.reauth_required", async () => {
    const r = await call(O, "DELETE", `/account/members/${M}`);
    expect(r.status).toBe(403);
    expect(await code(r)).toBe("auth.reauth_required");
    const me = (await (await call(O, "GET", "/me", undefined, true)).json()) as {
      freshUntil: string | null;
    };
    expect(me.freshUntil).not.toBeNull();
    expect(
      ((await (await call(O, "GET", "/me")).json()) as { freshUntil: null }).freshUntil,
    ).toBeNull();
  });

  test("Einladung: Token nur als SHA-256, Ablauf, Mitgliederlimit", async () => {
    const r = await call(O, "POST", "/account/invitations", { email: email(NEW) });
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
    // Limit: O hat 2 Mitglieder; mit 2 weiteren offenen Einladungen ist Schluss (max. 4)
    expect((await call(O, "POST", "/account/invitations", { email: "a1@test.local" })).status).toBe(
      201,
    );
    expect((await call(O, "POST", "/account/invitations", { email: "a2@test.local" })).status).toBe(
      201,
    );
    const full = await call(O, "POST", "/account/invitations", { email: "a3@test.local" });
    expect(full.status).toBe(422);
    const body = (await full.json()) as {
      code: string;
      quota: { resource: string; limit: number };
    };
    expect(body.code).toBe("quota.exceeded");
    expect(body.quota).toMatchObject({ resource: "members", limit: 4 });
    await db.delete(schema.invitations).where(eq(schema.invitations.accountId, accO));
  });

  test("Einladung annehmen ist idempotent, wenn der Auto-Beitritt das Token schon verbraucht hat", async () => {
    expect((await call(O, "POST", "/account/invitations", { email: email(J) })).status).toBe(201);
    const token = /\/invitations\/([0-9a-f]+)/.exec(mails.at(-1)?.text ?? "")?.[1] ?? "";
    // Erster Login: Auto-Beitritt (wie im better-auth-Hook) verbraucht das Token
    const joined = await provisionAccount(db, { id: J, email: email(J), name: J });
    expect(joined).toEqual({ accountId: accO, role: "member" });
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(eq(schema.auditLog.actorUserId, J), eq(schema.auditLog.action, "invitation.accepted")),
      );
    expect(audited?.accountId).toBe(accO);
    // Danach die Seite /invitations/<token>: Erfolg statt "abgelaufen"
    for (let i = 0; i < 2; i++) {
      const r = await call(J, "POST", `/invitations/${token}/accept`);
      expect(r.status).toBe(200);
      expect(((await r.json()) as { accountId: string }).accountId).toBe(accO);
    }
    // Fremde Person und unbekanntes Token bleiben Fehler
    expect((await call(S, "POST", `/invitations/${token}/accept`)).status).toBe(404);
    expect((await call(J, "POST", `/invitations/${"0".repeat(64)}/accept`)).status).toBe(404);
    await db.delete(schema.invitations).where(eq(schema.invitations.email, email(J)));
  });

  test("Inhaberschaft übertragen (frisch) und zurück", async () => {
    const r = await call(O, "PATCH", `/account/members/${M}`, { role: "owner" }, true);
    expect(r.status).toBe(200);
    expect(((await (await call(M, "GET", "/me")).json()) as { role: string }).role).toBe("owner");
    const back = await call(M, "PATCH", `/account/members/${O}`, { role: "owner" }, true);
    expect(back.status).toBe(200);
    expect(((await (await call(O, "GET", "/me")).json()) as { role: string }).role).toBe("owner");
  });

  test("Admin: Konto-Einladung, deaktivieren, aktivieren", async () => {
    const r = await call(ADMIN, "POST", "/admin/invitations", { email: email(NEW) });
    expect(r.status).toBe(201);
    expect(((await r.clone().json()) as { kind: string }).kind).toBe("account");
    const [inv] = await db
      .select()
      .from(schema.invitations)
      .where(eq(schema.invitations.email, email(NEW)));
    expect(inv?.accountId).toBeNull();
    // Annahme legt ein neues Konto an
    const created = await applyInvitation(db, inv as never, {
      id: NEW,
      email: email(NEW),
      name: NEW,
    });
    expect(created).toMatchObject({ role: "owner" });

    const list = (await (await call(ADMIN, "GET", "/admin/accounts")).json()) as {
      items: { id: string }[];
    };
    expect(list.items.some((i) => i.id === accS)).toBe(true);

    expect((await call(ADMIN, "POST", `/admin/accounts/${accS}/disable`, {})).status).toBe(204);
    const blocked = await call(S, "GET", "/profiles");
    expect(blocked.status).toBe(403);
    expect(await code(blocked)).toBe("account.disabled");
    expect((await call(ADMIN, "POST", `/admin/accounts/${accAdmin}/disable`, {})).status).toBe(403);
    expect((await call(ADMIN, "POST", `/admin/accounts/${accS}/enable`, {})).status).toBe(204);
    expect((await call(S, "GET", "/profiles")).status).toBe(200);
  });

  test("consent.required ohne aktuelle Rechtstexte, danach frei", async () => {
    await db.delete(schema.consents).where(eq(schema.consents.accountId, accS));
    const r = await call(S, "GET", "/profiles");
    expect(r.status).toBe(422);
    const b = (await r.json()) as { code: string; requiredConsents: string[] };
    expect(b.code).toBe("consent.required");
    expect(b.requiredConsents.sort()).toEqual(["privacy", "terms"]);
    expect((await call(S, "GET", "/me")).status).toBe(200);
    for (const kind of ["terms", "privacy"])
      expect(
        (await call(S, "POST", "/account/consents", { kind, version: "1", granted: true })).status,
      ).toBe(201);
    expect(
      (await call(S, "POST", "/account/consents", { kind: "terms", version: "0", granted: true }))
        .status,
    ).toBe(422);
    expect((await call(S, "GET", "/profiles")).status).toBe(200);
  });

  test("Rechtstexte bestätigt jede Person selbst; Profil-Einwilligungen nur der Owner", async () => {
    // Der Owner-Eintrag gilt nicht für das Mitglied: M muss selbst bestätigen.
    await db
      .delete(schema.consents)
      .where(and(eq(schema.consents.accountId, accO), eq(schema.consents.grantedByUserId, M)));
    const r = await call(M, "GET", "/profiles");
    expect(r.status).toBe(422);
    expect(((await r.json()) as { requiredConsents: string[] }).requiredConsents.sort()).toEqual([
      "privacy",
      "terms",
    ]);
    // Der Owner (bestehende Einträge) wird nicht erneut gefragt.
    expect((await call(O, "GET", "/profiles")).status).toBe(200);
    // Mitglied darf den Status lesen und terms/privacy für sich erteilen.
    const cur = (await (await call(M, "GET", "/account/consents/current")).json()) as {
      items: { kind: string; granted: boolean }[];
    };
    expect(cur.items.find((i) => i.kind === "terms")?.granted).toBe(false);
    for (const kind of ["terms", "privacy"])
      expect(
        (await call(M, "POST", "/account/consents", { kind, version: "1", granted: true })).status,
      ).toBe(201);
    expect((await call(M, "GET", "/profiles")).status).toBe(200);
    // Widerruf der Rechtstexte und Profil-Einwilligungen bleiben tabu.
    expect(
      (await call(M, "POST", "/account/consents", { kind: "terms", version: "1", granted: false }))
        .status,
    ).toBe(422);
    expect(
      (
        await call(M, "POST", "/account/consents", {
          kind: "research_use",
          version: "1",
          granted: true,
          profileId: crypto.randomUUID(),
        })
      ).status,
    ).toBe(403);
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

  test("Kontolöschung: Bestätigung, Karenzzeit, Abbruch, Purge nach Ablauf", async () => {
    const [acc] = await db
      .select()
      .from(schema.tenantAccount)
      .where(eq(schema.tenantAccount.id, accS));
    expect(
      (await call(S, "POST", "/account/deletion", { confirmName: "falsch" }, true)).status,
    ).toBe(400);
    expect(
      (await call(S, "POST", "/account/deletion", { confirmName: acc?.name ?? "" })).status,
    ).toBe(403);
    const r = await call(S, "POST", "/account/deletion", { confirmName: acc?.name ?? "" }, true);
    expect(r.status).toBe(202);
    const d = (await r.json()) as { requestedAt: string; effectiveAt: string };
    expect((Date.parse(d.effectiveAt) - Date.parse(d.requestedAt)) / 86_400_000).toBe(7);
    expect(
      await code(
        await call(S, "POST", "/account/deletion", { confirmName: acc?.name ?? "" }, true),
      ),
    ).toBe("account.deletion_pending");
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
    await call(S, "POST", "/account/deletion", { confirmName: acc?.name ?? "" }, true);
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
