import { PgBoss } from "pg-boss";
/**
 * Schmale Schnittstelle zur Job-Queue (pg-boss). Die echte Implementierung liegt im Worker-Paket
 * (`apps/worker/src/queue.ts`), weil pg-boss dort installiert ist; die API kennt nur dieses Interface.
 */
export type QueueJobState = "queued" | "running" | "succeeded" | "failed";

export interface QueueJobInfo {
  state: QueueJobState;
  /** Fehlermeldung, falls fehlgeschlagen */
  error?: string;
}

export interface JobQueue {
  send(name: string, data: object): Promise<string>;
  get(name: string, id: string): Promise<QueueJobInfo | null>;
}

/** In-Memory-Queue für Tests; `jobs` kann direkt ausgewertet werden. */
export function createMemoryQueue(): JobQueue & {
  jobs: { id: string; name: string; data: object; state: QueueJobState }[];
} {
  const jobs: { id: string; name: string; data: object; state: QueueJobState }[] = [];
  return {
    jobs,
    async send(name, data) {
      const id = crypto.randomUUID();
      jobs.push({ id, name, data, state: "queued" });
      return id;
    },
    async get(name, id) {
      const j = jobs.find((x) => x.id === id && x.name === name);
      return j ? { state: j.state } : null;
    },
  };
}

const STATE: Record<string, QueueJobState> = {
  created: "queued",
  retry: "queued",
  active: "running",
  completed: "succeeded",
  failed: "failed",
  cancelled: "failed",
};

/** pg-boss-Queue der API (nur Senden/Abfragen, keine Handler; die laufen im Worker). */
export async function createPgBossQueue(
  databaseUrl: string,
  queueNames: readonly string[],
): Promise<JobQueue> {
  const boss = new PgBoss(databaseUrl);
  boss.on("error", (err) => console.error(JSON.stringify({ level: "error", msg: String(err) })));
  await boss.start();
  for (const name of queueNames) await boss.createQueue(name);
  return {
    async send(name, data) {
      // Arbeitsblatt-Jobs: bis zu 20 Seiten à 60 s, daher länger als der pg-boss-Standard (15 min).
      const expireInSeconds = name.startsWith("worksheet.") ? 30 * 60 : undefined;
      const id = await boss.send(name, data, {
        retryLimit: 0,
        ...(expireInSeconds && { expireInSeconds }),
      });
      if (!id) throw new Error(`job ${name} nicht angelegt`);
      return id;
    },
    async get(name, id) {
      const j = await boss.getJobById(name, id);
      if (!j) return null;
      const out = j.output as { message?: string } | null;
      return { state: STATE[j.state] ?? "queued", error: out?.message };
    },
  };
}
