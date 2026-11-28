/**
 * Wendet die Drizzle-Migrationen an, ohne drizzle-kit (läuft im Produktions-Image nur mit Laufzeit-Abhängigkeiten).
 * Gleiche Journal-Tabelle wie `drizzle-kit migrate`, beide Wege sind austauschbar. Idempotent.
 *
 * Aufruf: `bun apps/api/scripts/migrate.ts` (Repo-Wurzel) bzw. `bun scripts/migrate.ts` (apps/api).
 * Datenbank aus `DATABASE_URL`. Exit-Code 1 bei Fehlern.
 */
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

export async function runMigrations(url: string, folder = resolve(import.meta.dir, "../drizzle")) {
  const client = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder: folder });
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL fehlt.");
    process.exit(1);
  }
  try {
    await runMigrations(url);
    console.log(JSON.stringify({ level: "info", msg: "migrations applied" }));
  } catch (err) {
    console.error(JSON.stringify({ level: "error", msg: "migration failed", err: String(err) }));
    process.exit(1);
  }
}
