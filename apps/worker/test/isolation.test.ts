import { describe, expect, test } from "bun:test";
import { assertIsolated, ISOLATION_ERROR, requireIsolation } from "../src/isolation.ts";

const probes = (dns: boolean, tcp: boolean) => ({
  dns: async () => dns,
  tcp: async () => tcp,
});

describe("Sandbox-Isolation", () => {
  test("nichts erreichbar: kein Fehler", async () => {
    await assertIsolated(probes(false, false));
  });
  test("DNS erreichbar: Abbruch", async () => {
    await expect(assertIsolated(probes(true, false))).rejects.toThrow(ISOLATION_ERROR);
  });
  test("nur TCP erreichbar (DNS-loses Netz): Abbruch", async () => {
    await expect(assertIsolated(probes(false, true))).rejects.toThrow("reach the internet");
  });
  test("Standardwerte", () => {
    const prod = { NODE_ENV: "production" };
    expect(requireIsolation(prod, ["worksheet"])).toBe(true);
    expect(requireIsolation(prod, [])).toBe(false);
    expect(requireIsolation(prod, ["worksheet", "export"])).toBe(false);
    expect(requireIsolation({}, ["worksheet"])).toBe(false);
    expect(requireIsolation({ ...prod, SANDBOX_REQUIRE_ISOLATION: "false" }, ["worksheet"])).toBe(
      false,
    );
    expect(requireIsolation({ SANDBOX_REQUIRE_ISOLATION: "true" }, [])).toBe(true);
  });
});
