import { expect, test } from "bun:test";
import postgres from "postgres";
import { runMigrations } from "../scripts/migrate.ts";

const url = process.env.DATABASE_URL ?? "";

// Läuft nur gegen eine ausdrückliche Wegwerf-DB (Name endet auf `_test`), nie gegen die Dev-Datenbank.
test.skipIf(!/_test(\?|$)/.test(url))("Migrationen laufen idempotent durch", async () => {
  await runMigrations(url);
  await runMigrations(url);
  const sql = postgres(url, { max: 1 });
  try {
    const [r] = await sql`select count(*)::int as n from drizzle.__drizzle_migrations`;
    expect(r?.n).toBeGreaterThan(0);
    const [t] = await sql`select to_regclass('public.user') is not null as ok`;
    expect(t?.ok).toBe(true);
  } finally {
    await sql.end();
  }
});
