import type { Arg } from "../arg";
export const home = {
  newWorksheet: "Neues Arbeitsblatt",
  newDocument: "Neues Dokument",
  empty: "Noch keine Dokumente",
  emptyText:
    "Lege ein Dokument an, tippe einen Text und lass ihn in deiner Handschrift erscheinen.",
  createFirst: "Erstes Dokument anlegen",
  deleteLabel: (a: Arg) => `„${a}“ löschen`,
  deleteConfirm: "Dokument wirklich löschen?",
};
