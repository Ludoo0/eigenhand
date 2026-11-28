import { expect, test } from "bun:test";
import { parseEnv } from "../src/env.ts";
import { ALL_JOBS, JOB } from "../src/jobs.ts";
import { isQueueEnabled, parseQueueList } from "../src/queues.ts";

const sel = (allow: string, exclude: string) => ({
  allow: parseQueueList(allow),
  exclude: parseQueueList(exclude),
});

test("leere Auswahl = alle Queues (Dev)", () => {
  for (const j of ALL_JOBS) expect(isQueueEnabled(j, sel("", ""))).toBe(true);
});

test("worksheet-worker: nur Arbeitsblatt-Queues (Gruppe oder Einzelname)", () => {
  for (const s of [sel("worksheet", ""), sel("worksheet.analyze, worksheet.rectify", "")]) {
    expect(isQueueEnabled(JOB.worksheetAnalyze, s)).toBe(true);
    expect(isQueueEnabled(JOB.worksheetRectify, s)).toBe(true);
    expect(isQueueEnabled(JOB.export, s)).toBe(false);
    expect(isQueueEnabled(JOB.accountInactivity, s)).toBe(false);
  }
});

test("normaler worker: schließt Arbeitsblatt-Queues aus", () => {
  const s = sel("", "worksheet.analyze,worksheet.rectify");
  expect(isQueueEnabled(JOB.worksheetAnalyze, s)).toBe(false);
  expect(isQueueEnabled(JOB.worksheetRectify, s)).toBe(false);
  expect(isQueueEnabled(JOB.export, s)).toBe(true);
  expect(isQueueEnabled(JOB.accountInactivity, s)).toBe(true);
});

test("Ausschluss gewinnt vor Allow-List; ähnliche Namen passen nicht", () => {
  expect(isQueueEnabled("worksheet.analyze", sel("worksheet", "worksheet.analyze"))).toBe(false);
  expect(isQueueEnabled("worksheets", sel("worksheet", ""))).toBe(false);
});

test("Env: WORKSHEET_CONCURRENCY Standard 1, höchstens 2; SMTP nicht nötig", () => {
  const base = { DATA_MASTER_KEY: Buffer.alloc(32, 1).toString("base64"), SMTP_HOST: "" };
  expect(parseEnv(base).WORKSHEET_CONCURRENCY).toBe(1);
  expect(parseEnv({ ...base, WORKSHEET_CONCURRENCY: "2" }).WORKSHEET_CONCURRENCY).toBe(2);
  expect(() => parseEnv({ ...base, WORKSHEET_CONCURRENCY: "3" })).toThrow();
});
