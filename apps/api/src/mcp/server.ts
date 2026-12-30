/**
 * MCP-Werkzeuge (ADR-0026): Dokumente lesen, anlegen und ändern. Kein Löschen, kein Export, kein Zugriff auf
 * Handschriftproben. Pro Anfrage entsteht ein Server, der fest an einen Nutzer gebunden ist.
 */
import {
  DEFAULT_PEN,
  DocumentLayout,
  type McpScope,
  PenSpec,
  ProblemCode,
  serverTextEn,
  Uuid,
} from "@gng/api-contract";
import type { PaperSpec } from "@gng/ink-core";
import { parse } from "@gng/markup";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Db } from "../db/index.ts";
import { ProblemError } from "../errors.ts";
import { iso } from "../http.ts";
import {
  createDocument,
  documentOut,
  getDocumentOr404,
  listDocuments,
  patchDocument,
} from "../services/documents.ts";
import { getProfileOr404, listProfiles } from "../services/profiles.ts";
import { NOTATION_HELP } from "./notation.ts";

export interface McpContext {
  db: Db;
  accountId: string;
  scope: McpScope;
  appUrl: URL;
}

const INSTRUCTIONS = `Eigenhand turns typed text into the user's own handwriting and exports it for Goodnotes.

- A document has a title, a text in a light markup, a paper type and a handwriting profile.
- Before writing a text for the first time, call get_notation_help: math and structure have their own notation.
- create_document makes a new document. update_document replaces the title or the whole text; it needs the revision from get_document, so that edits the user made meanwhile are never overwritten.
- Give the user the returned url. They check the result in the app and export it there. Deleting and exporting are not possible here.
- Documents on worksheets have text per field. Their text can be read here, but only be changed in the app.`;

const TEXT_MAX = 50_000;
const Title = z.string().trim().min(1).max(120);
const Text = z.string().max(TEXT_MAX);
const PAPERS: Record<"blank" | "ruled" | "squared" | "dotted", PaperSpec> = {
  blank: { kind: "blank" },
  ruled: { kind: "ruled", lineatur: "adult", marginMm: 0 },
  squared: { kind: "squared", cellMm: 5, marginMm: 0 },
  dotted: { kind: "dotted", pitchMm: 5 },
};

const ok = (data: unknown): CallToolResult => ({
  content: [
    { type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) },
  ],
});
const fail = (message: string): CallToolResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

/** Erwartete Fehler werden zu Werkzeug-Fehlern mit Klartext, alles andere bleibt ohne Details. */
async function run(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ProblemError) {
      const title = serverTextEn(err.title);
      return fail(
        err.code === ProblemCode.documentRevisionConflict
          ? `${title} Read it again with get_document and apply the change to the current text.`
          : title,
      );
    }
    console.error("mcp tool failed", err);
    return fail("Internal error in the Eigenhand server.");
  }
}

type DocumentOut = Awaited<ReturnType<typeof documentOut>>;
const isWorksheet = (d: DocumentOut) => d.pages.some((p) => p.background.kind === "worksheet");

