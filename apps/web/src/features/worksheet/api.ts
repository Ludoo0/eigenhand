/** API-Zugriff für Arbeitsblätter (Spec 07 §3.5): Upload mit Fortschritt, Job-Polling, Hooks. */
import {
  type CreateFieldBody,
  Field,
  FieldList,
  Job,
  type PatchFieldBody,
  type ProblemDetails,
  paginated,
  paths,
  type RectifyBody,
  UPLOAD_LIMITS,
  UploadWorksheetResponse,
  Worksheet,
  WorksheetSummary,
} from "@gng/api-contract";
import type { PaperSpec } from "@gng/ink-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api";
import { notifyApiProblem } from "@/lib/problem-bus";

export const wk = {
  list: ["worksheets"] as const,
  one: (id: string) => ["worksheets", id] as const,
  fields: (id: string) => ["worksheets", id, "fields"] as const,
};

/** URL der Seitenvorschau; `w` passend zur Pixeldichte, `v` zum Neuladen nach dem Entzerren. */
export function pageImageUrl(id: string, n: number, widthPx: number, version = 0): string {
  const w = Math.min(4096, Math.max(64, Math.round(widthPx)));
  return `${paths.worksheets.pageImage(id, n)}?w=${w}${version ? `&v=${version}` : ""}`;
}

/** Bildbreite in Gerätepixeln: der Server liefert 512, 1024 oder 2048 (ETag/304, wenige URLs). */
export const imageWidthFor = (cssPx: number, dpr = 1): number => {
  const px = cssPx * dpr;
  return px <= 512 ? 512 : px <= 1024 ? 1024 : 2048;
};

export function useWorksheets() {
  return useQuery({
    queryKey: wk.list,
    queryFn: () =>
      api(`${paths.worksheets.root}?limit=50`, { schema: paginated(WorksheetSummary) }),
  });
}

/** Arbeitsblatt; fragt alle 1,5 s nach, solange die Analyse läuft. */
export function useWorksheet(id: string) {
  return useQuery({
    queryKey: wk.one(id),
    queryFn: () => api(paths.worksheets.byId(id), { schema: Worksheet }),
    refetchInterval: (q) => {
      const s = q.state.data?.analysisStatus;
      return s === "pending" || s === "running" ? 1500 : false;
    },
  });
}

export function useWorksheetFields(id: string, enabled = true) {
  return useQuery({
    queryKey: wk.fields(id),
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => (await api(paths.worksheets.fields(id), { schema: FieldList })).items,
  });
}

export function useDeleteWorksheet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(paths.worksheets.byId(id), { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: wk.list }),
  });
}

export const createField = (worksheetId: string, body: CreateFieldBody) =>
  api(paths.worksheets.fields(worksheetId), { method: "POST", body, schema: Field });

export const patchField = (worksheetId: string, fieldId: string, body: PatchFieldBody) =>
  api(paths.worksheets.fieldById(worksheetId, fieldId), { method: "PATCH", body, schema: Field });

export const rectifyWorksheet = (
  id: string,
  body: Partial<RectifyBody> & Pick<RectifyBody, "corners">,
) => api<{ job: Job }>(paths.worksheets.rectify(id), { method: "POST", body });

/** „Vorschläge neu“: Felderkennung erneut starten (manuelle und bestätigte Felder bleiben). */
export const reanalyzeWorksheet = (id: string) =>
  api<{ job: Job }>(paths.worksheets.analyze(id), { method: "POST" });

export const fetchWorksheet = (id: string) => api(paths.worksheets.byId(id), { schema: Worksheet });
export const fetchJobStatus = (id: string) => api(paths.jobs.byId(id), { schema: Job });

/** Zusatzseite (liniert/kariert) an das Dokument anhängen (REQ-PAP-041). */
export const addPaperPage = (docId: string, paper: PaperSpec) =>
  api(paths.documents.pages(docId), {
    method: "POST",
    body: { background: { kind: "paper", paper } },
  });

// ---------------------------------------------------------------------------
// Upload (XHR wegen Fortschritt) und Job-Polling
// ---------------------------------------------------------------------------

/** Antwort eines fehlgeschlagenen Uploads in einen `ApiError` verwandeln (rein, testbar). */
export function uploadErrorFrom(status: number, text: string): ApiError {
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  const o = json && typeof json === "object" ? (json as Record<string, unknown>) : null;
  const problem =
    o && typeof o.code === "string" && typeof o.title === "string"
      ? ({ status, ...o } as unknown as ProblemDetails)
      : null;
  return new ApiError(status, problem);
}

export interface UploadOptions {
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

export function uploadWorksheet(files: readonly File[], opts: UploadOptions = {}) {
  return new Promise<UploadWorksheetResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    for (const f of files) form.append(UPLOAD_LIMITS.formField, f, f.name);
    xhr.open("POST", paths.worksheets.root);
    xhr.setRequestHeader("Accept", "application/json, application/problem+json");
    xhr.setRequestHeader("X-Requested-With", "gng");
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onerror = () => reject(new ApiError(0, null, "Keine Verbindung zum Server."));
    xhr.onabort = () => reject(new DOMException("Abgebrochen", "AbortError"));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(UploadWorksheetResponse.parse(JSON.parse(xhr.responseText)));
        } catch {
          reject(new ApiError(xhr.status, null, "Unerwartete Antwort des Servers."));
        }
        return;
      }
      const err = uploadErrorFrom(xhr.status, xhr.responseText);
      notifyApiProblem(err.problem, xhr.status);
      reject(err);
    };
    opts.signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(form);
  });
}

export class JobFailedError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
  ) {
    super(message);
    this.name = "JobFailedError";
  }
}

export interface WaitOptions {
  onProgress?: (fraction: number | null) => void;
  signal?: AbortSignal;
  intervalMs?: number;
  fetchJob?: (id: string) => Promise<Job>;
  sleep?: (ms: number) => Promise<void>;
}

/** Fragt einen Job ab, bis er fertig ist. Fehlgeschlagen ergibt `JobFailedError` mit der Meldung des Servers. */
export async function waitForJob(jobId: string, opts: WaitOptions = {}): Promise<Job> {
  const { intervalMs = 1000, fetchJob = fetchJobStatus } = opts;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (;;) {
    if (opts.signal?.aborted) throw new DOMException("Abgebrochen", "AbortError");
    const job = await fetchJob(jobId);
    opts.onProgress?.(job.progress);
    if (job.status === "succeeded") return job;
    if (job.status === "failed")
      throw new JobFailedError(
        job.error?.message || "Die Analyse ist fehlgeschlagen.",
        job.error?.code ?? null,
      );
    await sleep(intervalMs);
  }
}

/** Wartet, bis die Analyse eines Arbeitsblatts fertig ist (done/failed). */
export async function waitForAnalysis(
  id: string,
  opts: {
    signal?: AbortSignal;
    intervalMs?: number;
    timeoutMs?: number;
    fetch?: typeof fetchWorksheet;
  } = {},
): Promise<Worksheet> {
  const { intervalMs = 1000, timeoutMs = 180_000, fetch: get = fetchWorksheet } = opts;
  const t0 = Date.now();
  for (;;) {
    if (opts.signal?.aborted) throw new DOMException("Abgebrochen", "AbortError");
    const ws = await get(id);
    if (ws.analysisStatus === "done" || ws.analysisStatus === "failed") return ws;
    if (Date.now() - t0 > timeoutMs)
      throw new JobFailedError(
        "Die Analyse dauert ungewöhnlich lange. Versuche es später noch einmal.",
        null,
      );
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
