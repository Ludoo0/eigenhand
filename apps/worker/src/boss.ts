import { PgBoss } from "pg-boss";
import { ALL_JOBS } from "./jobs.ts";

/** Erzeugt und startet pg-boss, legt alle Queues an. Wird nur vom Entry aufgerufen (nicht beim Import). */
export async function startBoss(databaseUrl: string): Promise<PgBoss> {
  const boss = new PgBoss(databaseUrl);
  boss.on("error", (err) => console.error(JSON.stringify({ level: "error", msg: String(err) })));
  await boss.start();
  for (const name of ALL_JOBS) await boss.createQueue(name);
  return boss;
}
