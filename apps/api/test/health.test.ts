import { describe, expect, test } from "bun:test";
import { createApp } from "../src/app.ts";

describe("app", () => {
  const app = createApp();

  test("GET /healthz", async () => {
    const res = await app.request("/healthz");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(res.headers.get("x-request-id")).toBeTruthy();
  });

  test("404 als Problem JSON mit Request-ID", async () => {
    const res = await app.request("/gibt-es-nicht");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    const id = res.headers.get("x-request-id");
    expect(id).toBeTruthy();
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.type).toBe("https://gng.invalid/problems/not_found");
    expect(body.status).toBe(404);
    expect(body.code).toBe("not_found");
    expect(body.instance).toBe(id!);
  });
});
