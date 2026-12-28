import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { eq, inArray } from "drizzle-orm";
import { createApp } from "../src/app.ts";
import { newId } from "../src/db/ids.ts";
import { createDb, schema } from "../src/db/index.ts";
import type { Deps, SessionUser } from "../src/deps.ts";
import { REFRESH_TTL_MS, REUSE_GRACE_MS } from "../src/oauth/tokens.ts";
import { createMemoryQueue } from "../src/queue.ts";
import { provisionAccount, sha256Hex } from "../src/services/accounts.ts";
import { cleanupExpiredTokens } from "../src/services/retention.ts";
import { createMemoryStorage } from "../src/storage.ts";
import { grantLegal, testCrypto } from "./helpers.ts";

const url = process.env.DATABASE_URL;
const REDIRECT = "http://localhost:33418/callback";
const { mcpConnections, mcpTokens, user } = schema;

test("ohne Konfiguration gibt es weder MCP noch OAuth", async () => {
  const app = createApp({ db: undefined as never } as unknown as Deps);
  for (const [m, p] of [
    ["POST", "/mcp"],
    ["GET", "/.well-known/oauth-authorization-server"],
    ["GET", "/api/oauth/authorize"],
    ["POST", "/api/oauth/token"],
  ] as const)
    expect((await app.request(p, { method: m })).status, p).toBe(404);
});

