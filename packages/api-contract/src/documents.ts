import { PageBackground, PaperSpec } from "@gng/ink-core";
import { z } from "zod";
import { DEFAULT_PEN, IsoDateTime, PageFormat, PenSpec, Uuid } from "./common.ts";
import { DocumentLayout, emptyDocumentLayout } from "./layout.ts";
import { FieldOptionsMap } from "./worksheets.ts";

/** Hintergrund beim Anlegen: Papier oder Arbeitsblatt (Seitenindex ergibt sich aus der Reihenfolge). */
export const CreateDocumentBackground = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("paper"), paper: PaperSpec }),
  z.object({
    kind: z.literal("worksheet"),
    worksheetId: Uuid,
    /** Beim Anlegen weggelassen: alle Seiten des Arbeitsblatts; bei `POST /documents/:id/pages` Pflicht */
    pageIndex: z.number().int().nonnegative().optional(),
  }),
]);
export type CreateDocumentBackground = z.infer<typeof CreateDocumentBackground>;

/**
 * Zusatzseiten hinter einem Arbeitsblatt (REQ-PAP-041): `count` leere Seiten mit dem Papier `paper`
 * (liniert oder kariert) im Format der letzten Arbeitsblattseite. Später lassen sich weitere Seiten über
 * `POST /documents/:id/pages` anhängen.
 */
export const WorksheetExtraPages = z.object({
  count: z.number().int().min(1).max(10),
  paper: PaperSpec,
});
export type WorksheetExtraPages = z.infer<typeof WorksheetExtraPages>;

export const CreateDocumentBody = z
  .object({
    profileId: Uuid,
    title: z.string().trim().max(120).default(""),
    background: CreateDocumentBackground,
    /** Nur mit `background.kind = "worksheet"` */
    extraPages: WorksheetExtraPages.optional(),
    pen: PenSpec.default(DEFAULT_PEN),
    /** Schrift & Layout pro Dokument (Standard: leer = Profilwerte) */
    layout: DocumentLayout.default(emptyDocumentLayout),
  })
  .refine((b) => b.extraPages === undefined || b.background.kind === "worksheet", {
    path: ["extraPages"],
    message: "extraPages gibt es nur bei Arbeitsblatt-Dokumenten",
  });
export type CreateDocumentBody = z.infer<typeof CreateDocumentBody>;

/** Optimistic Locking über revision (REQ-API-032). */
export const PatchDocumentBody = z.object({
  revision: z.number().int().nonnegative(),
  title: z.string().trim().max(120).optional(),
  /** Markup-Quelltext, siehe Spec 03 */
  source: z.string().max(50_000).optional(),
  /** Arbeitsblatt-Modus: Text je Feld-ID. Ersetzt die gespeicherte Map als Ganzes (wie `source`). */
  fieldTexts: z.record(Uuid, z.string().max(5_000)).optional(),
  /**
   * Optionen je Feld („kleiner schreiben“), Schlüssel = Feld-ID. Ersetzt die gespeicherte Map als Ganzes.
   * Speicherung: neue Spalte `documents.field_options jsonb not null default '{}'` (additive Migration).
   */
  fieldOptions: FieldOptionsMap.optional(),
  seed: z
    .number()
    .int()
    .min(0)
    .max(2 ** 31 - 1)
    .optional(),
  pen: PenSpec.optional(),
  /** Papier für alle Seiten des Dokuments (Seiten-Hintergrund) */
  paper: PaperSpec.optional(),
  /** Seitenformat für alle Seiten */
  format: PageFormat.optional(),
  /**
   * Schrift & Layout, ersetzt das gespeicherte Layout als Ganzes (kein Merge: die UI sendet den
   * vollständigen Stand). `null` oder `{}` = zurücksetzen auf Profilwerte; Feld weglassen = unverändert.
   */
  layout: DocumentLayout.nullable().optional(),
});
export type PatchDocumentBody = z.infer<typeof PatchDocumentBody>;

export const DocumentPage = z.object({
  id: Uuid,
  position: z.number().int().nonnegative(),
  format: PageFormat,
  background: PageBackground,
});
export type DocumentPage = z.infer<typeof DocumentPage>;

export const DocumentSummary = z.object({
  id: Uuid,
  profileId: Uuid,
  title: z.string(),
  pageCount: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  /** Gesetzt bei Arbeitsblatt-Dokumenten (Abzeichen in der Liste) */
  worksheetId: Uuid.optional(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type DocumentSummary = z.infer<typeof DocumentSummary>;

export const Document = z.object({
  id: Uuid,
  profileId: Uuid,
  title: z.string(),
  source: z.string(),
  fieldTexts: z.record(Uuid, z.string()),
  fieldOptions: FieldOptionsMap.optional(),
  seed: z.number().int(),
  pen: PenSpec,
  /** Schrift & Layout pro Dokument; `{}` bei Altdokumenten */
  layout: DocumentLayout.default(emptyDocumentLayout),
  libraryId: Uuid.nullable(),
  /** Engine-Version des letzten Renderings (ADR-0008) */
  engineVersion: z.string().nullable(),
  /** Version der Glyphenbibliothek des letzten Renderings (ADR-0008) */
  libraryVersion: z.number().int().positive().nullable(),
  revision: z.number().int().nonnegative(),
  pages: z.array(DocumentPage),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Document = z.infer<typeof Document>;

export const ListDocumentsQuery = z.object({
  profileId: Uuid.optional(),
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListDocumentsQuery = z.infer<typeof ListDocumentsQuery>;

export const AddPageBody = z
  .object({
    background: CreateDocumentBackground,
    format: PageFormat.optional(),
    /** Einfügeposition, Standard: am Ende */
    position: z.number().int().nonnegative().optional(),
  })
  .refine((b) => b.background.kind !== "worksheet" || b.background.pageIndex !== undefined, {
    path: ["background", "pageIndex"],
    message: "pageIndex ist für Arbeitsblattseiten Pflicht",
  });
export type AddPageBody = z.infer<typeof AddPageBody>;

export const PatchPageBody = z.object({
  paper: PaperSpec.optional(),
  position: z.number().int().nonnegative().optional(),
  format: PageFormat.optional(),
});
export type PatchPageBody = z.infer<typeof PatchPageBody>;

export const PageParams = z.object({ id: Uuid, pageId: Uuid });
export type PageParams = z.infer<typeof PageParams>;
