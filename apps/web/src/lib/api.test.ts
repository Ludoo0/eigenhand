import { afterEach, describe, expect, test } from "bun:test";
import {
  ApiError,
  api,
  errorMessage,
  isRevisionConflict,
  isUnauthenticated,
  toProblem,
} from "./api";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const mock = (status: number, body: unknown) => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
};

describe("api", () => {
  test("liefert JSON", async () => {
    mock(200, { ok: 1 });
    expect(await api("/x")).toEqual({ ok: 1 });
  });
  test("ProblemDetails wird zu ApiError", async () => {
    mock(409, {
      type: "https://gng.invalid/problems/document.revision_conflict",
      title: "Konflikt",
      status: 409,
      code: "document.revision_conflict",
    });
    const err = await api("/x").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(isRevisionConflict(err)).toBe(true);
    expect(err.code).toBe("document.revision_conflict");
  });
  test("401 gilt als nicht angemeldet", async () => {
    mock(401, { nope: true });
    const err = await api("/x").catch((e) => e);
    expect(isUnauthenticated(err)).toBe(true);
    expect(err.problem).toBeNull();
  });
  test("Netzwerkfehler hat Status 0 und Klartext", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError("fail");
    }) as unknown as typeof fetch;
    const err = await api("/x").catch((e) => e);
    expect(err.status).toBe(0);
    expect(errorMessage(err)).toContain("Verbindung");
  });
});

describe("toProblem / better-auth-Fehlerform", () => {
  test("Problem+JSON bleibt unverändert", () => {
    const p = toProblem({ code: "x.y", title: "T", detail: "D" }, 409);
    expect(p).toEqual({ status: 409, code: "x.y", title: "T", detail: "D" } as never);
  });
  test("{ code, message } ohne title wird erkannt", () => {
    const p = toProblem({ code: "invitation.code_invalid", message: "Falsch" }, 400);
    expect(p?.code).toBe("invitation.code_invalid");
    expect(p?.title).toBe("Falsch");
    expect(p?.status).toBe(400);
  });
  test("ohne code oder message kein Problem", () => {
    expect(toProblem({ message: "x" }, 400)).toBeNull();
    expect(toProblem({ code: "x" }, 400)).toBeNull();
    expect(toProblem([], 400)).toBeNull();
  });
  test("deutsche Meldungen greifen über api()", async () => {
    mock(400, { code: "invitation.code_invalid", message: "bad code" });
    const e1 = await api("/x").catch((e) => e);
    expect(errorMessage(e1)).toContain("Der Code stimmt nicht");
    mock(400, { code: "invitation.email_mismatch", message: "x" });
    expect(errorMessage(await api("/x").catch((e) => e))).toContain("andere Adresse");
    mock(404, { code: "invitation.invalid", message: "x" });
    expect(errorMessage(await api("/x").catch((e) => e))).toContain("abgelaufen");
    mock(429, { code: "rate_limited", message: "x" });
    expect(errorMessage(await api("/x").catch((e) => e))).toContain("Zu viele Anfragen");
  });
  test("isUnauthenticated bleibt über Status und Code", async () => {
    mock(401, { code: "auth.unauthenticated", message: "x" });
    expect(isUnauthenticated(await api("/x").catch((e) => e))).toBe(true);
    mock(401, null);
    expect(isUnauthenticated(await api("/x").catch((e) => e))).toBe(true);
  });
});
