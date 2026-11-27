import { expect, test } from "bun:test";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "../src/db/schema.ts";

const businessTables = [
  "account_members",
  "invitations",
  "consents",
  "profiles",
  "sample_sessions",
  "sample_cells",
  "glyph_libraries",
  "glyphs",
  "glyph_variants",
  "documents",
  "pages",
  "worksheets",
  "worksheet_fields",
  "exports",
  "job_refs",
  "audit_log",
];

const configs = Object.values(schema)
  .filter((v) => is(v, PgTable))
  .map((t) => getTableConfig(t as PgTable));

test("alle Tabellen der Spec sind vorhanden", () => {
  const names = configs.map((c) => c.name);
  for (const n of [
    ...businessTables,
    "accounts",
    "user",
    "session",
    "account",
    "verification",
    "passkey",
  ]) {
    expect(names).toContain(n);
  }
});

test("jede fachliche Tabelle hat eine account_id-Spalte", () => {
  for (const name of businessTables) {
    const cfg = configs.find((c) => c.name === name);
    expect(cfg, name).toBeDefined();
    expect(
      cfg?.columns.some((c) => c.name === "account_id"),
      `${name}.account_id`,
    ).toBe(true);
  }
});
