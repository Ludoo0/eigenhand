import { expect, test } from "bun:test";
import { groupByStamp } from "./remote.ts";

test("groupByStamp gruppiert nach Stempel und ignoriert Fremdes", () => {
  const keys = [
    "p/20261128-030000/manifest.json",
    "p/20261128-030000/db.dump.enc",
    "p/20261129-030000/manifest.json",
    "p/other/x",
    "q/20261128-030000/manifest.json",
  ];
  const g = groupByStamp(keys, "p");
  expect([...g.keys()]).toEqual(["20261128-030000", "20261129-030000"]);
  expect(g.get("20261128-030000")).toHaveLength(2);
});
