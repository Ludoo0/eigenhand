/**
 * Zeitplaner des Backup-Containers: führt `backup.ts` täglich zur Uhrzeit BACKUP_TIME (HH:MM, Zeitzone TZ)
 * aus und schreibt jede Minute einen Herzschlag (<BACKUP_DIR>/.heartbeat) für den Healthcheck.
 * Optional: BACKUP_RUN_ON_START=1 sichert direkt beim Start, wenn noch kein Backup existiert.
 */
import { mkdir, utimes, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Nächster Zeitpunkt `HH:MM` (lokale Zeit) nach `now`. */
export function nextRun(now: Date, hhmm: string): Date {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  const h = Number(m?.[1]);
  const min = Number(m?.[2]);
  if (!m || h > 23 || min > 59)
    throw new Error(`BACKUP_TIME "${hhmm}" is invalid (expected HH:MM)`);
  const next = new Date(now);
  next.setHours(h, min, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next;
}

async function runBackup(): Promise<void> {
  const proc = Bun.spawn(["bun", join(import.meta.dir, "backup.ts")], {
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await proc.exited;
  console.log(`[daemon] backup finished with code ${code}`);
}

async function main() {
  const dir = resolve(process.env.BACKUP_DIR || "./backups");
  const time = process.env.BACKUP_TIME || "03:00";
  await mkdir(dir, { recursive: true });
  nextRun(new Date(), time); // validiert früh
  const beat = join(dir, ".heartbeat");
  const touch = async () => {
    const now = new Date();
    await writeFile(beat, now.toISOString()).catch(() => utimes(beat, now, now));
  };
  await touch();
  setInterval(() => void touch(), 60_000);
  if (
    process.env.BACKUP_RUN_ON_START === "1" &&
    !(await Bun.file(join(dir, "last-backup.json")).exists())
  ) {
    console.log("[daemon] first backup on startup");
    await runBackup();
  }
  for (;;) {
    const at = nextRun(new Date(), time);
    console.log(`[daemon] next backup: ${at.toString()}`);
    while (Date.now() < at.getTime())
      await Bun.sleep(Math.min(30_000, at.getTime() - Date.now() + 5));
    await runBackup();
  }
}

if (import.meta.main) await main();
