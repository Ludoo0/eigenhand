import type { Arg } from "../arg";
import type { home as De } from "../de/home";

export const home: typeof De = {
  newWorksheet: "New worksheet",
  newDocument: "New document",
  empty: "No documents yet",
  emptyText: "Create a document, type some text and see it appear in your handwriting.",
  createFirst: "Create your first document",
  deleteLabel: (a: Arg) => `Delete “${a}”`,
  deleteConfirm: "Really delete this document?",
};
