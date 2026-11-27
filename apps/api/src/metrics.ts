/**
 * Monitoring-Basis: Prometheus-Textformat unter `/metrics` (mit `METRICS_TOKEN`, nur intern erreichbar).
 * Keine personenbezogenen Daten, nur Zähler und aggregierte Kennzahlen (REQ-ACC-033).
 */
import { and, count, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "./db/index.ts";
import { schema } from "./db/index.ts";
import type { Storage } from "./storage.ts";

export interface HttpMetrics {
  observe(status: number, seconds: number): void;
  snapshot(): { byClass: Record<string, number>; durationSum: number; durationCount: number };
}

export function createHttpMetrics(): HttpMetrics {
  const byClass: Record<string, number> = {};
  let sum = 0;
  let n = 0;
  return {
    observe(status, seconds) {
      const k = `${Math.floor(status / 100)}xx`;
      byClass[k] = (byClass[k] ?? 0) + 1;
      sum += seconds;
      n++;
    },
    snapshot: () => ({ byClass: { ...byClass }, durationSum: sum, durationCount: n }),
  };
}

const line = (name: string, help: string, type: "gauge" | "counter", rows: [string, number][]) =>
  [
    `# HELP ${name} ${help}`,
    `# TYPE ${name} ${type}`,
    ...rows.map(([labels, v]) => `${name}${labels} ${v}`),
  ].join("\n");

/** Anteil der Exporte, die trotz `.goodnotes`-Wunsch als PDF-Fallback endeten (0 ohne Exporte). */
export const fallbackRatio = (requestedGoodnotes: number, fallback: number): number =>
  requestedGoodnotes === 0 ? 0 : fallback / requestedGoodnotes;

export async function renderMetrics(
  deps: { db: Db; storage: Storage },
  http: HttpMetrics,
  startedAt: number,
): Promise<string> {
  const { db } = deps;
  const { exports: ex, tenantAccount, dataExports } = schema;
  const dbUp = await db.$client`select 1`.then(
    () => 1,
    () => 0,
  );
  const storageUp = (await deps.storage.ping()) ? 1 : 0;

  let accounts = 0;
  let disabled = 0;
  let pendingDeletion = 0;
  let byStatus: { status: string; n: number }[] = [];
  let requestedGoodnotes = 0;
  let fallback = 0;
  let pdfRequested = 0;
  let overflowing = 0;
  let pendingDataExports = 0;
  if (dbUp) {
    [{ n: accounts = 0 } = { n: 0 }] = await db.select({ n: count() }).from(tenantAccount);
    [{ n: disabled = 0 } = { n: 0 }] = await db
      .select({ n: count() })
      .from(tenantAccount)
      .where(isNotNull(tenantAccount.disabledAt));
    [{ n: pendingDeletion = 0 } = { n: 0 }] = await db
      .select({ n: count() })
      .from(tenantAccount)
      .where(isNotNull(tenantAccount.deletionRequestedAt));
    byStatus = await db.select({ status: ex.status, n: count() }).from(ex).groupBy(ex.status);
    const done = and(eq(ex.requestedFormat, "goodnotes"), sql`${ex.status} in ('ready','expired')`);
    [{ n: requestedGoodnotes = 0 } = { n: 0 }] = await db
      .select({ n: count() })
      .from(ex)
      .where(and(done, isNotNull(ex.format)));
    [{ n: fallback = 0 } = { n: 0 }] = await db
      .select({ n: count() })
      .from(ex)
      .where(and(done, eq(ex.format, "pdf")));
    [{ n: pdfRequested = 0 } = { n: 0 }] = await db
      .select({ n: count() })
      .from(ex)
      .where(eq(ex.requestedFormat, "pdf"));
    [{ n: overflowing = 0 } = { n: 0 }] = await db
      .select({ n: count() })
      .from(ex)
      .where(eq(ex.overflow, true));
    [{ n: pendingDataExports = 0 } = { n: 0 }] = await db
      .select({ n: count() })
      .from(dataExports)
      .where(
        and(sql`${dataExports.status} in ('queued','running')`, isNull(dataExports.storageKey)),
      );
  }
  const h = http.snapshot();
  return `${[
    line("gng_up", "Prozess läuft", "gauge", [["", 1]]),
    line("gng_uptime_seconds", "Laufzeit des API-Prozesses", "gauge", [
      ["", Math.round((Date.now() - startedAt) / 1000)],
    ]),
    line("gng_database_up", "Datenbank erreichbar (1/0)", "gauge", [["", dbUp]]),
    line("gng_storage_up", "MinIO erreichbar (1/0)", "gauge", [["", storageUp]]),
    line("gng_accounts", "Konten", "gauge", [
      ['{state="total"}', accounts],
      ['{state="disabled"}', disabled],
      ['{state="deletion_pending"}', pendingDeletion],
    ]),
    line(
      "gng_exports",
      "Exporte nach Status",
      "gauge",
      byStatus.map((r) => [`{status="${r.status}"}`, r.n] as [string, number]),
    ),
    line("gng_exports_goodnotes_total", "Fertige Exporte mit Wunschformat .goodnotes", "gauge", [
      ["", requestedGoodnotes],
    ]),
    line("gng_exports_pdf_fallback_total", "Davon als PDF-Fallback ausgeliefert", "gauge", [
      ["", fallback],
    ]),
    line(
      "gng_export_fallback_ratio",
      "Anteil PDF-Fallback an fertigen .goodnotes-Exporten (0..1)",
      "gauge",
      [["", fallbackRatio(requestedGoodnotes, fallback)]],
    ),
    line("gng_exports_pdf_requested_total", "Exporte mit Wunschformat PDF", "gauge", [
      ["", pdfRequested],
    ]),
    line("gng_exports_overflow_total", "Exporte mit Textüberlauf", "gauge", [["", overflowing]]),
    line("gng_data_exports_pending", "Laufende Datenexporte", "gauge", [["", pendingDataExports]]),
    line(
      "gng_http_requests_total",
      "HTTP-Anfragen nach Statusklasse seit Start",
      "counter",
      Object.entries(h.byClass).map(([k, v]) => [`{status="${k}"}`, v] as [string, number]),
    ),
    line("gng_http_request_duration_seconds_sum", "Summe der Antwortzeiten", "counter", [
      ["", Number(h.durationSum.toFixed(3))],
    ]),
    line("gng_http_request_duration_seconds_count", "Anzahl gemessener Antworten", "counter", [
      ["", h.durationCount],
    ]),
  ].join("\n")}\n`;
}
