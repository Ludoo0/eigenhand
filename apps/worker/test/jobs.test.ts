import { expect, test } from "bun:test";
import { ALL_JOBS } from "../src/jobs.ts";

test("Job-Namen sind eindeutig", () => {
  expect(new Set(ALL_JOBS).size).toBe(ALL_JOBS.length);
});
