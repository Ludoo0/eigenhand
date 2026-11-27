/** Arbeitsblätter (Phase 3): skizziert, aber typisiert (Spec 07 §3.5, Spec 08 §2.3). */
import { z } from "zod";
import { IsoDateTime, Uuid } from "./common.ts";

export const AnalysisStatus = z.enum(["pending", "running", "done", "failed"]);
export type AnalysisStatus = z.infer<typeof AnalysisStatus>;

export const FieldKind = z.enum(["line", "box", "gap", "grid_area", "free"]);
export type FieldKind = z.infer<typeof FieldKind>;

export const FieldSource = z.enum(["detected", "manual"]);
export type FieldSource = z.infer<typeof FieldSource>;

export const FieldStatus = z.enum(["suggested", "confirmed", "rejected"]);
export type FieldStatus = z.infer<typeof FieldStatus>;

/** Rechteck in mm. */
export const RectMm = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
});
export type RectMm = z.infer<typeof RectMm>;

export const WorksheetPageMeta = z.object({
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  hasVectorLines: z.boolean(),
});
export type WorksheetPageMeta = z.infer<typeof WorksheetPageMeta>;

export const Worksheet = z.object({
  id: Uuid,
  originalName: z.string(),
  mime: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  pageCount: z.number().int().nonnegative(),
  pages: z.array(WorksheetPageMeta),
  analysisStatus: AnalysisStatus,
  createdAt: IsoDateTime,
});
export type Worksheet = z.infer<typeof Worksheet>;

export const Field = z.object({
  id: Uuid,
  worksheetId: Uuid,
  pageIndex: z.number().int().nonnegative(),
  kind: FieldKind,
  rect: RectMm,
  linePitchMm: z.number().positive().nullable(),
  source: FieldSource,
  status: FieldStatus,
  confidence: z.number().min(0).max(1).nullable(),
  orderIndex: z.number().int().nonnegative(),
});
export type Field = z.infer<typeof Field>;

export const FieldList = z.object({ items: z.array(Field) });
export type FieldList = z.infer<typeof FieldList>;

export const CreateFieldBody = z.object({
  pageIndex: z.number().int().nonnegative(),
  kind: FieldKind,
  rect: RectMm,
  linePitchMm: z.number().positive().nullable().optional(),
  orderIndex: z.number().int().nonnegative().optional(),
});
export type CreateFieldBody = z.infer<typeof CreateFieldBody>;

export const PatchFieldBody = z.object({
  kind: FieldKind.optional(),
  rect: RectMm.optional(),
  linePitchMm: z.number().positive().nullable().optional(),
  orderIndex: z.number().int().nonnegative().optional(),
  status: FieldStatus.optional(),
});
export type PatchFieldBody = z.infer<typeof PatchFieldBody>;

/** Vier Eckpunkte (Bildkoordinaten in Pixeln), Reihenfolge: oben links, oben rechts, unten rechts, unten links. */
export const RectifyBody = z.object({
  pageIndex: z.number().int().nonnegative().default(0),
  corners: z.tuple([
    z.object({ x: z.number(), y: z.number() }),
    z.object({ x: z.number(), y: z.number() }),
    z.object({ x: z.number(), y: z.number() }),
    z.object({ x: z.number(), y: z.number() }),
  ]),
});
export type RectifyBody = z.infer<typeof RectifyBody>;

export const PageImageQuery = z.object({
  w: z.coerce.number().int().min(64).max(4096).default(1024),
});
export type PageImageQuery = z.infer<typeof PageImageQuery>;

export const FieldParams = z.object({ id: Uuid, fieldId: Uuid });
export type FieldParams = z.infer<typeof FieldParams>;

export const PageImageParams = z.object({ id: Uuid, n: z.coerce.number().int().nonnegative() });
export type PageImageParams = z.infer<typeof PageImageParams>;

/** Upload ist multipart; das Formularfeld "file" wird serverseitig geprüft (Magic Bytes). */
export const UploadWorksheetResponse = z.object({
  worksheet: Worksheet,
  jobId: Uuid,
});
export type UploadWorksheetResponse = z.infer<typeof UploadWorksheetResponse>;
