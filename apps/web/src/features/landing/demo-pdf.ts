/** PDF der Demo im Browser (ADR-0025): `renderInkPdf` aus @gng/pdf-export; nichts verlässt den Browser. */
import type { InkDocument } from "@gng/ink-core";
import { renderInkPdf } from "@gng/pdf-export";
import { DEMO_FILENAME } from "./demo-logic";

export async function createDemoPdf(ink: InkDocument): Promise<Uint8Array> {
  return renderInkPdf(ink);
}

/**
 * Rückfall-Schnittstelle (nur falls `renderInkPdf` im Browser nicht liefe, siehe ADR-0025):
 * zustandsloser Endpunkt `POST /api/v1/public/demo-pdf` { text, paper } -> PDF. Aktuell ungenutzt (Spike: Browser-PDF läuft).
 */
export async function fetchDemoPdfFallback(text: string, paper: string): Promise<Uint8Array> {
  const res = await fetch("/api/v1/public/demo-pdf", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, paper }),
  });
  if (!res.ok) throw new Error(`demo-pdf: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export function downloadPdf(bytes: Uint8Array, filename = DEMO_FILENAME): void {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
