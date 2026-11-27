/**
 * Austauschformate (Spec 08 §3, ADR-0007).
 * Alle Längen in Millimetern, Ursprung oben links, y wächst nach unten.
 */
import { z } from "zod";

/** Ein Abtastpunkt. x/y in mm relativ zum Bezugssystem (Seite bzw. Probenfeld). */
export const Point = z.object({
  x: z.number(),
  y: z.number(),
  /** ms seit Strichbeginn */
  t: z.number().nonnegative(),
  /** Druck 0–1 (PointerEvent.pressure) */
  p: z.number().min(0).max(1).optional(),
  /** Neigung in Grad */
  tiltX: z.number().min(-90).max(90).optional(),
  tiltY: z.number().min(-90).max(90).optional(),
});
export type Point = z.infer<typeof Point>;

export const Stroke = z.object({
  id: z.string().uuid().optional(),
  points: z.array(Point).min(1).max(5000),
  /** Nominale Breite in mm (Export: eine Breite pro Strich, Spec 06). */
  widthMm: z.number().positive().max(5).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i)
    .optional(),
});
export type Stroke = z.infer<typeof Stroke>;

export const Lineatur = z.enum(["L1", "L2", "L3", "L4", "adult"]);
export type Lineatur = z.infer<typeof Lineatur>;

export const PaperSpec = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("blank") }),
  z.object({ kind: z.literal("ruled"), lineatur: Lineatur, marginMm: z.number().default(0) }),
  z.object({
    kind: z.literal("squared"),
    cellMm: z.number().default(5),
    marginMm: z.number().default(0),
  }),
  z.object({ kind: z.literal("dotted"), pitchMm: z.number().default(5) }),
]);
export type PaperSpec = z.infer<typeof PaperSpec>;

export const PageBackground = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("paper"), paper: PaperSpec }),
  z.object({
    kind: z.literal("worksheet"),
    worksheetId: z.string().uuid(),
    pageIndex: z.number().int().nonnegative(),
  }),
]);
export type PageBackground = z.infer<typeof PageBackground>;

export const Page = z.object({
  id: z.string().uuid(),
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  background: PageBackground,
  strokes: z.array(Stroke),
});
export type Page = z.infer<typeof Page>;

/** Zwischenformat zwischen Engine und Export (ADR-0007). */
export const InkDocument = z.object({
  formatVersion: z.literal(1),
  id: z.string().uuid(),
  title: z.string(),
  pages: z.array(Page).min(1).max(200),
  pen: z.object({ color: z.string(), widthMm: z.number() }),
  provenance: z.object({
    engineVersion: z.string(),
    libraryId: z.string().uuid(),
    seed: z.number().int(),
    generatedAt: z.string().datetime(),
  }),
});
export type InkDocument = z.infer<typeof InkDocument>;

const BBox = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const Anchor = z.object({ x: z.number(), y: z.number() });

/** Glyphen: normalisiert, Einheit = x-Höhe, Grundlinie y = 0, y nach unten. */
export const GlyphVariant = z.object({
  id: z.string().uuid(),
  strokes: z.array(Stroke),
  advance: z.number().positive(),
  entry: Anchor.nullable(),
  exit: Anchor.nullable(),
  bbox: BBox,
});
export type GlyphVariant = z.infer<typeof GlyphVariant>;

export const Glyph = z.object({
  key: z.string().min(1).max(8),
  kind: z.enum(["char", "ligature", "math_symbol"]),
  variants: z.array(GlyphVariant).min(1),
});
export type Glyph = z.infer<typeof Glyph>;

/**
 * Profil-Metriken aus den Kontrollsätzen (Spec 02 §4 Schritt 6). Hier definiert, damit
 * `ink-core` nicht von der Engine abhängt; `ProfileMetrics` in `@gng/handwriting-engine`
 * ist dieser Typ.
 */
export const ProfileMetrics = z.object({
  /** Wortabstand Mittelwert/σ in mm, null = keine auswertbaren Sätze */
  wordSpacingMm: z.object({ mean: z.number(), sigma: z.number() }).nullable(),
  /** Zeilen-Drift in mm über eine 180-mm-Zeile, null = nicht messbar */
  lineDriftMm: z.number().nullable(),
  /** Schreibtempo in mm/s, null = nicht messbar */
  speedMmPerS: z.number().nullable(),
  /** mittlere Strichbreite in mm (Schätzung) */
  meanStrokeWidthMm: z.number(),
  sentencesUsed: z.number().int().nonnegative(),
  sentencesTotal: z.number().int().nonnegative(),
});
export type ProfileMetrics = z.infer<typeof ProfileMetrics>;

export const GlyphLibrary = z.object({
  id: z.string().uuid(),
  profileId: z.string().uuid(),
  version: z.number().int().positive(),
  engineVersion: z.string(),
  contentHash: z.string(),
  metrics: z.object({
    xHeightMm: z.number(),
    ascenderRatio: z.number(),
    descenderRatio: z.number(),
    meanSlantDeg: z.number(),
    meanStrokeWidthMm: z.number(),
    /** Profil-Metriken aus den Kontrollsätzen (optional; ältere Bibliotheken haben keine) */
    profile: ProfileMetrics.optional(),
  }),
  glyphs: z.array(Glyph),
});
export type GlyphLibrary = z.infer<typeof GlyphLibrary>;
