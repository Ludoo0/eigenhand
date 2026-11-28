import { createDataCrypto, parseMasterKey } from "@gng/api/crypto";
import { createDb } from "@gng/api/db";
import { createMailer } from "@gng/api/mailer";
import { runInactivityJob } from "@gng/api/services/inactivity";
import { createS3Storage } from "@gng/api/storage";
import { startBoss } from "./boss.ts";
import { parseEnv } from "./env.ts";
import {
  type AccountExportData,
  handleAccountExport,
  handleProfilePurge,
  handlePurgeExpiredAccounts,
  handleRetention,
  type ProfilePurgeData,
} from "./handlers/account.ts";
import { cleanupExports, type ExportJobData, handleExport } from "./handlers/export.ts";
import { type GlyphsBuildData, handleGlyphsBuild } from "./handlers/glyphs.ts";
import { ALL_JOBS, JOB } from "./jobs.ts";

/** Entry des Worker-Prozesses. */
async function main(): Promise<void> {
  const env = parseEnv(process.env);
  const boss = await startBoss(env.DATABASE_URL);
  const db = createDb(env.DATABASE_URL);
  const storage = createS3Storage({
    endpoint: env.S3_ENDPOINT,
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
  });
  const dataCrypto = createDataCrypto(db, parseMasterKey(env.DATA_MASTER_KEY));
  const sendMail = createMailer(env);
  const adminEmails = env.ADMIN_EMAILS.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const appOrigin = env.APP_ORIGIN.split(",")[0]?.trim() || "http://localhost:5173";
  const log = (msg: string, extra: object = {}) =>
    console.log(JSON.stringify({ level: "info", msg, ...extra }));

  // Handler laufen einzeln (Batch-Größe 1); Fehler werfen = Job `failed`.
  await boss.work<ExportJobData>(JOB.export, async ([job]) => {
    if (!job) return;
    log("export start", { jobId: job.id });
    return handleExport(
      { db, storage, dataCrypto, goodnotesEnabled: env.GOODNOTES_EXPORT_ENABLED },
      job.data,
    );
  });
  await boss.work<GlyphsBuildData>(JOB.glyphsBuild, async ([job]) => {
    if (!job) return;
    log("glyphs.build start", { jobId: job.id });
    return handleGlyphsBuild({ db, dataCrypto }, job.data);
  });
  await boss.work(JOB.cleanupExports, async () => {
    log("cleanup.exports", { removed: await cleanupExports({ db, storage }) });
  });
  await boss.schedule(JOB.cleanupExports, "17 3 * * *");

  await boss.work<AccountExportData>(JOB.accountExport, async ([job]) => {
    if (!job) return;
    log("account.export start", { jobId: job.id });
    return handleAccountExport({ db, storage, dataCrypto }, job.data);
  });
  await boss.work<ProfilePurgeData>(JOB.profilePurgeSamples, async ([job]) => {
    if (!job) return;
    log("profile.purge_samples start", { jobId: job.id });
    return handleProfilePurge({ db, storage, dataCrypto }, job.data);
  });
  await boss.work(JOB.accountPurgeExpired, async () => {
    log("account.purge_expired", {
      purged: await handlePurgeExpiredAccounts({ db, storage, dataCrypto }),
    });
  });
  await boss.schedule(JOB.accountPurgeExpired, "7 * * * *");
  await boss.work(JOB.cleanupRetention, async () => {
    log("cleanup.retention", { ...(await handleRetention({ db, storage })) });
  });
  await boss.schedule(JOB.cleanupRetention, "41 3 * * *");
  // Inaktive Konten (ADR-0017 §3): eigener Job, weil er Mail und Kontolöschung braucht.
  await boss.work(JOB.accountInactivity, async () => {
    log("account.inactivity", {
      ...(await runInactivityJob({ db, storage, sendMail, adminEmails, appOrigin })),
    });
  });
  await boss.schedule(JOB.accountInactivity, "23 4 * * *");

  log("worker started", { queues: ALL_JOBS });
  const stop = async () => {
    await boss.stop();
    await db.close();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (import.meta.main) await main();
