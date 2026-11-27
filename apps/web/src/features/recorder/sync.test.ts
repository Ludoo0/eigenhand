import { expect, test } from "bun:test";
import { SaveQueue } from "./sync.ts";

test("retries after failure and keeps latest value", async () => {
  const saved: string[] = [];
  let fail = true;
  const q = new SaveQueue({
    retryDelayMs: 1_000_000,
    save: async (k, v) => {
      if (fail) throw new Error("offline");
      saved.push(`${k}:${v ? v.length : "null"}`);
    },
  });
  q.enqueue("a", []);
  q.enqueue("a", null);
  expect(await q.flush()).toBe(false);
  fail = false;
  expect(await q.flush()).toBe(true);
  expect(saved).toEqual(["a:null"]);
  q.dispose();
});
