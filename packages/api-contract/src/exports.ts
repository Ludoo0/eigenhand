import { z } from "zod";
import { IsoDateTime, Uuid } from "./common.ts";
import { FieldOverflow } from "./worksheets.ts";

export const JobKind = z.enum([
  "export",
  "worksheet.analyze",
  "worksheet.rectify",
  "glyphs.build",
  "account.export",
  "account.delete",
  "account.purge_expired",
  "profile.purge_samples",
]);
export type JobKind = z.infer<typeof JobKind>;

export const JobStatus = z.enum(["queued", "running", "succeeded", "failed"]);
export type JobStatus = z.infer<typeof JobStatus>;

export const Job = z.object({
  id: Uuid,
  kind: JobKind,
  status: JobStatus,
  progress: z.number().min(0).max(1).nullable(),
  resultRef: z.object({ type: z.string(), id: Uuid }).nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type Job = z.infer<typeof Job>;

/**
 * Server-Sent Event für den Job-Fortschritt (/jobs/:id/events).
 * SSE-Feld `event:` ist `status` (Statuswechsel) oder `done` (Ende, Stream schließt danach);
 * `data:` ist das JSON dieses Schemas. `progress` kommt als unbenanntes `message`-Event.
 */
export const JobEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("progress"), jobId: Uuid, progress: z.number().min(0).max(1) }),
  z.object({ type: z.literal("status"), jobId: Uuid, job: Job }),
  z.object({ type: z.literal("done"), jobId: Uuid, job: Job }),
]);
export type JobEvent = z.infer<typeof JobEvent>;

export const ExportFormat = z.enum(["goodnotes", "pdf"]);
export type ExportFormat = z.infer<typeof ExportFormat>;

export const ExportStatus = z.enum(["queued", "running", "ready", "failed", "expired"]);
export type ExportStatus = z.infer<typeof ExportStatus>;

export const CreateExportBody = z.object({
  format: ExportFormat,
});
export type CreateExportBody = z.infer<typeof CreateExportBody>;

/** Warnung zu einem Export (Spec 06): Export gelingt, aber nicht verlustfrei. */
export const ExportWarningCode = z.enum([
  "overflow",
  "missing_glyph",
  "math_unsupported",
  "fallback_font",
  "field_overflow",
  /** Text für ein Feld, das es nicht mehr gibt oder abgelehnt wurde (`fieldId` gesetzt) */
  "unknown_field",
]);
export type ExportWarningCode = z.infer<typeof ExportWarningCode>;

export const ExportWarning = z.object({
  code: ExportWarningCode,
  message: z.string().max(300),
  /** 0-basierte Seite, falls zuordenbar */
  pageIndex: z.number().int().nonnegative().nullable().default(null),
  /** Arbeitsblatt-Feld, auf das sich die Warnung bezieht (z. B. field_overflow, missing_glyph im Feldtext) */
  fieldId: Uuid.nullable().optional(),
});
export type ExportWarning = z.infer<typeof ExportWarning>;

export const Export = z.object({
  id: Uuid,
  documentId: Uuid,
  requestedFormat: ExportFormat,
  /** Tatsächlich erzeugtes Format (kann bei Fallback pdf sein). */
  format: ExportFormat.nullable(),
  /** z. B. validation_failed:missing_attachment_event, export_disabled */
  fallbackReason: z.string().nullable(),
  /** Nicht-fatale Hinweise (Textüberlauf, fehlende Glyphen, Mathe nicht darstellbar). */
  warnings: z.array(ExportWarning).default([]),
  /** Überlauf je Arbeitsblatt-Feld (fehlt/leer bei Papier-Dokumenten); zu jedem Eintrag gibt es eine Warnung `field_overflow` */
  fieldOverflows: z.array(FieldOverflow).optional(),
  /** true, wenn Text über die letzte Seite bzw. ein Feld hinausragte und gekürzt/umbrochen wurde. */
  overflow: z.boolean().default(false),
  /** Dokument-Revision zum Zeitpunkt des Exports (Reproduzierbarkeit zusammen mit libraryId und seed). */
  documentRevision: z.number().int().nonnegative().nullable().default(null),
  libraryId: Uuid,
  seed: z.number().int(),
  sizeBytes: z.number().int().nonnegative().nullable(),
  status: ExportStatus,
  jobId: Uuid.nullable(),
  expiresAt: IsoDateTime,
  createdAt: IsoDateTime,
});
export type Export = z.infer<typeof Export>;

/** 202 Accepted: Export und zugehöriger Job. */
export const CreateExportResponse = z.object({ export: Export, job: Job });
export type CreateExportResponse = z.infer<typeof CreateExportResponse>;

/** Antwort der Jobs-startenden Endpunkte (Datenexport, Löschung, complete usw.). */
export const AcceptedJob = z.object({ job: Job });
export type AcceptedJob = z.infer<typeof AcceptedJob>;
