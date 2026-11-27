import { PaperSpec } from "@gng/ink-core";
import { z } from "zod";
import { IsoDateTime, Uuid } from "./common.ts";

/** Render-Parameter eines Profils (Spec 08 §2.2). */
export const RenderParams = z.object({
  /** Ordentlichkeit 0..1 */
  neatness: z.number().min(0).max(1),
  sizeScale: z.number().min(0.5).max(2),
  slantDeg: z.number().min(-45).max(45),
  spacingScale: z.number().min(0.5).max(2),
  /** Ermüdung 0..1 */
  fatigue: z.number().min(0).max(1),
});
export type RenderParams = z.infer<typeof RenderParams>;

export const DEFAULT_RENDER_PARAMS: RenderParams = {
  neatness: 0.7,
  sizeScale: 1,
  slantDeg: 0,
  spacingScale: 1,
  fatigue: 0,
};

/** Händigkeit des Schreibenden (Spec 02): steuert Hinweise im Recorder (Handballen) und Defaults; null = nicht angegeben. */
export const Handedness = z.enum(["left", "right"]);
export type Handedness = z.infer<typeof Handedness>;

export const Profile = z.object({
  id: Uuid,
  displayName: z.string().min(1).max(60),
  gradeLevel: z.number().int().min(1).max(13).nullable(),
  handedness: Handedness.nullable().default(null),
  defaultPaper: PaperSpec,
  renderParams: RenderParams,
  activeLibraryId: Uuid.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Profile = z.infer<typeof Profile>;

export const CreateProfileBody = z.object({
  displayName: z.string().trim().min(1).max(60),
  gradeLevel: z.number().int().min(1).max(13).nullable().default(null),
  handedness: Handedness.nullable().default(null),
  defaultPaper: PaperSpec.default({ kind: "blank" }),
  renderParams: RenderParams.default(DEFAULT_RENDER_PARAMS),
});
export type CreateProfileBody = z.infer<typeof CreateProfileBody>;

export const PatchProfileBody = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  gradeLevel: z.number().int().min(1).max(13).nullable().optional(),
  handedness: Handedness.nullable().optional(),
  defaultPaper: PaperSpec.optional(),
  renderParams: RenderParams.partial().optional(),
});
export type PatchProfileBody = z.infer<typeof PatchProfileBody>;

/** Abdeckung der Glyphenbibliothek (Spec 08 §2.2). */
export const CoverageEntry = z.object({
  key: z.string(),
  variants: z.number().int().nonnegative(),
  /** Soll-Anzahl Varianten laut Vorlage */
  wanted: z.number().int().positive(),
});
export type CoverageEntry = z.infer<typeof CoverageEntry>;

export const Coverage = z.object({
  libraryId: Uuid.nullable(),
  /** 0..1 */
  ratio: z.number().min(0).max(1),
  missing: z.array(z.string()),
  sparse: z.array(CoverageEntry),
  /** Abdeckung je Vorlagen-Set (setId = z. B. `basis`, `mathe`) */
  bySet: z.record(
    z.string(),
    z.object({
      captured: z.number().int().nonnegative(),
      required: z.number().int().nonnegative(),
      ratio: z.number().min(0).max(1),
    }),
  ),
});
export type Coverage = z.infer<typeof Coverage>;

export const ProfileDetail = Profile.extend({
  coverage: Coverage,
  activeLibraryVersion: z.number().int().positive().nullable(),
});
export type ProfileDetail = z.infer<typeof ProfileDetail>;
