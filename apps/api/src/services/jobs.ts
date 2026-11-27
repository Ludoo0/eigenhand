import type { Job } from "@gng/api-contract";
import { and, eq } from "drizzle-orm";
import { schema } from "../db/index.ts";
import type { Deps } from "../deps.ts";

export type JobKindName = Job["kind"];

/** Legt einen Job an und merkt sich die Kontozuordnung (job_refs), damit Mandanten nur eigene Jobs sehen. */
export async function enqueueJob(
  deps: Pick<Deps, "db" | "queue">,
  args: {
    accountId: string;
    kind: JobKindName;
    subjectType: string;
    subjectId: string;
    data: Record<string, unknown>;
  },
): Promise<Job> {
  const id = await deps.queue.send(args.kind, { accountId: args.accountId, ...args.data });
  await deps.db.insert(schema.jobRefs).values({
    jobId: id,
    accountId: args.accountId,
    kind: args.kind,
    subjectType: args.subjectType,
    subjectId: args.subjectId,
  });
  return {
    id,
    kind: args.kind,
    status: "queued",
    progress: null,
    resultRef: null,
    error: null,
  };
}

/** Job-Status aus Queue + job_refs, nur für das eigene Konto. */
export async function loadJob(
  deps: Pick<Deps, "db" | "queue">,
  accountId: string,
  jobId: string,
): Promise<Job | null> {
  const [ref] = await deps.db
    .select()
    .from(schema.jobRefs)
    .where(and(eq(schema.jobRefs.jobId, jobId), eq(schema.jobRefs.accountId, accountId)));
  if (!ref) return null;
  const info = await deps.queue.get(ref.kind, jobId);
  const status = info?.state ?? "queued";
  return {
    id: jobId,
    kind: ref.kind as JobKindName,
    status,
    progress: status === "succeeded" ? 1 : null,
    resultRef: status === "succeeded" ? { type: ref.subjectType, id: ref.subjectId } : null,
    error:
      status === "failed"
        ? { code: "job_failed", message: info?.error ?? "Job fehlgeschlagen." }
        : null,
  };
}
