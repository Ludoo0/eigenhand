/** Arbeitsblätter (Phase 3): skizziert, aber typisiert (Spec 07 §3.5, Spec 08 §2.3). */
import { z } from "zod";
import { IsoDateTime, PageQuery, Uuid } from "./common.ts";

export const AnalysisStatus = z.enum(["pending", "running", "done", "failed"]);
export type AnalysisStatus = z.infer<typeof AnalysisStatus>;

/**
 * Feldart (identisch mit dem DB-Enum `worksheet_fields.kind`).
 * - `line`: Schreiblinie, Text steht mit der Grundlinie auf der Feldunterkante
 * - `box`: Kästchen/Zelle (auch Ankreuz- und Ziffernkästchen)
 * - `gap`: kurze Lücke im Fließtext (Lückentext), Höhe = Zeilenhöhe
 * - `grid_area`: Freifläche über einem Karo-/Linienraster, der Text folgt dem Raster
 * - `free`: Freifläche ohne Raster, internes Zeilenraster der Engine
 * Abbildung der Erkennung (`FieldSuggestion` in Spec 05 §5) siehe Spec 05 §5 „Abbildung auf Feldarten“.
 */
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

const NormCoord = z.number().min(0).max(1);
/** Punkt normiert 0–1 relativ zur (EXIF-gedrehten) Seite, Ursprung oben links. */
export const NormPoint = z.object({ x: NormCoord, y: NormCoord });
export type NormPoint = z.infer<typeof NormPoint>;

/** Vorgeschlagene Seitenecken (Eckenerkennung, nur Foto-Seiten); Reihenfolge TL, TR, BR, BL. */
export const SuggestedCorners = z.object({
  corners: z.tuple([NormPoint, NormPoint, NormPoint, NormPoint]),
  confidence: z.number().min(0).max(1),
});
export type SuggestedCorners = z.infer<typeof SuggestedCorners>;

/** Eine horizontale Linie als Einrastkandidat (mm, Seitenkoordinaten). */
export const SnapLine = z.object({ y: z.number(), x1: z.number(), x2: z.number() });
export type SnapLine = z.infer<typeof SnapLine>;

/**
 * Einrastkandidaten einer Seite (REQ-PAP-033): erkannte Linien und Kästchen in mm. Der Client rastet
 * Feldkanten mit 2 mm Toleranz ein. Fehlt `snap`, wurde (noch) nichts erkannt.
 */
export const PageSnap = z.object({
  lines: z.array(SnapLine).max(2000),
  boxes: z.array(RectMm).max(2000),
});
export type PageSnap = z.infer<typeof PageSnap>;

/**
 * Seiten-Metadaten. Entspricht der DB-Struktur `PageMeta` (`widthMm`, `heightMm`, `hasVectorLines`), ohne
 * den internen `rasterKey` (Speicherschlüssel; Clients holen die Vorschau über `/pages/:n/image`).
 * `snap` ist eine additive Erweiterung von `pages_meta` (jsonb, keine Migration nötig).
 */
export const WorksheetPageMeta = z.object({
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  hasVectorLines: z.boolean(),
  snap: PageSnap.optional(),
  /** Nur bei Foto-Seiten gesetzt (true): Frontend zeigt den Entzerr-Editor */
  isPhoto: z.boolean().optional(),
  suggestedCorners: SuggestedCorners.optional(),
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
  /** Anzahl Dokumente, die dieses Arbeitsblatt verwenden (Löschen scheitert mit `worksheet.in_use`, solange > 0) */
  /** Kurzer deutscher Fehlertext bei `analysisStatus = failed` (ohne Dateiinhalte); DB-Spalte `analysis_error` */
  analysisError: z.string().max(300).optional(),
  usedByDocuments: z.number().int().nonnegative().default(0),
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

/** Listenansicht (Auswahl beim Anlegen eines Dokuments). Vorschau über `/worksheets/:id/pages/0/image?w=`. */
export const WorksheetSummary = z.object({
  id: Uuid,
  originalName: z.string(),
  mime: z.string(),
  pageCount: z.number().int().nonnegative(),
  analysisStatus: AnalysisStatus,
  usedByDocuments: z.number().int().nonnegative().default(0),
  createdAt: IsoDateTime,
});
export type WorksheetSummary = z.infer<typeof WorksheetSummary>;

export const ListWorksheetsQuery = PageQuery;
export type ListWorksheetsQuery = z.infer<typeof ListWorksheetsQuery>;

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

/**
 * Entzerren eines Foto-Arbeitsblatts (REQ-PAP-012). Die vier Ecken sind **normiert 0–1** relativ zur
 * Seitenbreite/-höhe des Originalbilds nach EXIF-Drehung (Ursprung oben links), nicht in Pixeln: Die
 * Vorschau kommt in beliebiger Breite (`?w=`), normierte Werte sind davon unabhängig, der Server rechnet
 * mit der echten Auflösung. Reihenfolge: oben links, oben rechts, unten rechts, unten links.
 * Nach dem Job läuft die Felderkennung automatisch erneut (`analysisStatus` wird wieder `pending`).
 */
export const RectifyBody = z.object({
  pageIndex: z.number().int().nonnegative().default(0),
  corners: z.tuple([NormPoint, NormPoint, NormPoint, NormPoint]),
  /** Zielformat; `auto` übernimmt das Seitenverhältnis der Ecken */
  target: z.enum(["a4", "a4_landscape", "auto"]).default("a4"),
  /** „Scan-Look“: adaptive Schwelle für den Hintergrund (Spec 05 §4.2); Original bleibt erhalten */
  scanLook: z.boolean().default(false),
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

/** Optionen pro Feld im Dokument (REQ-PAP-034 „kleiner schreiben“). Teil des Dokuments, nicht des Arbeitsblatts. */
export const MIN_FIELD_X_HEIGHT_MM = 2.2;
export const FieldOptions = z.object({
  /** x-Höhe in mm für dieses Feld (überschreibt die Dokument-/Profil-x-Höhe); min. 2,2 mm */
  xHeightMm: z.number().min(MIN_FIELD_X_HEIGHT_MM).max(12).optional(),
});
export type FieldOptions = z.infer<typeof FieldOptions>;

export const FieldOptionsMap = z.record(Uuid, FieldOptions);
export type FieldOptionsMap = z.infer<typeof FieldOptionsMap>;

/** Überlauf eines Feldes in Layout/Export (strukturiert, REQ-PAP-034). */
export const FieldOverflow = z.object({
  fieldId: Uuid,
  pageIndex: z.number().int().nonnegative(),
  /** Anzahl nicht mehr untergebrachter Zeichen */
  overflowChars: z.number().int().positive(),
  /** true: Mit kleinerer x-Höhe (≥ MIN_FIELD_X_HEIGHT_MM) könnte der Text passen */
  canShrink: z.boolean(),
});
export type FieldOverflow = z.infer<typeof FieldOverflow>;
