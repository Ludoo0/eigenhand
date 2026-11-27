import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { documents, profiles } from "../src/db/schema.ts";
import { inAccount } from "../src/scope.ts";

const dialect = new PgDialect();

test("inAccount erzeugt immer eine account_id-Bedingung", () => {
  const q = dialect.sqlToQuery(inAccount(profiles, "acc-1", eq(profiles.id, "p-1")));
  expect(q.sql).toContain('"account_id" = $1');
  expect(q.sql).toContain('"id" = $2');
  expect(q.params).toEqual(["acc-1", "p-1"]);
});

test("inAccount ignoriert undefined-Bedingungen", () => {
  const q = dialect.sqlToQuery(inAccount(documents, "acc-1", undefined));
  expect(q.params).toEqual(["acc-1"]);
});
