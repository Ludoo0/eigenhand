import { afterEach, describe, expect, test } from "bun:test";
import { ApiError, api, errorMessage, isRevisionConflict, isUnauthenticated } from "./api";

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
