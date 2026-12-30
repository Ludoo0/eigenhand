/** „Text auf Felder verteilen“ (REQ-PAP-032): Zeilen `1: …`, `2: …` ordnen sich den Feldnummern zu, mit Vorschau. */
import { distributeFieldTexts } from "@gng/markup";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { tx } from "@/i18n";

const short = (t: string): string => {
  const s = t.replace(/\s+/g, " ").trim();
  return s.length > 60 ? `${s.slice(0, 60)}…` : s;
};

export function DistributeDialog(props: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  orderedFieldIds: readonly string[];
  existing: Readonly<Record<string, string>>;
  onApply: (texts: Record<string, string>) => void;
}) {
  const [text, setText] = useState("");
  const result = useMemo(
    () => distributeFieldTexts(text, props.orderedFieldIds),
    [text, props.orderedFieldIds],
  );
  const entries = props.orderedFieldIds
    .map((id, i) => [i + 1, id] as const)
    .filter(([, id]) => result.texts[id] !== undefined);
  const overwrites = entries.filter(([, id]) => (props.existing[id] ?? "").trim() !== "").length;

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent data-testid="ws-distribute-dialog" className="max-h-[90dvh] overflow-auto">
        <DialogHeader>
          <DialogTitle>{tx.worksheet.pasteMany}</DialogTitle>
          <DialogDescription>{tx.worksheet.pasteManyText}</DialogDescription>
        </DialogHeader>
        <div className="rounded-md bg-surface-2 p-3 text-small" data-testid="ws-distribute-example">
          <p className="mb-1 font-medium">{tx.worksheet.example}</p>
          <pre className="whitespace-pre-wrap font-mono text-mono">{tx.worksheet.exampleText}</pre>
          <p className="mt-1 text-muted">{tx.worksheet.exampleExplain}</p>
        </div>
        <textarea
          data-testid="ws-distribute-input"
          aria-label={tx.worksheet.textWithNumbers}
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={7}
          placeholder={tx.worksheet.examplePlaceholder}
          className="w-full rounded-md border border-input bg-surface-2 p-3 font-mono text-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div data-testid="ws-distribute-preview" aria-live="polite" className="text-small">
          {text.trim() === "" ? (
            <p className="text-muted">{tx.worksheet.previewHint}</p>
          ) : (
            <>
              {entries.length === 0 ? (
                <p className="text-danger">{tx.worksheet.noNumbers}</p>
              ) : (
                <ul className="grid gap-1">
                  {entries.map(([n, id]) => (
                    <li key={id}>
                      <strong>
                        {tx.common.field} {n}:
                      </strong>{" "}
                      {short(result.texts[id] ?? "")}
                    </li>
                  ))}
                </ul>
              )}
              {result.unmatchedNumbers.length > 0 && (
                <p className="mt-2 text-warning" data-testid="ws-distribute-unmatched">
                  {tx.worksheet.noFieldFor} {result.unmatchedNumbers.join(", ")}.
                </p>
              )}
              {result.duplicateNumbers.length > 0 && (
                <p className="mt-2 text-warning" data-testid="ws-distribute-duplicates">
                  {tx.worksheet.duplicateNumber} {result.duplicateNumbers.join(", ")}
                  {tx.worksheet.duplicateText}
                </p>
              )}
              {result.unassignedFieldIds.length > 0 && entries.length > 0 && (
                <p className="mt-2 text-muted" data-testid="ws-distribute-unassigned">
                  {result.unassignedFieldIds.length}{" "}
                  {result.unassignedFieldIds.length === 1
                    ? tx.worksheet.fieldStays
                    : tx.worksheet.fieldsStay}{" "}
                  {tx.worksheet.emptyDot}
                </p>
              )}
              {result.ignoredPrefix && (
                <p className="mt-2 text-warning">
                  {tx.worksheet.ignoredPrefix}
                  {short(result.ignoredPrefix)}
                  {tx.worksheet.ignoredPrefixEnd}
                </p>
              )}
              {overwrites > 0 && (
                <p className="mt-2 text-muted">
                  {overwrites} {tx.worksheet.overwritten}
                </p>
              )}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => props.onOpenChange(false)}>
            {tx.common.cancel}
          </Button>
          <Button
            data-testid="ws-distribute-apply"
            disabled={entries.length === 0}
            onClick={() => {
              props.onApply(result.texts);
              setText("");
              props.onOpenChange(false);
            }}
          >
            {tx.worksheet.insertIntoFields}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
