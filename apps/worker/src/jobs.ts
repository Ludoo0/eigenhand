/** Namen der pg-boss-Queues (entsprechen `Job.kind` der API, Spec 07 §4). */
export const JOB = {
  export: "export",
  worksheetAnalyze: "worksheet.analyze",
  worksheetRectify: "worksheet.rectify",
  glyphsBuild: "glyphs.build",
  accountExport: "account.export",
  accountDelete: "account.delete",
  accountPurgeExpired: "account.purge_expired",
  profilePurgeSamples: "profile.purge_samples",
  accountInactivity: "account.inactivity",
  cleanupRetention: "cleanup.retention",
  cleanupExports: "cleanup.exports",
  cleanupLibraries: "cleanup.libraries",
} as const;
export type JobName = (typeof JOB)[keyof typeof JOB];
export const ALL_JOBS: JobName[] = Object.values(JOB);
