import { afterAll, describe, expect, test } from "bun:test";
import { PDFDocument, rgb } from "pdf-lib";
import {
  analyzePage,
  createWorksheetThread,
  WorksheetAbortError,
  WorksheetError,
} from "../src/index.ts";

async function samplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  for (let i = 0; i < 5; i++)
    page.drawLine({
      start: { x: 60, y: 700 - i * 30 },
      end: { x: 520, y: 700 - i * 30 },
      thickness: 0.6,
      color: rgb(0, 0, 0),
    });
  return doc.save();
}

describe("createWorksheetThread", async () => {
  const pdf = await samplePdf();
  const thread = createWorksheetThread();
  afterAll(() => thread.terminate());

  test("liefert dasselbe Ergebnis wie der Direktaufruf", async () => {
    const direct = await analyzePage(pdf, 0);
    const remote = await thread.analyzePage(pdf, 0);
    expect(remote.fields.map((f) => f.kind)).toEqual(direct.fields.map((f) => f.kind));
    expect(remote.size.widthMm).toBeCloseTo(210, 1);
  });

  test("Fehlercodes kommen als WorksheetError zurück", async () => {
    const err = await thread.analyzePage(pdf, 5).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WorksheetError);
    expect((err as WorksheetError).code).toBe("page_out_of_range");
  });

  test("Timeout beendet den Thread, der nächste Aufruf startet neu", async () => {
    const err = await thread
      .analyzePage(pdf, 0, { raster: "always" }, { timeoutMs: 1 })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WorksheetAbortError);
    expect((err as WorksheetAbortError).code).toBe("timeout");
    const again = await thread.analyzePage(pdf, 0);
    expect(again.fields.length).toBeGreaterThan(0);
  });

  test("AbortSignal bricht ab", async () => {
    const ac = new AbortController();
    const p = thread.analyzePage(pdf, 0, { raster: "always" }, { signal: ac.signal });
    setTimeout(() => ac.abort(), 5);
    const err = await p.catch((e: unknown) => e);
    expect((err as WorksheetAbortError).code).toBe("aborted");
  });

  test("kooperativer Abbruch im Prozess", async () => {
    const ac = new AbortController();
    ac.abort();
    const err = await analyzePage(pdf, 0, { signal: ac.signal }).catch((e: unknown) => e);
    expect((err as WorksheetError).code).toBe("aborted");
  });
});