export function createMcpServer({ db, accountId, scope, appUrl }: McpContext): McpServer {
  const server = new McpServer(
    { name: "eigenhand", title: "Eigenhand", version: "1.0.0" },
    { instructions: INSTRUCTIONS },
  );

  const docUrl = (id: string, worksheet: boolean) =>
    new URL(`/documents/${id}${worksheet ? "/worksheet" : ""}`, appUrl).href;

  const summary = (d: DocumentOut) => ({
    id: d.id,
    title: d.title,
    revision: d.revision,
    profileId: d.profileId,
    pageCount: d.pages.length,
    updatedAt: d.updatedAt,
    url: docUrl(d.id, isWorksheet(d)),
  });
  /** Hinweise des Parsers, z. B. nicht unterstützte LaTeX-Befehle. */
  const written = (d: DocumentOut) => {
    const warnings = parse(d.source).warnings.map((w) => serverTextEn(w.message));
    return ok({ ...summary(d), ...(warnings.length > 0 && { warnings }) });
  };

  const readOnly = { readOnlyHint: true, openWorldHint: false } as const;

  server.registerTool(
    "list_profiles",
    {
      title: "List handwriting profiles",
      description:
        "List the handwriting profiles. ready=false means no handwriting has been recorded yet, so documents have no strokes.",
      annotations: readOnly,
    },
    () =>
      run(async () =>
        ok(
          (await listProfiles(db, accountId)).map((p) => ({
            id: p.id,
            name: p.displayName,
            defaultPaper: p.defaultPaper.kind,
            ready: p.activeLibraryId !== null,
          })),
        ),
      ),
  );

  server.registerTool(
    "list_documents",
    {
      title: "List documents",
      description:
        "List documents, most recently changed first, without their text. Pass nextCursor as cursor for more.",
      inputSchema: {
        profileId: Uuid.optional().describe("Only documents of this profile"),
        limit: z.number().int().min(1).max(100).default(25),
        cursor: z.string().min(1).max(512).optional(),
      },
      annotations: readOnly,
    },
    (args) =>
      run(async () => {
        const page = await listDocuments(db, accountId, args);
        return ok({
          items: page.items.map((d) => ({
            id: d.id,
            title: d.title,
            profileId: d.profileId,
            pageCount: d.pageCount,
            updatedAt: d.updatedAt,
            url: docUrl(d.id, d.worksheetId !== undefined),
          })),
          nextCursor: page.nextCursor,
        });
      }),
  );

  server.registerTool(
    "get_document",
    {
      title: "Read document",
      description: "Read one document with its full text and current revision.",
      inputSchema: { id: Uuid },
      annotations: readOnly,
    },
    ({ id }) =>
      run(async () => {
        const row = await getDocumentOr404(db, accountId, id);
        const d = await documentOut(db, accountId, row);
        const worksheet = isWorksheet(d);
        return ok({
          ...summary(d),
          createdAt: iso(row.createdAt),
          kind: worksheet ? "worksheet" : "text",
          text: d.source,
          ...(worksheet && { fieldTexts: d.fieldTexts }),
        });
      }),
  );

  server.registerTool(
    "get_notation_help",
    {
      title: "Look up the notation",
      description:
        "Explains the text notation: headings, lists, underline, page breaks, fractions, formulas and written arithmetic. Read it before writing a text.",
      annotations: readOnly,
    },
    async () => ok(NOTATION_HELP),
  );

  if (scope !== "write") return server;

  server.registerTool(
    "create_document",
    {
      title: "Create document",
      description:
        "Create a new document with a text. Returns its url for the user and warnings about unsupported notation.",
      inputSchema: {
        title: Title,
        text: Text.describe("Text in Eigenhand notation, see get_notation_help"),
        profileId: Uuid.optional().describe("Needed only if there is more than one profile"),
        paper: z
          .enum(["blank", "ruled", "squared", "dotted"])
          .optional()
          .describe("Default: the profile's paper"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    ({ title, text, profileId, paper }) =>
      run(async () => {
        let profile: Awaited<ReturnType<typeof getProfileOr404>> | undefined;
        if (profileId) profile = await getProfileOr404(db, accountId, profileId);
        else {
          const all = await listProfiles(db, accountId);
          if (all.length > 1)
            return fail(
              `There are several profiles, please pass profileId: ${all.map((p) => `${p.displayName} (${p.id})`).join(", ")}`,
            );
          profile = all[0];
        }
        if (!profile)
          return fail(
            "There is no handwriting profile yet. The user has to create one in the app first.",
          );
        const d = await createDocument(
          db,
          accountId,
          {
            profileId: profile.id,
            title,
            background: { kind: "paper", paper: paper ? PAPERS[paper] : profile.defaultPaper },
            pen: DEFAULT_PEN,
            layout: DocumentLayout.parse({}),
          },
          text,
        );
        return written(d);
      }),
  );

  server.registerTool(
    "update_document",
    {
      title: "Update document",
      description:
        "Replace the title and/or the whole text of a document. Read it with get_document first and pass its revision.",
      inputSchema: {
        id: Uuid,
        revision: z.number().int().nonnegative().describe("revision from get_document"),
        title: Title.optional(),
        text: Text.optional().describe("The complete new text, not only the changed part"),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    ({ id, revision, title, text }) =>
      run(async () => {
        if (title === undefined && text === undefined)
          return fail("Nothing to change: pass title or text.");
        const before = await documentOut(db, accountId, await getDocumentOr404(db, accountId, id));
        if (text !== undefined && isWorksheet(before))
          return fail("Texts on worksheets can only be changed in the app.");
        return written(
          await patchDocument(db, accountId, id, {
            revision,
            ...(title !== undefined && { title }),
            ...(text !== undefined && { source: text }),
          }),
        );
      }),
  );

  return server;
}
