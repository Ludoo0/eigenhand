import { expect, test } from "bun:test";
import { analyzePage, normalizePdf, sniffType } from "../src/index.ts";

test("worksheet: öffentliche API ist exportiert", () => {
  expect(typeof analyzePage).toBe("function");
  expect(typeof normalizePdf).toBe("function");
  expect(typeof sniffType).toBe("function");
});
