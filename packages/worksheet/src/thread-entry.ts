/**
 * Einstieg des Worker-Threads von `WorksheetThread` (nicht direkt importieren).
 * Hält opencv warm und führt die schweren Funktionen aus.
 */
import { analyzePage } from "./analyze.ts";
import { initCv } from "./cv.ts";
import { normalizePdf, normalizePhotos } from "./normalize.ts";
import { rasterizePage } from "./rasterize.ts";
import { rectify, suggestCorners } from "./rectify.ts";
import { WorksheetError } from "./types.ts";

declare const self: Worker;

const handlers: Record<string, (...args: any[]) => Promise<unknown>> = {
  analyzePage,
  normalizePdf,
  normalizePhotos,
  rasterizePage,
  rectify,
  suggestCorners,
  initCv,
};

self.onmessage = async (ev: MessageEvent<{ id: number; fn: string; args: unknown[] }>) => {
  const { id, fn, args } = ev.data;
  try {
    const h = handlers[fn];
    if (!h) throw new Error(`unknown function ${fn}`);
    const result = await h(...args);
    self.postMessage({ id, ok: true, result });
  } catch (e) {
    const err = e as Error;
    self.postMessage({
      id,
      ok: false,
      error: {
        message: err.message,
        code: e instanceof WorksheetError ? e.code : undefined,
      },
    });
  }
};
