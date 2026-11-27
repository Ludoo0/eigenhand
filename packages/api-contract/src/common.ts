import { z } from "zod";

/** UUID (v7 erzeugt, hier nur das Format geprüft; REQ-API-007). */
export const Uuid = z.uuid();
export type Uuid = z.infer<typeof Uuid>;

export const IsoDateTime = z.iso.datetime();
export type IsoDateTime = z.infer<typeof IsoDateTime>;

/** Cursor-Pagination (REQ-API-030). */
export const PageQuery = z.object({
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type PageQuery = z.infer<typeof PageQuery>;

/** Hilfsfunktion: Listenantwort mit items und nextCursor. */
export const paginated = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });
export type Paginated<T> = { items: T[]; nextCursor: string | null };

export const HexColor = z.string().regex(/^#[0-9a-f]{6}$/i);
export type HexColor = z.infer<typeof HexColor>;

export const PenWidth = z.enum(["fine", "medium", "bold"]);
export type PenWidth = z.infer<typeof PenWidth>;

export const PenSpec = z.object({
  color: HexColor,
  width: PenWidth,
});
export type PenSpec = z.infer<typeof PenSpec>;

export const DEFAULT_PEN: PenSpec = { color: "#1f2a44", width: "medium" };

export const PageFormat = z.object({
  size: z.enum(["A4", "A5"]),
  orientation: z.enum(["portrait", "landscape"]),
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
});
export type PageFormat = z.infer<typeof PageFormat>;

/** Pfadparameter :id. */
export const IdParam = z.object({ id: Uuid });
export type IdParam = z.infer<typeof IdParam>;

/** Leerer Body bzw. leere Antwort. */
export const Empty = z.object({});
export type Empty = z.infer<typeof Empty>;
