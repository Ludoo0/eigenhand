/**
 * Mandantentrennung (Spec 08 §6): Jede Abfrage auf fachliche Tabellen läuft über `inAccount`.
 * So kann ein Konto nie Zeilen eines anderen Kontos lesen oder ändern (Test: test/scope.test.ts).
 */
import { and, eq, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

export function inAccount(
  table: { accountId: PgColumn },
  accountId: string,
  ...conditions: (SQL | undefined)[]
): SQL {
  const conds = conditions.filter((c): c is SQL => c !== undefined);
  return and(eq(table.accountId, accountId), ...conds) as SQL;
}
