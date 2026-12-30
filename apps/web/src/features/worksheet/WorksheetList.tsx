/** Eigene Arbeitsblätter mit Löschen; `worksheet.in_use` (409) wird freundlich erklärt. */
import { FileText, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { tx } from "@/i18n";
import { isApiError } from "@/lib/api";
import { useDeleteWorksheet, useWorksheets } from "./api.ts";

/** Meldung für ein fehlgeschlagenes Löschen. */
export function deleteWorksheetMessage(e: unknown, usedBy: number): string {
  if (isApiError(e) && (e.status === 409 || e.code === "worksheet.in_use"))
    return usedBy === 1
      ? tx.worksheet.inUseOne
      : tx.worksheet.inUseMany(usedBy > 1 ? `${usedBy} ` : "");
  return tx.worksheet.deleteFailed;
}

export function WorksheetList() {
  const q = useWorksheets();
  const del = useDeleteWorksheet();
  const items = q.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <section data-testid="worksheet-list" className="mt-10" aria-labelledby="ws-list-title">
      <h2 id="ws-list-title" className="mb-3 text-h2">
        {tx.worksheet.worksheets}
      </h2>
      <ul className="grid gap-2">
        {items.map((w) => (
          <li
            key={w.id}
            data-testid={`worksheet-${w.id}`}
            className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3"
          >
            <FileText className="size-5 shrink-0 text-muted" aria-hidden="true" />
            <div className="min-w-0 flex-1 py-2">
              <p className="truncate">{w.originalName}</p>
              <p className="text-small text-muted">
                {w.pageCount} {w.pageCount === 1 ? tx.common.pageLower : tx.common.pagesLower}
                {w.usedByDocuments > 0 && tx.worksheet.usedIn(w.usedByDocuments)}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={tx.worksheet.deleteLabel(w.originalName)}
              data-testid={`worksheet-delete-${w.id}`}
              onClick={() => {
                if (!window.confirm(tx.worksheet.deleteConfirm)) return;
                del.mutate(w.id, {
                  onError: (e) => toast.error(deleteWorksheetMessage(e, w.usedByDocuments)),
                });
              }}
            >
              <Trash2 className="text-danger" aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
