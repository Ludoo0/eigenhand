import { expect, test } from "bun:test";
import { nextRun } from "./daemon.ts";

test("nextRun: heute, wenn die Uhrzeit noch bevorsteht", () => {
  const now = new Date(2026, 10, 28, 1, 0, 0);
  expect(nextRun(now, "03:00").getTime()).toBe(new Date(2026, 10, 28, 3, 0, 0).getTime());
});

test("nextRun: morgen, wenn die Uhrzeit vorbei ist (auch exakt jetzt)", () => {
  const now = new Date(2026, 10, 28, 3, 0, 0);
  expect(nextRun(now, "03:00").getTime()).toBe(new Date(2026, 10, 29, 3, 0, 0).getTime());
});

test("nextRun: ungültige Eingabe", () => {
  expect(() => nextRun(new Date(), "25:00")).toThrow();
  expect(() => nextRun(new Date(), "abc")).toThrow();
});
