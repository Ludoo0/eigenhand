import { expect, test } from "bun:test";
import { readBuildMarker } from "./building";

const store = (value: string | null) => {
  let v = value;
  return {
    getItem: () => v,
    removeItem: () => {
      v = null;
    },
  };
};

test("frischer Merker wird gelesen", () => {
  const s = store(JSON.stringify({ jobId: "j", ts: 1000 }));
  expect(readBuildMarker("p", s, 2000)).toEqual({ jobId: "j", ts: 1000 });
});
test("alter oder kaputter Merker wird verworfen", () => {
  expect(
    readBuildMarker("p", store(JSON.stringify({ jobId: "j", ts: 0 })), 11 * 60_000),
  ).toBeNull();
  expect(readBuildMarker("p", store("{kaputt"), 5)).toBeNull();
  expect(readBuildMarker("p", store(null), 5)).toBeNull();
});
