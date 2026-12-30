import { Stroke } from "@gng/ink-core";
import { z } from "zod";
import { IsoDateTime, Uuid } from "./common.ts";
import { Job } from "./exports.ts";

/** Schlüssel der Vorlagen-Sets; identisch zu `TemplateSetKey` in `@gng/handwriting-engine` (templates.ts). */
export const SAMPLE_SET_KEYS = [
  "basis",
  "verbindungen",
  "saetze",
  "saetze_en",
  "mathe",
  "griechisch",
  "zeichen",
] as const;
export const SampleSetKey = z.enum(SAMPLE_SET_KEYS);
export type SampleSetKey = z.infer<typeof SampleSetKey>;

export const SampleTemplate = z.object({
  key: z.string(),
  version: z.number().int().positive(),
  title: z.string(),
  description: z.string(),
  cellCount: z.number().int().nonnegative(),
  /** Pflicht-Set (Basis, Kontrollsätze, Mathe) oder optional; fehlt bei älteren Servern. */
  required: z.boolean().optional(),
  /** Phase, ab der das Set angeboten wird (Basis 1, Mathe/Griechisch 2). */
  phase: z.number().int().min(1).max(5).optional(),
});
export type SampleTemplate = z.infer<typeof SampleTemplate>;

export const SampleTemplateList = z.object({ items: z.array(SampleTemplate) });
export type SampleTemplateList = z.infer<typeof SampleTemplateList>;

export const SessionStatus = z.enum(["open", "completed", "abandoned"]);
export type SessionStatus = z.infer<typeof SessionStatus>;

export const CreateSampleSessionBody = z.object({
  templateKey: z.string().min(1).max(64),
});
export type CreateSampleSessionBody = z.infer<typeof CreateSampleSessionBody>;

/** Feldgeometrie in mm (Spec 08 §2.2, sample_cells.guide). */
export const CellGuide = z.object({
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  baselineMm: z.number(),
  xHeightMm: z.number().positive(),
});
export type CellGuide = z.infer<typeof CellGuide>;

/**
 * Zellschlüssel `<fieldKey>:<n>`, z. B. `basis.a:0` oder `basis.::0` (fieldKey darf `:` enthalten).
 * Geteilt wird am LETZTEN `:` (siehe `parseCellKey`). Länge 3–64, keine Leerzeichen.
 */
export const CELL_KEY_REGEX = /^\S+:\d+$/;
export const CellKey = z.string().min(3).max(64).regex(CELL_KEY_REGEX);
export type CellKey = z.infer<typeof CellKey>;

/** Zerlegt einen Zellschlüssel am letzten `:`; `null`, wenn er ungültig ist. */
export function parseCellKey(key: string): { fieldKey: string; variant: number } | null {
  if (!CellKey.safeParse(key).success) return null;
  const i = key.lastIndexOf(":");
  return { fieldKey: key.slice(0, i), variant: Number(key.slice(i + 1)) };
}

export const CellQuality = z.object({
  valid: z.boolean(),
  issues: z.array(z.string()),
  stats: z.record(z.string(), z.number()),
});
export type CellQuality = z.infer<typeof CellQuality>;

export const SampleCell = z.object({
  /** Format `<fieldKey>:<n>`, z. B. `basis.a:0` (max. 64 Zeichen) */
  cellKey: CellKey,
  /** Soll-Zeichen bzw. Soll-Text */
  label: z.string(),
  guide: CellGuide,
  strokes: z.array(Stroke),
  /** Mindestanzahl Varianten für dieses Feld (fieldKey) */
  minVariants: z.number().int().nonnegative(),
  /** Qualitätsprüfung (Spec 02) */
  quality: CellQuality.nullable(),
  updatedAt: IsoDateTime.nullable(),
});
export type SampleCell = z.infer<typeof SampleCell>;

export const SampleSession = z.object({
  id: Uuid,
  profileId: Uuid,
  templateKey: z.string(),
  templateVersion: z.number().int().positive(),
  status: SessionStatus,
  cells: z.array(SampleCell),
  createdAt: IsoDateTime,
  completedAt: IsoDateTime.nullable(),
});
export type SampleSession = z.infer<typeof SampleSession>;

/** PUT einer Zelle, idempotent (REQ-API-033). Max. 512 KB wird serverseitig geprüft. */
export const CellStrokesBody = z.object({
  strokes: z.array(Stroke).max(200),
  device: z.object({
    pointerType: z.enum(["pen", "touch", "mouse"]),
    userAgent: z.string().max(300),
    /** devicePixelRatio des Geräts */
    dpr: z.number().positive().optional(),
    /** Millimeter pro CSS-Pixel im Schreibfeld */
    mmPerPx: z.number().positive().optional(),
    /** Größe des Schreibfelds in CSS-Pixeln [Breite, Höhe] */
    canvasPx: z.tuple([z.number().positive(), z.number().positive()]).optional(),
  }),
});
export type CellStrokesBody = z.infer<typeof CellStrokesBody>;

export const CellParams = z.object({
  id: Uuid,
  cellKey: CellKey,
});
export type CellParams = z.infer<typeof CellParams>;

/** Antwort auf complete: 202 mit Job (glyphs.build). */
export const CompleteSessionResponse = Job;
export type CompleteSessionResponse = z.infer<typeof CompleteSessionResponse>;

export const GlyphLibraryVersion = z.object({
  id: Uuid,
  version: z.number().int().positive(),
  engineVersion: z.string(),
  contentHash: z.string(),
  active: z.boolean(),
  createdAt: IsoDateTime,
});
export type GlyphLibraryVersion = z.infer<typeof GlyphLibraryVersion>;

export const GlyphLibraryVersionList = z.object({ items: z.array(GlyphLibraryVersion) });
export type GlyphLibraryVersionList = z.infer<typeof GlyphLibraryVersionList>;

export const ActivateVersionParams = z.object({
  id: Uuid,
  v: z.coerce.number().int().positive(),
});
export type ActivateVersionParams = z.infer<typeof ActivateVersionParams>;

export const PatchGlyphVariantBody = z.object({ enabled: z.boolean() });
export type PatchGlyphVariantBody = z.infer<typeof PatchGlyphVariantBody>;

export const GlyphVariantState = z.object({
  id: Uuid,
  enabled: z.boolean(),
  /** Neuer ETag der Bibliothek */
  libraryContentHash: z.string(),
});
export type GlyphVariantState = z.infer<typeof GlyphVariantState>;
