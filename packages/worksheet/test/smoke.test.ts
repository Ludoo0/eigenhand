import { expect, test } from "bun:test";
import { suggestFields } from "../src/index.ts";

test("worksheet: Platzhalter ist exportiert", () => {
  expect(typeof suggestFields).toBe("function");
});
