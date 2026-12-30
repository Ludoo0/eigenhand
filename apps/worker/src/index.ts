import { assertProductionConfig } from "@gng/api/config-check";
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
import {
  type AnalyzeData,
  handleWorksheetAnalyze,
  handleWorksheetRectify,
  type RectifyData,
} from "./handlers/worksheet.ts";
import { assertIsolated, requireIsolation } from "./isolation.ts";
import { ALL_JOBS, JOB } from "./jobs.ts";
import { isQueueEnabled, parseQueueList } from "./queues.ts";
import { createRealCv } from "./worksheet/cv.ts";

/** Entry des Worker-Prozesses. */
async function main(): Promise<void> {
  // Der Mailer (SMTP) wird nur für den Inaktivitäts-Job gebraucht; der Sandbox-Worker kommt ohne aus.
  const queueSel = {
    allow: parseQueueList(process.env.WORKER_QUEUES),
    exclude: parseQueueList(process.env.WORKER_QUEUES_EXCLUDE),
  };
  assertProductionConfig(process.env, {
    role: "worker",
    needsSmtp: isQueueEnabled(JOB.accountInactivity, queueSel),
  });
  const env = parseEnv(process.env);
  // Sandbox-Worker darf keinen Zugang nach außen haben (ADR-0018); Selbsttest vor dem Start.
  if (requireIsolation(process.env, queueSel.allow)) {
    try {
      await assertIsolated();
    } catch (err) {
      console.error(JSON.stringify({ level: "error", msg: String((err as Error).message) }));
      process.exit(1);
    }
    console.log(JSON.stringify({ level: "info", msg: "sandbox isolation verified" }));
  }
  const selection = {
    allow: parseQueueList(env.WORKER_QUEUES),
    exclude: parseQueueList(env.WORKER_QUEUES_EXCLUDE),
  };
  const on = (name: string) => isQueueEnabled(name, selection);
  const boss = await startBoss(env.DATABASE_URL);
  const db = createDb(env.DATABASE_URL);
  const storage = createS3Storage({
    endpoint: env.S3_ENDPOINT,
    accessKeyId: env.S3_ACCESS_KEY,
    secretAccessKey: env.S3_SECRET_KEY,
    bucket: env.S3_BUCKET,
  });
  const dataCrypto = createDataCrypto(db, parseMasterKey(env.DATA_MASTER_KEY));
  const adminEmails = env.ADMIN_EMAILS.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const appOrigin = env.APP_ORIGIN.split(",")[0]?.trim() || "http://localhost:5173";
  const log = (msg: string, extra: object = {}) =>
    console.log(JSON.stringify({ level: "info", msg, ...extra }));
  const active: string[] = [];
  const closers: (() => void)[] = [];

  // Handler laufen einzeln (Batch-Größe 1); Fehler werfen = Job `failed`.
  if (on(JOB.export)) {
    active.push(JOB.export);
    await boss.work<ExportJobData>(JOB.export, async ([job]) => {
      if (!job) return;
      log("export start", { jobId: job.id });
      return handleExport(
        { db, storage, dataCrypto, goodnotesEnabled: env.GOODNOTES_EXPORT_ENABLED },
        job.data,
      );
    });
  }
  if (on(JOB.glyphsBuild)) {
    active.push(JOB.glyphsBuild);
    await boss.work<GlyphsBuildData>(JOB.glyphsBuild, async ([job]) => {
      if (!job) return;
      log("glyphs.build start", { jobId: job.id });
      return handleGlyphsBuild({ db, dataCrypto }, job.data);
    });
  }
  if (on(JOB.cleanupExports)) {
    active.push(JOB.cleanupExports);
    await boss.work(JOB.cleanupExports, async () => {
      log("cleanup.exports", { removed: await cleanupExports({ db, storage }) });
    });
    await boss.schedule(JOB.cleanupExports, "17 3 * * *");
  }

  if (on(JOB.accountExport)) {
    active.push(JOB.accountExport);
    await boss.work<AccountExportData>(JOB.accountExport, async ([job]) => {
      if (!job) return;
      log("account.export start", { jobId: job.id });
      return handleAccountExport({ db, storage, dataCrypto }, job.data);
    });
  }
  if (on(JOB.profilePurgeSamples)) {
    active.push(JOB.profilePurgeSamples);
    await boss.work<ProfilePurgeData>(JOB.profilePurgeSamples, async ([job]) => {
      if (!job) return;
      log("profile.purge_samples start", { jobId: job.id });
      return handleProfilePurge({ db, storage, dataCrypto }, job.data);
    });
  }
  if (on(JOB.accountPurgeExpired)) {
    active.push(JOB.accountPurgeExpired);
    await boss.work(JOB.accountPurgeExpired, async () => {
      log("account.purge_expired", {
        purged: await handlePurgeExpiredAccounts({ db, storage, dataCrypto }),
      });
    });
    await boss.schedule(JOB.accountPurgeExpired, "7 * * * *");
  }
  if (on(JOB.cleanupRetention)) {
    active.push(JOB.cleanupRetention);
    await boss.work(JOB.cleanupRetention, async () => {
      log("cleanup.retention", { ...(await handleRetention({ db, storage })) });
    });
    await boss.schedule(JOB.cleanupRetention, "41 3 * * *");
  }
  // Inaktive Konten (ADR-0017 §3): eigener Job, weil er Mail und Kontolöschung braucht. Der Mailer
  // entsteht nur hier, der Sandbox-Worker ohne SMTP braucht ihn nicht.
  if (on(JOB.accountInactivity)) {
    active.push(JOB.accountInactivity);
    const sendMail = createMailer(env);
    await boss.work(JOB.accountInactivity, async () => {
      log("account.inactivity", {
        ...(await runInactivityJob({ db, storage, sendMail, adminEmails, appOrigin })),
      });
    });
    await boss.schedule(JOB.accountInactivity, "23 4 * * *");
  }

  // Arbeitsblatt-Jobs (ADR-0018): opencv einmal initialisieren und warm halten, 1–2 Jobs parallel.
  if (on(JOB.worksheetAnalyze) || on(JOB.worksheetRectify)) {
    const cv = createRealCv({ threads: env.WORKSHEET_CONCURRENCY });
    closers.push(() => cv.close?.());
    try {
      await cv.init();
      log("worksheet cv ready");
    } catch (err) {
      log("worksheet cv init failed", { err: String(err) });
    }
    const wsDeps = { db, storage, dataCrypto, cv };
    const opts = { localConcurrency: env.WORKSHEET_CONCURRENCY, batchSize: 1 };
    if (on(JOB.worksheetAnalyze)) {
      active.push(JOB.worksheetAnalyze);
      await boss.work<AnalyzeData>(JOB.worksheetAnalyze, opts, async ([job]) => {
        if (!job) return;
        log("worksheet.analyze start", { jobId: job.id });
        return handleWorksheetAnalyze(wsDeps, job.data);
      });
    }
    if (on(JOB.worksheetRectify)) {
      active.push(JOB.worksheetRectify);
      await boss.work<RectifyData>(JOB.worksheetRectify, opts, async ([job]) => {
        if (!job) return;
        log("worksheet.rectify start", { jobId: job.id });
        return handleWorksheetRectify(wsDeps, job.data);
      });
    }
  }

  log("worker started", { queues: active, available: ALL_JOBS });
  const stop = async () => {
    await boss.stop();
    for (const c of closers) c();
    await db.close();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (import.meta.main) await main();
