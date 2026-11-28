import { describe, expect, test } from "bun:test";
import type { Job, Worksheet } from "@gng/api-contract";
import { ApiError, errorMessage } from "@/lib/api";
import {
  imageWidthFor,
  JobFailedError,
  pageImageUrl,
  uploadErrorFrom,
  waitForAnalysis,
  waitForJob,
} from "./api.ts";
import { deleteWorksheetMessage } from "./WorksheetList.tsx";

const job = (status: Job["status"], extra: Partial<Job> = {}): Job => ({
  id: "00000000-0000-4000-8000-000000000001",
  kind: "worksheet.analyze",
  status,
  progress: null,
  resultRef: null,
  error: null,
  ...extra,
});

describe("Job-Polling", () => {
  test("wartet bis succeeded und meldet Fortschritt", async () => {
    const seq = [
      job("queued"),
      job("running", { progress: 0.5 }),
      job("succeeded", { progress: 1 }),
    ];
    const seen: (number | null)[] = [];
    let i = 0;
    const r = await waitForJob("x", {
      fetchJob: async () => seq[i++] as Job,
      sleep: async () => {},
      onProgress: (p) => seen.push(p),
    });
    expect(r.status).toBe("succeeded");
    expect(seen).toEqual([null, 0.5, 1]);
  });
  test("failed wirft mit Meldung des Servers", async () => {
    const err = await waitForJob("x", {
      fetchJob: async () =>
        job("failed", { error: { code: "analysis.timeout", message: "Zu lange gebraucht." } }),
      sleep: async () => {},
    }).catch((e) => e);
    expect(err).toBeInstanceOf(JobFailedError);
    expect(err.message).toBe("Zu lange gebraucht.");
    expect(err.code).toBe("analysis.timeout");
  });
  test("Abbruch", async () => {
    const ctl = new AbortController();
    ctl.abort();
    const err = await waitForJob("x", {
      signal: ctl.signal,
      fetchJob: async () => job("running"),
    }).catch((e) => e);
    expect((err as Error).name).toBe("AbortError");
  });
  test("waitForAnalysis wartet auf done", async () => {
    const states = ["pending", "running", "done"] as const;
    let i = 0;
    const ws = await waitForAnalysis("x", {
      intervalMs: 1,
      fetch: async () => ({ analysisStatus: states[i++] }) as Worksheet,
    });
    expect(ws.analysisStatus).toBe("done");
  });
});

describe("Upload-Fehler und URLs", () => {
  test("Problem-JSON wird zum ApiError mit deutscher Meldung (413/415/422)", () => {
    const cases: [number, string, string][] = [
      [413, "upload.too_large", "zu groß"],
      [415, "upload.unsupported_type", "nicht unterstützt"],
      [415, "upload.heic_unsupported", "HEIC"],
      [422, "upload.too_many_pages", "zu viele Seiten"],
      [422, "upload.too_many_files", "Zu viele Dateien"],
      [422, "upload.too_many_pixels", "zu viele Pixel"],
      [422, "upload.unreadable", "lässt sich nicht lesen"],
    ];
    for (const [status, code, part] of cases) {
      const e = uploadErrorFrom(status, JSON.stringify({ code, title: "t" }));
      expect(e.status).toBe(status);
      expect(e.code).toBe(code);
      expect(errorMessage(e)).toContain(part);
    }
  });
  test("kein JSON", () => {
    const e = uploadErrorFrom(502, "<html>");
    expect(e.problem).toBeNull();
    expect(errorMessage(e)).toContain("Server");
  });
  test("pageImageUrl und Bildbreite", () => {
    expect(pageImageUrl("abc", 1, 1000.4)).toBe("/api/v1/worksheets/abc/pages/1/image?w=1000");
    expect(pageImageUrl("abc", 0, 99999, 2)).toBe(
      "/api/v1/worksheets/abc/pages/0/image?w=4096&v=2",
    );
    expect(imageWidthFor(500, 2)).toBe(1024);
    expect(imageWidthFor(100, 1)).toBe(512);
  });
  test("Arbeitsblatt löschen: 409 worksheet.in_use freundlich", () => {
    const e = new ApiError(409, { status: 409, code: "worksheet.in_use", title: "x" } as never);
    expect(deleteWorksheetMessage(e, 2)).toContain("von 2 Dokumenten");
    expect(deleteWorksheetMessage(e, 1)).toContain("von 1 Dokument ");
    expect(deleteWorksheetMessage(new ApiError(500, null), 0)).toContain("konnte nicht gelöscht");
  });
});
