/**
 * Abbrechbare Ausführung in einem Worker-Thread (ADR-0018: 60 s pro Seite). Bei Timeout oder Abbruch
 * wird der Thread per `terminate()` beendet (die Rechenarbeit stoppt wirklich) und beim nächsten Aufruf
 * neu gestartet; opencv bleibt im Thread warm, solange er lebt. Ein Thread bearbeitet Aufrufe
 * nacheinander (Parallelität = Anzahl Threads, ADR-0018: 1–2).
 */
import type { analyzePage } from "./analyze.ts";
import type { normalizePdf, normalizePhotos } from "./normalize.ts";
import type { rasterizePage } from "./rasterize.ts";
import type { rectify, suggestCorners } from "./rectify.ts";
import { WorksheetError, type WorksheetErrorCode } from "./types.ts";

export interface CallOptions {
  /** Hartes Zeitlimit für diesen Aufruf; danach wird der Thread beendet (Default 60 000) */
  timeoutMs?: number;
  /** Abbruch von außen (z. B. Job abgebrochen) */
  signal?: AbortSignal;
}

/** Fehler bei Timeout/Abbruch; `code` = "timeout" | "aborted". */
export class WorksheetAbortError extends Error {
  readonly code: "timeout" | "aborted";
  constructor(code: "timeout" | "aborted", message: string) {
    super(message);
    this.name = "WorksheetAbortError";
    this.code = code;
  }
}

type Fn = (...args: never[]) => Promise<unknown>;
type Remote<F extends Fn> = (...args: [...Parameters<F>, CallOptions?]) => ReturnType<F>;

export interface WorksheetThread {
  analyzePage: Remote<typeof analyzePage>;
  normalizePdf: Remote<typeof normalizePdf>;
  normalizePhotos: Remote<typeof normalizePhotos>;
  rasterizePage: Remote<typeof rasterizePage>;
  rectify: Remote<typeof rectify>;
  suggestCorners: Remote<typeof suggestCorners>;
  /** opencv im Thread vorwärmen (optional) */
  warmUp(opts?: CallOptions): Promise<void>;
  /** Thread beenden; laufende Aufrufe enden mit `aborted` */
  terminate(): void;
}

interface Pending {
  resolve(v: unknown): void;
  reject(e: unknown): void;
}

/**
 * Erzeugt einen Worksheet-Thread. Aufrufe werden seriell abgearbeitet (Warteschlange);
 * `timeoutMs` zählt ab Start der Ausführung, nicht ab Einreihen.
 */
export function createWorksheetThread(defaults: { timeoutMs?: number } = {}): WorksheetThread {
  let worker: Worker | undefined;
  let seq = 0;
  const pending = new Map<number, Pending>();
  let queue: Promise<unknown> = Promise.resolve();

  const spawn = (): Worker => {
    const w = new Worker(new URL("./thread-entry.ts", import.meta.url).href);
    w.onmessage = (ev: MessageEvent) => {
      const { id, ok, result, error } = ev.data as {
        id: number;
        ok: boolean;
        result?: unknown;
        error?: { message: string; code?: WorksheetErrorCode };
      };
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (ok) p.resolve(result);
      else
        p.reject(
          error?.code
            ? new WorksheetError(error.code, error.message)
            : new Error(error?.message ?? "worker error"),
        );
    };
    w.onerror = (ev) => {
      const err = new Error(`worksheet thread crashed: ${(ev as ErrorEvent).message ?? "unknown"}`);
      for (const p of pending.values()) p.reject(err);
      pending.clear();
      worker = undefined;
    };
    return w;
  };

  const kill = (reason: WorksheetAbortError): void => {
    worker?.terminate();
    worker = undefined;
    for (const p of pending.values()) p.reject(reason);
    pending.clear();
  };

  const run = (fn: string, args: unknown[], opts: CallOptions = {}): Promise<unknown> => {
    const task = async (): Promise<unknown> => {
      if (opts.signal?.aborted) throw new WorksheetAbortError("aborted", `${fn} aborted`);
      worker ??= spawn();
      const id = ++seq;
      const timeoutMs = opts.timeoutMs ?? defaults.timeoutMs ?? 60_000;
      return new Promise((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const onAbort = (): void => kill(new WorksheetAbortError("aborted", `${fn} aborted`));
        const done = (): void => {
          if (timer) clearTimeout(timer);
          opts.signal?.removeEventListener("abort", onAbort);
        };
        pending.set(id, {
          resolve: (v) => {
            done();
            resolve(v);
          },
          reject: (e) => {
            done();
            reject(e);
          },
        });
        timer = setTimeout(
          () => kill(new WorksheetAbortError("timeout", `${fn} exceeded ${timeoutMs} ms`)),
          timeoutMs,
        );
        opts.signal?.addEventListener("abort", onAbort, { once: true });
        (worker as Worker).postMessage({ id, fn, args });
      });
    };
    const p = queue.then(task, task);
    queue = p.catch(() => undefined);
    return p;
  };

  const remote =
    (fn: string, arity: number) =>
    (...all: unknown[]): Promise<never> => {
      const args = all.slice(0, arity);
      const last = all[arity] as CallOptions | undefined;
      return run(fn, args, last) as Promise<never>;
    };

  return {
    analyzePage: remote("analyzePage", 3) as WorksheetThread["analyzePage"],
    normalizePdf: remote("normalizePdf", 2) as WorksheetThread["normalizePdf"],
    normalizePhotos: remote("normalizePhotos", 2) as WorksheetThread["normalizePhotos"],
    rasterizePage: remote("rasterizePage", 3) as WorksheetThread["rasterizePage"],
    rectify: remote("rectify", 3) as WorksheetThread["rectify"],
    suggestCorners: remote("suggestCorners", 1) as WorksheetThread["suggestCorners"],
    warmUp: async (opts) => {
      await run("initCv", [], opts);
    },
    terminate: () => kill(new WorksheetAbortError("aborted", "thread terminated")),
  };
}
