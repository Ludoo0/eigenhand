import { afterAll, describe, expect, test } from "bun:test";
import { eq, inArray, like } from "drizzle-orm";
import { createAuth, sessionFromAuth } from "../src/auth.ts";
import { newId } from "../src/db/ids.ts";
import { createDb, schema } from "../src/db/index.ts";
import { parseEnv } from "../src/env.ts";
import { sha256Hex } from "../src/services/accounts.ts";
import { currentVersion } from "../src/services/consents.ts";
import { TEST_KEY_B64 } from "./helpers.ts";

const url = process.env.DATABASE_URL;

describe.skipIf(!url)("Einladung ohne Anmeldung (ADR-0024)", () => {
  const db = createDb(url ?? "");
  const tag = crypto.randomUUID().slice(0, 8);
  const mail = (p: string) => `${p}-${tag}@invreg.test`;
  const mails: { to: string; text: string }[] = [];
  const e = parseEnv({ DATA_MASTER_KEY: TEST_KEY_B64, RATE_LIMIT_ENABLED: "false" });
  const auth = createAuth(db, e, async (to, _s, text) => {
    mails.push({ to, text });
  });
  const origin = e.APP_ORIGIN.split(",")[0] ?? "";
  const post = (path: string, body: unknown) =>
    auth.handler(
      new Request(`${e.API_ORIGIN}/api/auth${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify(body),
      }),
    );
  const invite = async (opts: { email?: string; expired?: boolean; accepted?: boolean } = {}) => {
    const token = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
    const id = newId();
    await db.insert(schema.invitations).values({
      id,
      email: opts.email ?? "",
      emailLocked: opts.email !== undefined,
      tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + (opts.expired ? -1000 : 86_400_000)),
      acceptedAt: opts.accepted ? new Date() : null,
    });
    return { token, id };
  };
  const reg = (token: string, email: string, extra: Record<string, unknown> = {}) =>
    post("/invitation/register", {
      token,
      email,
      acceptTerms: true,
      acceptPrivacy: true,
      adult: true,
      ...extra,
    });
  const codeOf = (to: string) => {
    const m = [...mails].reverse().find((x) => x.to === to);
    return /\b(\d{6})\b/.exec(m?.text ?? "")?.[1] ?? "";
  };
  const errCode = async (r: Response) => ((await r.json()) as { code?: string }).code;
  const inv = async (id: string) =>
    (await db.select().from(schema.invitations).where(eq(schema.invitations.id, id)))[0];

  afterAll(async () => {
    const users = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(like(schema.user.email, `%-${tag}@invreg.test`));
    const ids = users.map((u) => u.id);
    if (ids.length) {
      const accs = await db
        .select({ id: schema.accountMembers.accountId })
        .from(schema.accountMembers)
        .where(inArray(schema.accountMembers.userId, ids));
      if (accs.length)
        await db.delete(schema.tenantAccount).where(
          inArray(
            schema.tenantAccount.id,
            accs.map((a) => a.id),
          ),
        );
      await db.delete(schema.auditLog).where(inArray(schema.auditLog.actorUserId, ids));
      await db.delete(schema.user).where(inArray(schema.user.id, ids));
    }
    await db
      .delete(schema.invitations)
      .where(like(schema.invitations.email, `%-${tag}@invreg.test`));
    await db.close();
  });

  test("gebundene Einladung: falsche Adresse, dann Erfolg mit Session, Konto, Einwilligungen", async () => {
    const a = mail("bound");
    const { token, id } = await invite({ email: a });
    const bad = await reg(token, mail("other"));
    expect(bad.status).toBe(400);
    expect(await errCode(bad)).toBe("invitation.email_mismatch");
    const res = await reg(token, a.toUpperCase(), { displayName: "Anna" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    expect(cookie).toContain("session_token");
    const su = await sessionFromAuth(auth, new Headers({ cookie }));
    expect(su?.email).toBe(a);
    expect(su?.viaLoginCode).toBe(false);
    const [u] = await db.select().from(schema.user).where(eq(schema.user.email, a));
    expect(u?.name).toBe("Anna");
    expect(u?.emailVerified).toBe(true);
    const [m] = await db
      .select()
      .from(schema.accountMembers)
      .where(eq(schema.accountMembers.userId, u?.id ?? ""));
    expect(m?.role).toBe("owner");
    const cons = await db
      .select()
      .from(schema.consents)
      .where(eq(schema.consents.accountId, m?.accountId ?? ""));
    expect(cons.map((c) => c.kind).sort()).toEqual(["privacy", "terms"]);
    expect(cons.every((c) => c.granted && c.version === currentVersion(c.kind))).toBe(true);
    expect((await inv(id))?.acceptedAt).not.toBeNull();
    const [al] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.subjectId, id));
    expect((al?.meta as { via?: string })?.via).toBe("form");
    const opts = await auth.handler(
      new Request(`${e.API_ORIGIN}/api/auth/passkey/generate-register-options`, {
        headers: { cookie, origin },
      }),
    );
    expect(opts.status).toBe(200);
    const again = await reg(token, a);
    expect(again.status).toBe(404);
    expect(await errCode(again)).toBe("invitation.invalid");
  });

  test("ungebundener Link: Code per Mail (nur Hash in DB), Fehlversuche, Ersetzen, Erfolg", async () => {
    const a = mail("free");
    const { token, id } = await invite();
    expect((await reg(token, a)).status).toBe(400);
    const r1 = await post("/invitation/email-code", { token, email: a });
    expect(r1.status).toBe(200);
    expect(((await r1.json()) as { expiresAt: string }).expiresAt).toBeTruthy();
    const c1 = codeOf(a);
    expect(c1).toMatch(/^\d{6}$/);
    const row = await inv(id);
    expect(row?.emailCodeHash).toBeTruthy();
    expect(row?.emailCodeHash).not.toContain(c1);
    expect(row?.emailCodeEmail).toBe(a);
    const wrong = c1 === "000000" ? "111111" : "000000";
    const bad = await reg(token, a, { code: wrong });
    expect(bad.status).toBe(400);
    expect(await errCode(bad)).toBe("invitation.code_invalid");
    expect((await inv(id))?.emailCodeAttempts).toBe(1);
    await post("/invitation/email-code", { token, email: a });
    const c2 = codeOf(a);
    expect((await inv(id))?.emailCodeAttempts).toBe(0);
    if (c2 !== c1)
      expect(await errCode(await reg(token, a, { code: c1 }))).toBe("invitation.code_invalid");
    // Code gilt nur für die angeforderte Adresse
    expect(await errCode(await reg(token, mail("else"), { code: c2 }))).toBe(
      "invitation.code_invalid",
    );
    const ok = await reg(token, a, { code: c2 });
    expect(ok.status).toBe(200);
    const [u] = await db.select().from(schema.user).where(eq(schema.user.email, a));
    expect(u?.emailVerified).toBe(true);
    expect(u?.name).toBe(`free-${tag}`);
    const after = await inv(id);
    expect(after?.emailCodeHash).toBeNull();
    expect(after?.email).toBe(a);
    expect(after?.acceptedAt).not.toBeNull();
  });

  test("nach 5 Fehlversuchen ist der Code gesperrt", async () => {
    const a = mail("lock");
    const { token } = await invite();
    await post("/invitation/email-code", { token, email: a });
    const good = codeOf(a);
    const wrong = good === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++)
      expect(await errCode(await reg(token, a, { code: wrong }))).toBe("invitation.code_invalid");
    expect(await errCode(await reg(token, a, { code: good }))).toBe("invitation.code_invalid");
    await post("/invitation/email-code", { token, email: a });
    expect((await reg(token, a, { code: codeOf(a) })).status).toBe(200);
  });

  test("abgelaufen, verbraucht, unbekannt, bestehender Nutzer, gebundene Einladung ohne Code-Weg", async () => {
    const exp = await invite({ email: mail("exp"), expired: true });
    expect((await reg(exp.token, mail("exp"))).status).toBe(404);
    const rExp = await post("/invitation/email-code", { token: exp.token, email: mail("x") });
    expect(rExp.status).toBe(404);
    const used = await invite({ email: mail("used"), accepted: true });
    expect(await errCode(await reg(used.token, mail("used")))).toBe("invitation.invalid");
    expect((await reg("a".repeat(40), mail("nope"))).status).toBe(404);
    const taken = mail("taken");
    await db.insert(schema.user).values({ id: `u-${tag}`, name: "t", email: taken });
    const l = await invite({ email: taken });
    const r = await reg(l.token, taken);
    expect(r.status).toBe(409);
    expect(await errCode(r)).toBe("invitation.already_member");
    const f = await invite();
    expect((await post("/invitation/email-code", { token: f.token, email: taken })).status).toBe(
      409,
    );
    const b = await invite({ email: mail("b2") });
    expect(
      (await post("/invitation/email-code", { token: b.token, email: mail("b2") })).status,
    ).toBe(400);
  });

  test("höchstens 5 Codes je Einladung und Stunde", async () => {
    const a = mail("rate");
    const { token } = await invite();
    for (let i = 0; i < 5; i++)
      expect((await post("/invitation/email-code", { token, email: a })).status).toBe(200);
    expect((await post("/invitation/email-code", { token, email: a })).status).toBe(429);
  });
});