describe.skipIf(!url)("MCP-Server mit OAuth (ADR-0026)", () => {
  const db = createDb(url ?? "");
  const tag = crypto.randomUUID().slice(0, 8);
  const mk = (n: string): SessionUser => ({
    userId: `mcp-${n}-${tag}`,
    email: `mcp-${n}-${tag}@mcp.test`,
    name: n,
    sessionId: `s-${n}-${tag}`,
    authenticatedAt: new Date(),
  });
  const A = mk("a");
  const B = mk("b");
  const ADMIN = mk("admin");
  const people = [A, B, ADMIN];
  const accounts = new Map<string, string>();
  const profiles = new Map<string, string>();
  const appUrl = new URL("https://eigenhand.test/");
  const app = createApp({
    db,
    storage: createMemoryStorage(),
    dataCrypto: testCrypto(db),
    queue: createMemoryQueue(),
    // Test-Sitzung: der Cookie enthält den Kurznamen
    getSession: async (h) => people.find((p) => h.get("cookie") === `u=${p.name}`) ?? null,
    sendMail: async () => {},
    config: { rateLimitEnabled: false, adminEmails: [ADMIN.email] },
    mcp: { appUrl, secret: "test-secret-test-secret" },
  });

  beforeAll(async () => {
    for (const p of people) {
      await db.insert(user).values({ id: p.userId, name: p.name, email: p.email });
      const { accountId } = await provisionAccount(db, {
        id: p.userId,
        email: p.email,
        name: p.name,
      });
      accounts.set(p.name, accountId);
      await grantLegal(db, accountId, p.userId);
      const id = newId();
      profiles.set(p.name, id);
      await db.insert(schema.profiles).values({
        id,
        accountId,
        displayName: `Profil ${p.name}`,
        defaultPaper: { kind: "ruled", lineatur: "adult", marginMm: 0 },
        renderParams: { neatness: 0.7, sizeScale: 1, slantDeg: 0 } as never,
      });
    }
  });

  afterAll(async () => {
    await db.delete(schema.auditLog).where(
      inArray(
        schema.auditLog.actorUserId,
        people.map((p) => p.userId),
      ),
    );
    await db
      .delete(schema.tenantAccount)
      .where(inArray(schema.tenantAccount.id, [...accounts.values()]));
    await db.delete(user).where(
      inArray(
        user.id,
        people.map((p) => p.userId),
      ),
    );
    await db.close();
  });

  // ---- Hilfen

  type Json = Record<string, unknown>;
  const pkce = () => {
    const verifier = randomBytes(32).toString("base64url");
    return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
  };
  const register = async (over: Json = {}) => {
    const res = await app.request("/api/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Claude Code", redirect_uris: [REDIRECT], ...over }),
    });
    return { status: res.status, body: (await res.json()) as Json };
  };
  const newClient = async () => (await register()).body.client_id as string;
  const authorize = (q: Record<string, string>) =>
    app.request(`/api/oauth/authorize?${new URLSearchParams(q)}`);
  const form = (path: string, body: Record<string, string>) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
    });
  const asUser = (p: SessionUser, method: string, path: string, body?: unknown) =>
    app.request(`/api/v1${path}`, {
      method,
      headers: { cookie: `u=${p.name}`, "content-type": "application/json" },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  /** Bis zur Freigabe: liefert Code und Prüfwert. */
  const getCode = async (
    p: SessionUser,
    opts: { clientId?: string; scope?: "read" | "write"; ask?: string } = {},
  ) => {
    const clientId = opts.clientId ?? (await newClient());
    const { verifier, challenge } = pkce();
    const res = await authorize({
      client_id: clientId,
      response_type: "code",
      redirect_uri: REDIRECT,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "st-1",
      resource: "https://eigenhand.test/mcp",
      ...(opts.ask && { scope: opts.ask }),
    });
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location") ?? "");
    expect(loc.origin + loc.pathname).toBe("https://eigenhand.test/connect");
    const request = loc.searchParams.get("request") ?? "";
    const dec = await asUser(p, "POST", "/me/mcp/decision", {
      request,
      allow: true,
      scope: opts.scope ?? "write",
    });
    expect(dec.status).toBe(200);
    const back = new URL(((await dec.json()) as { redirectTo: string }).redirectTo);
    expect(back.searchParams.get("state")).toBe("st-1");
    return { clientId, verifier, request, code: back.searchParams.get("code") ?? "" };
  };
  type Tokens = { access_token: string; refresh_token: string; scope: string };
  const connect = async (p: SessionUser, opts: Parameters<typeof getCode>[1] = {}) => {
    const g = await getCode(p, opts);
    const res = await form("/api/oauth/token", {
      grant_type: "authorization_code",
      client_id: g.clientId,
      code: g.code,
      code_verifier: g.verifier,
      redirect_uri: REDIRECT,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    return { clientId: g.clientId, ...((await res.json()) as Tokens) };
  };
  const refresh = (clientId: string, token: string) =>
    form("/api/oauth/token", {
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: token,
    });
  const rpc = (token: string | null, method: string, params: Json = {}, headers = {}) =>
    app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(token && { authorization: `Bearer ${token}` }),
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  const tool = async (token: string, name: string, args: Json = {}) => {
    const res = await rpc(token, "tools/call", { name, arguments: args });
    expect(res.status).toBe(200);
    const { result } = (await res.json()) as {
      result: { isError?: boolean; content: { text: string }[] };
    };
    const text = result.content[0]?.text ?? "";
    return {
      error: result.isError === true,
      text,
      data: (result.isError || !/^[[{]/.test(text) ? null : JSON.parse(text)) as any,
    };
  };
  const errorOf = async (r: Response) => ((await r.json()) as { error: string }).error;

  // ---- OAuth

  test("401 verweist auf die Metadaten, diese auf die Endpunkte", async () => {
    const res = await rpc(null, "tools/list");
    expect(res.status).toBe(401);
    const meta = "https://eigenhand.test/.well-known/oauth-protected-resource/mcp";
    expect(res.headers.get("www-authenticate")).toBe(`Bearer resource_metadata="${meta}"`);
    const prm = (await (await app.request(new URL(meta).pathname)).json()) as Json;
    expect(prm.resource).toBe("https://eigenhand.test/mcp");
    expect(prm.authorization_servers).toEqual(["https://eigenhand.test/"]);
    const as = await app.request("/.well-known/oauth-authorization-server");
    expect(as.headers.get("access-control-allow-origin")).toBe("*");
    const m = (await as.json()) as Json;
    expect(m.token_endpoint).toBe("https://eigenhand.test/api/oauth/token");
    expect(m.code_challenge_methods_supported).toEqual(["S256"]);
  });

  test("Registrierung lehnt gefährliche Rücksprungadressen ab", async () => {
    expect((await register()).status).toBe(201);
    for (const uri of ["http://evil.test/cb", "javascript:alert(1)", "https://a.test/#f"])
      expect((await register({ redirect_uris: [uri] })).status, uri).toBe(400);
    expect((await register({ redirect_uris: [] })).status).toBe(400);
  });

  test("Autorisierung: unbekannter Client oder fremde Adresse nie mit Weiterleitung", async () => {
    const { challenge } = pkce();
    const base = {
      response_type: "code",
      code_challenge: challenge,
      code_challenge_method: "S256",
    };
    const forged = await authorize({ ...base, client_id: "x.y", redirect_uri: REDIRECT });
    expect(forged.status).toBe(400);
    const clientId = await newClient();
    const evil = await authorize({
      ...base,
      client_id: clientId,
      redirect_uri: "https://evil.test/cb",
    });
    expect(evil.status).toBe(400);
    expect(evil.headers.get("location")).toBeNull();
    // Fehler in den übrigen Parametern gehen an die geprüfte Adresse zurück
    for (const [over, error] of [
      [{ code_challenge_method: "plain" }, "invalid_request"],
      [{ code_challenge: "kurz" }, "invalid_request"],
      [{ scope: "admin" }, "invalid_scope"],
      [{ resource: "https://other.test/mcp" }, "invalid_target"],
    ] as const) {
      const r = await authorize({
        ...base,
        client_id: clientId,
        redirect_uri: REDIRECT,
        state: "z",
        ...over,
      });
      expect(r.status).toBe(302);
      const loc = new URL(r.headers.get("location") ?? "");
      expect(loc.origin).toBe("http://localhost:33418");
      expect(loc.searchParams.get("error")).toBe(error);
      expect(loc.searchParams.get("state")).toBe("z");
    }
  });

  test("Freigabeseite: Angaben, Ablehnung, nur mit Sitzung, gefälschte Anfrage", async () => {
    const { request } = await getCode(A);
    const q = `/me/mcp/request?request=${encodeURIComponent(request)}`;
    expect(await (await asUser(A, "GET", q)).json()).toEqual({
      clientName: "Claude Code",
      scope: "write",
      redirectTarget: "localhost:33418",
    });
    const no = await asUser(A, "POST", "/me/mcp/decision", { request, allow: false });
    const back = new URL(((await no.json()) as { redirectTo: string }).redirectTo);
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("code")).toBeNull();
    const { access_token } = await connect(A);
    const viaToken = await app.request("/api/v1/me/mcp/decision", {
      method: "POST",
      headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" },
      body: JSON.stringify({ request, allow: true }),
    });
    expect(viaToken.status).toBe(401);
    const bad = await asUser(A, "POST", "/me/mcp/decision", { request: "a.b", allow: true });
    expect(bad.status).toBe(400);
  });

  test("Code: falsches PKCE, fremder Client, falsche Adresse, nur einmal", async () => {
    const g = await getCode(A);
    const redeem = (over: Record<string, string>) =>
      form("/api/oauth/token", {
        grant_type: "authorization_code",
        client_id: g.clientId,
        code: g.code,
        code_verifier: g.verifier,
        redirect_uri: REDIRECT,
        ...over,
      });
    const attempts: Record<string, string>[] = [
      { code_verifier: pkce().verifier },
      { client_id: await newClient() },
      { redirect_uri: "http://localhost:1/callback" },
      { code: "falsch" },
    ];
    for (const over of attempts) {
      const r = await redeem(over);
      expect(r.status).toBe(400);
      expect(await errorOf(r)).toBe("invalid_grant");
    }
    expect((await redeem({})).status).toBe(200);
    expect(await errorOf(await redeem({}))).toBe("invalid_grant");
    const other = await form("/api/oauth/token", {
      grant_type: "client_credentials",
      client_id: g.clientId,
    });
    expect(await errorOf(other)).toBe("unsupported_grant_type");
  });

  test("Tokens: nur Hashes in der DB, Rotation, Wiederverwendung beendet die Verbindung", async () => {
    const t = await connect(A);
    const [row] = await db
      .select()
      .from(mcpTokens)
      .where(eq(mcpTokens.tokenHash, sha256Hex(t.refresh_token)));
    expect(row?.kind).toBe("refresh");
    expect(JSON.stringify(row)).not.toContain(t.refresh_token);

    expect((await refresh(await newClient(), t.refresh_token)).status).toBe(400);
    expect((await refresh(t.clientId, t.access_token)).status).toBe(400);
    const r1 = (await (await refresh(t.clientId, t.refresh_token)).json()) as Tokens;
    expect(r1.refresh_token).not.toBe(t.refresh_token);
    expect((await rpc(r1.access_token, "tools/list")).status).toBe(200);
    // kurz danach noch erlaubt (parallele Sitzungen) …
    expect((await refresh(t.clientId, t.refresh_token)).status).toBe(200);
    // … später nicht mehr: Verdacht auf Diebstahl, alles endet
    await db
      .update(mcpTokens)
      .set({ usedAt: new Date(Date.now() - REUSE_GRACE_MS - 1000) })
      .where(eq(mcpTokens.tokenHash, sha256Hex(t.refresh_token)));
    expect((await refresh(t.clientId, t.refresh_token)).status).toBe(400);
    expect((await rpc(r1.access_token, "tools/list")).status).toBe(401);
    expect((await refresh(t.clientId, r1.refresh_token)).status).toBe(400);
  });

  test("Refresh-Token taugt nicht für /mcp, abgelaufenes Zugriffs-Token auch nicht", async () => {
    const t = await connect(A);
    expect((await rpc(t.refresh_token, "tools/list")).status).toBe(401);
    await db
      .update(mcpTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(mcpTokens.tokenHash, sha256Hex(t.access_token)));
    const res = await rpc(t.access_token, "tools/list");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain('error="invalid_token"');
  });

  test("Widerruf beendet die Verbindung, nur für den eigenen Client", async () => {
    const t = await connect(A);
    const revoke = (client_id: string) =>
      form("/api/oauth/revoke", { client_id, token: t.refresh_token });
    expect((await revoke(await newClient())).status).toBe(200);
    expect((await rpc(t.access_token, "tools/list")).status).toBe(200);
    expect((await revoke(t.clientId)).status).toBe(200);
    expect((await rpc(t.access_token, "tools/list")).status).toBe(401);
  });

  test("Liste und Trennen: nur eigene Verbindungen; derselbe Client ersetzt die alte", async () => {
    await db.delete(mcpConnections).where(eq(mcpConnections.userId, A.userId));
    const first = await connect(A);
    const second = await connect(A, { clientId: first.clientId, scope: "read" });
    expect((await rpc(first.access_token, "tools/list")).status).toBe(401);
    await rpc(second.access_token, "tools/list");
    const list = async (p: SessionUser) =>
      ((await (await asUser(p, "GET", "/me/mcp/connections")).json()) as { items: Json[] }).items;
    const mine = await list(A);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ name: "Claude Code", scope: "read" });
    expect(mine[0]?.lastUsedAt).toBeTruthy();
    expect(await list(B)).toHaveLength(0);
    const path = `/me/mcp/connections/${mine[0]?.id}`;
    expect((await asUser(B, "DELETE", path)).status).toBe(404);
    expect((await asUser(A, "DELETE", path)).status).toBe(204);
    expect((await rpc(second.access_token, "tools/list")).status).toBe(401);
  });

  // ---- MCP

  test("Origin, Methoden, Session-Cookie allein genügt nicht", async () => {
    const { access_token: t } = await connect(A);
    expect((await rpc(t, "tools/list", {}, { origin: "https://evil.test" })).status).toBe(403);
    expect((await rpc(t, "tools/list", {}, { origin: "https://eigenhand.test" })).status).toBe(200);
    expect((await rpc(null, "tools/list", {}, { cookie: "u=a" })).status).toBe(401);
    for (const method of ["GET", "DELETE"])
      expect((await app.request("/mcp", { method })).status).toBe(405);
  });

  test("Nur lesen: Schreib-Werkzeuge gibt es nicht, auch nicht über mehr angefragte Rechte", async () => {
    const names = async (t: string) =>
      (
        (await (await rpc(t, "tools/list")).json()) as { result: { tools: { name: string }[] } }
      ).result.tools
        .map((x) => x.name)
        .sort();
    const reading = ["get_document", "get_notation_help", "list_documents", "list_profiles"];
    const ro = await connect(A, { scope: "read" });
    expect(ro.scope).toBe("read");
    expect(await names(ro.access_token)).toEqual(reading);
    const call = await tool(ro.access_token, "create_document", { title: "x", text: "y" });
    expect(call.error).toBe(true);
    // Der Assistent fragt nur Lesen an, die Seite schickt Schreiben: es bleibt bei Lesen
    const asked = await connect(A, { ask: "read", scope: "write" });
    expect(asked.scope).toBe("read");
    const rw = await connect(A);
    expect(await names(rw.access_token)).toEqual(
      [...reading, "create_document", "update_document"].sort(),
    );
  });

  test("anlegen, lesen, ändern, Revisionskonflikt, Warnungen", async () => {
    const { access_token: t } = await connect(A);
    const profs = (await tool(t, "list_profiles")).data;
    expect(profs).toEqual([
      { id: profiles.get("a"), name: "Profil a", defaultPaper: "ruled", ready: false },
    ]);
    const made = (await tool(t, "create_document", { title: "Lernzettel", text: "# Hallo\n3/4" }))
      .data;
    expect(made.url).toBe(`https://eigenhand.test/documents/${made.id}`);
    expect(made.warnings).toBeUndefined();
    const read = (await tool(t, "get_document", { id: made.id })).data;
    expect(read).toMatchObject({ title: "Lernzettel", text: "# Hallo\n3/4", kind: "text" });
    // dieselben Daten sieht die App
    const rest = (await (await asUser(A, "GET", `/documents/${made.id}`)).json()) as Json;
    expect(rest).toMatchObject({ source: "# Hallo\n3/4", profileId: profiles.get("a") });
    expect(rest.pages).toMatchObject([{ background: { paper: { kind: "ruled" } } }]);

    const upd = await tool(t, "update_document", {
      id: made.id,
      revision: read.revision,
      text: "$\\begin{matrix}$",
    });
    expect(upd.data.revision).toBe(read.revision + 1);
    expect(upd.data.title).toBe("Lernzettel");
    expect(upd.data.warnings.length).toBeGreaterThan(0);
    const stale = await tool(t, "update_document", {
      id: made.id,
      revision: read.revision,
      text: "alt",
    });
    expect(stale.error).toBe(true);
    expect(stale.text).toContain("get_document");
    const after = (await tool(t, "get_document", { id: made.id })).data;
    expect(after.text).toBe("$\\begin{matrix}$");
    expect((await tool(t, "update_document", { id: made.id, revision: 1 })).error).toBe(true);

    const squared = (
      await tool(t, "create_document", { title: "Karo", text: "1", paper: "squared" })
    ).data;
    const page = (await tool(t, "list_documents", { limit: 1 })).data;
    expect(page.items[0].id).toBe(squared.id);
    expect(page.items[0].text).toBeUndefined();
    const next = (await tool(t, "list_documents", { limit: 1, cursor: page.nextCursor })).data;
    expect(next.items[0].id).toBe(made.id);
    expect((await tool(t, "get_notation_help")).text).toContain("rechnen");
  });

  test("mehrere Profile: Auswahl nötig; Arbeitsblatt-Text nicht änderbar", async () => {
    const { access_token: t } = await connect(ADMIN);
    const accountId = accounts.get("admin") ?? "";
    const second = newId();
    await db.insert(schema.profiles).values({
      id: second,
      accountId,
      displayName: "Zweites",
      defaultPaper: { kind: "blank" },
      renderParams: { neatness: 0.7, sizeScale: 1, slantDeg: 0 } as never,
    });
    const ask = await tool(t, "create_document", { title: "x", text: "y" });
    expect(ask.error).toBe(true);
    expect(ask.text).toContain(second);
    const d = (await tool(t, "create_document", { title: "x", text: "y", profileId: second })).data;
    await db
      .update(schema.pages)
      .set({ background: { kind: "worksheet", worksheetId: newId(), pageIndex: 0 } })
      .where(eq(schema.pages.documentId, d.id));
    const ws = (await tool(t, "get_document", { id: d.id })).data;
    expect(ws).toMatchObject({ kind: "worksheet", url: expect.stringContaining("/worksheet") });
    const args = { id: d.id, revision: ws.revision };
    expect((await tool(t, "update_document", { ...args, text: "z" })).error).toBe(true);
    expect((await tool(t, "update_document", { ...args, title: "Neu" })).data.title).toBe("Neu");
  });

  test("Kontotrennung: fremde Dokumente und Profile gibt es nicht", async () => {
    const a = await connect(A);
    const b = await connect(B);
    const doc = (await tool(a.access_token, "create_document", { title: "geheim", text: "x" }))
      .data;
    expect((await tool(b.access_token, "get_document", { id: doc.id })).error).toBe(true);
    const steal = { id: doc.id, revision: doc.revision, text: "weg" };
    expect((await tool(b.access_token, "update_document", steal)).error).toBe(true);
    const items = (await tool(b.access_token, "list_documents")).data.items as { id: string }[];
    expect(items.some((d) => d.id === doc.id)).toBe(false);
    const foreign = { title: "x", text: "y", profileId: profiles.get("a") };
    expect((await tool(b.access_token, "create_document", foreign)).error).toBe(true);
    expect((await tool(a.access_token, "get_document", { id: doc.id })).data.text).toBe("x");
  });

  test("fehlende Einwilligung und deaktiviertes Konto sperren den Zugriff", async () => {
    const { access_token: t } = await connect(B);
    const accountId = accounts.get("b") ?? "";
    await db.delete(schema.consents).where(eq(schema.consents.accountId, accountId));
    expect((await rpc(t, "tools/list")).status).toBe(422);
    await grantLegal(db, accountId, B.userId);
    expect((await rpc(t, "tools/list")).status).toBe(200);
    const set = (disabledAt: Date | null) =>
      db
        .update(schema.tenantAccount)
        .set({ disabledAt })
        .where(eq(schema.tenantAccount.id, accountId));
    await set(new Date());
    expect((await rpc(t, "tools/list")).status).toBe(403);
    await set(null);
  });

  test("Admin: Sperren und Abmelden trennen auch Assistenten", async () => {
    const t = await connect(B);
    const post = (p: string, body: Json) =>
      asUser(ADMIN, "POST", `/admin/users/${B.userId}/${p}`, body);
    expect((await post("sign-out", {})).status).toBe(204);
    expect((await rpc(t.access_token, "tools/list")).status).toBe(401);
    const u = await connect(B);
    // Gesperrt gilt schon über das Nutzerfeld, unabhängig vom Löschen der Verbindung
    await db.update(user).set({ disabledAt: new Date() }).where(eq(user.id, B.userId));
    expect((await rpc(u.access_token, "tools/list")).status).toBe(401);
    expect((await refresh(u.clientId, u.refresh_token)).status).toBe(400);
    expect((await post("disable", {})).status).toBe(204);
    expect(
      await db.select().from(mcpConnections).where(eq(mcpConnections.userId, B.userId)),
    ).toHaveLength(0);
    expect((await post("enable", {})).status).toBe(204);
  });

  test("Löschantrag (selbst und durch Admin), Abmelden und Sperren verwerfen Verbindung und offenen Code", async () => {
    const accountId = accounts.get("b") ?? "";
    const confirmEmail = B.email;
    const admin = (p: string, body: Json) =>
      asUser(ADMIN, "POST", `/admin/users/${B.userId}/${p}`, body);
    const ways: [string, () => Response | Promise<Response>, number][] = [
      ["selbst", () => asUser(B, "POST", "/account/deletion", { confirmEmail }), 202],
      ["Admin-Löschung", () => admin("deletion", { confirmEmail }), 202],
      ["Abmelden", () => admin("sign-out", {}), 204],
      ["Sperren", () => admin("disable", {}), 204],
    ];
    // Der offene Code einer anderen Person bleibt gültig
    const other = await getCode(A);
    const redeem = (g: Awaited<ReturnType<typeof getCode>>) =>
      form("/api/oauth/token", {
        grant_type: "authorization_code",
        client_id: g.clientId,
        code: g.code,
        code_verifier: g.verifier,
        redirect_uri: REDIRECT,
      });
    for (const [name, act, status] of ways) {
      const t = await connect(B);
      const open = await getCode(B);
      expect((await rpc(t.access_token, "tools/list")).status, name).toBe(200);
      expect((await act()).status, name).toBe(status);
      // Zustand zurücksetzen: es zählt, was gelöscht wurde, nicht eine Sperre
      await db
        .update(schema.tenantAccount)
        .set({ deletionRequestedAt: null })
        .where(eq(schema.tenantAccount.id, accountId));
      await db.update(user).set({ disabledAt: null }).where(eq(user.id, B.userId));
      expect((await rpc(t.access_token, "tools/list")).status, name).toBe(401);
      expect((await refresh(t.clientId, t.refresh_token)).status, name).toBe(400);
      expect(await errorOf(await redeem(open)), name).toBe("invalid_grant");
    }
    expect((await redeem(other)).status).toBe(200);
  });

  test("Verbinden und Trennen stehen mit Konto im Audit-Log (Datenexport)", async () => {
    const accountId = accounts.get("a") ?? "";
    await db.delete(schema.auditLog).where(eq(schema.auditLog.accountId, accountId));
    await db.delete(mcpConnections).where(eq(mcpConnections.userId, A.userId));
    await connect(A);
    const [conn] = await db
      .select()
      .from(mcpConnections)
      .where(eq(mcpConnections.userId, A.userId));
    await asUser(A, "DELETE", `/me/mcp/connections/${conn?.id}`);
    const rows = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.accountId, accountId));
    expect(rows.map((r) => r.action).sort()).toEqual(["mcp.connected", "mcp.disconnected"]);
  });

  test("Aufräumen löscht abgelaufene Tokens und tote Verbindungen", async () => {
    const t = await connect(B);
    const own = () => db.select().from(mcpConnections).where(eq(mcpConnections.userId, B.userId));
    await cleanupExpiredTokens(db);
    expect(await own()).toHaveLength(1);
    await db
      .update(mcpTokens)
      .set({ expiresAt: new Date(Date.now() - REFRESH_TTL_MS) })
      .where(eq(mcpTokens.connectionId, (await own())[0]?.id ?? ""));
    const n = await cleanupExpiredTokens(db);
    expect(n.mcpTokens).toBeGreaterThanOrEqual(2);
    expect(await own()).toHaveLength(0);
    expect((await refresh(t.clientId, t.refresh_token)).status).toBe(400);
  });

  test("über echtes HTTP: SDK-Client, Antworten ohne Content-Length", async () => {
    const { access_token } = await connect(A);
    const srv = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: app.fetch });
    try {
      const base = `http://127.0.0.1:${srv.port}`;
      const lengths: (string | null)[] = [];
      const client = new Client({ name: "test", version: "0" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
          requestInit: { headers: { authorization: `Bearer ${access_token}` } },
          fetch: async (u, i) => {
            const r = await fetch(u, i);
            if (r.body && r.status !== 202) lengths.push(r.headers.get("content-length"));
            return r;
          },
        }),
      );
      expect(client.getInstructions()).toContain("get_notation_help");
      expect((await client.listTools()).tools).toHaveLength(6);
      const r = await client.callTool({ name: "list_profiles", arguments: {} });
      expect(r.isError).toBeFalsy();
      await client.close();
      for (const p of ["/.well-known/oauth-authorization-server", "/api/oauth/token"]) {
        const res = await fetch(base + p, { method: p.startsWith("/api") ? "POST" : "GET" });
        await res.text();
        lengths.push(res.headers.get("content-length"));
      }
      expect(lengths.length).toBeGreaterThan(4);
      expect(lengths.every((l) => l === null)).toBe(true);
    } finally {
      await srv.stop(true);
    }
  });
});
