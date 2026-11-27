import { IdParam } from "@gng/api-contract";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { AppEnv } from "../app.ts";
import { notFound } from "../errors.ts";
import { params } from "../http.ts";
import { requireMember } from "../middleware/session.ts";
import { loadJob } from "../services/jobs.ts";

export const jobsRoutes = new Hono<AppEnv>();
jobsRoutes.use("/jobs/*", requireMember);

jobsRoutes.get("/jobs/:id", async (c) => {
  const { id } = params(c, IdParam);
  const job = await loadJob(c.get("deps"), c.get("ctx").accountId, id);
  if (!job) throw notFound("Job nicht gefunden.");
  return c.json(job);
});

/** SSE (Daten: JobEvent); einfaches Polling der Queue, endet mit `done`. */
jobsRoutes.get("/jobs/:id/events", async (c) => {
  const { id } = params(c, IdParam);
  const deps = c.get("deps");
  const { accountId } = c.get("ctx");
  if (!(await loadJob(deps, accountId, id))) throw notFound("Job nicht gefunden.");
  return streamSSE(c, async (stream) => {
    let last = "";
    for (let i = 0; i < 600 && !stream.aborted; i++) {
      const job = await loadJob(deps, accountId, id);
      if (!job) break;
      const finished = job.status === "succeeded" || job.status === "failed";
      if (job.status !== last || finished) {
        last = job.status;
        await stream.writeSSE({
          event: finished ? "done" : "status",
          data: JSON.stringify({ type: finished ? "done" : "status", jobId: id, job }),
        });
      }
      if (finished) break;
      await stream.sleep(1000);
    }
  });
});
