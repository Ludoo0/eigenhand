/** Feldliste im Modus „Felder anpassen“ (Spec 01 §5.5): Reihenfolge, gelöschte Felder, Felder neu erkennen. */
import type { Field, FieldKind } from "@gng/api-contract";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Ellipsis,
  RefreshCw,
  Trash2,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { tx } from "@/i18n";
import { cn } from "@/lib/utils";
import { KIND_HINT, KIND_LABEL, KIND_ORDER } from "./field-kind.ts";

export { KIND_LABEL };

const snippet = (t: string | undefined): string => {
  const s = (t ?? "").replace(/\s+/g, " ").trim();
  if (!s) return tx.worksheet.stillEmpty;
  return s.length > 28 ? `${s.slice(0, 28)}…` : s;
};

export interface FieldListProps {
  fields: Field[];
  rejected: Field[];
  texts: Readonly<Record<string, string>>;
  selectedId: string | null;
  overflowIds: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onMove: (id: string, delta: number) => void;
  onRestore: (id: string) => void;
  /** Öffnet die Rückfrage „Felder neu erkennen?“ */
  onReload: () => void;
  reloading: boolean;
}

export function FieldList(p: FieldListProps) {
  return (
    <aside
      data-testid="ws-field-list"
      aria-label={tx.worksheet.fields}
      className="flex min-h-0 w-full flex-col border-border bg-surface lg:w-80 lg:border-l"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-2">
        <h2 className="mr-auto px-1 text-small font-medium">{tx.worksheet.fieldOrder}</h2>
        <Button
          size="sm"
          variant="outline"
          data-testid="ws-reload"
          onClick={p.onReload}
          disabled={p.reloading}
        >
          <RefreshCw className={cn(p.reloading && "animate-spin")} aria-hidden="true" />
          {tx.worksheet.redetect}
        </Button>
      </div>

      <ol className="min-h-0 flex-1 overflow-auto" data-testid="ws-fields">
        {p.fields.length === 0 && (
          <li className="p-4 text-small text-muted" data-testid="ws-fields-empty">
            {tx.worksheet.noFields}
          </li>
        )}
        {p.fields.map((f, i) => {
          const sel = f.id === p.selectedId;
          const over = p.overflowIds.has(f.id);
          return (
            <li
              key={f.id}
              data-testid={`ws-row-${f.id}`}
              data-selected={sel || undefined}
              className={cn("border-b border-border", sel && "bg-accent/10")}
            >
              <div className="flex items-center">
                <button
                  type="button"
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => p.onSelect(f.id)}
                  aria-current={sel || undefined}
                >
                  <span
                    className={cn(
                      "grid size-7 shrink-0 place-items-center rounded-full text-small font-semibold text-accent-fg",
                      over ? "bg-danger" : "bg-accent",
                    )}
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate">
                      {KIND_LABEL[f.kind]} · {snippet(p.texts[f.id])}
                    </span>
                    {over && (
                      <span className="block text-small text-danger">
                        {tx.worksheet.textTooLong}
                      </span>
                    )}
                  </span>
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={tx.worksheet.moveUp(i + 1)}
                  data-testid={`ws-up-${f.id}`}
                  disabled={i === 0}
                  onClick={() => p.onMove(f.id, -1)}
                >
                  <ChevronUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={tx.worksheet.moveDown(i + 1)}
                  data-testid={`ws-down-${f.id}`}
                  disabled={i === p.fields.length - 1}
                  onClick={() => p.onMove(f.id, 1)}
                >
                  <ChevronDown />
                </Button>
              </div>
            </li>
          );
        })}
      </ol>

      {p.rejected.length > 0 && (
        <details className="border-t border-border" data-testid="ws-rejected">
          <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-small text-muted">
            {tx.worksheet.deletedFields}
            {p.rejected.length})
          </summary>
          <ul>
            {p.rejected.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 px-3 text-small">
                <span className="truncate">
                  {KIND_LABEL[f.kind]} {tx.worksheet.dotPage} {f.pageIndex + 1}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid={`ws-restore-${f.id}`}
                  onClick={() => p.onRestore(f.id)}
                >
                  <Undo2 aria-hidden="true" />
                  {tx.worksheet.restore}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {p.overflowIds.size > 0 && (
        <p className="flex items-center gap-2 border-t border-border bg-danger/10 px-3 py-2 text-small">
          <AlertTriangle className="size-4 shrink-0 text-danger" aria-hidden="true" />
          {tx.worksheet.tooLongA} {p.overflowIds.size}{" "}
          {p.overflowIds.size === 1 ? tx.worksheet.fieldDative : tx.worksheet.fieldsDative}{" "}
          {tx.worksheet.tooLongB}
        </p>
      )}
    </aside>
  );
}

/** Aktionen für das gewählte Feld (über der Seite, auch im schmalen Layout erreichbar). */
export function SelectionBar(p: {
  field: Field;
  number: number;
  onKind: (kind: FieldKind) => void;
  onDelete: () => void;
}) {
  const f = p.field;
  return (
    <div
      data-testid="ws-selection-bar"
      className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2"
    >
      <span className="text-small font-medium">
        {tx.common.field} {p.number} {tx.worksheet.selected}
      </span>
      <span className="text-small text-muted">{tx.worksheet.dragHint}</span>
      <Button
        size="sm"
        variant="outline"
        data-testid="ws-delete"
        className="ml-auto"
        onClick={p.onDelete}
      >
        <Trash2 className="text-danger" aria-hidden="true" />
        {tx.common.delete}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon"
            variant="outline"
            data-testid="ws-kind-menu"
            aria-label={tx.worksheet.moreFor(p.number, KIND_LABEL[f.kind])}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="px-3 py-1 text-small text-muted">
            {tx.worksheet.howToWrite}
          </DropdownMenuLabel>
          {KIND_ORDER.map((k) => (
            <DropdownMenuItem
              key={k}
              data-testid={`ws-kind-${k}`}
              onSelect={() => p.onKind(k)}
              className="items-start"
            >
              <Check
                className={cn("mt-0.5", k === f.kind ? "opacity-100" : "opacity-0")}
                aria-hidden="true"
              />
              <span className="grid">
                <span>{KIND_LABEL[k]}</span>
                <span className="text-small text-muted">{KIND_HINT[k]}</span>
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
