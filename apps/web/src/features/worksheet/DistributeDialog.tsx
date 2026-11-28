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
          <DialogTitle>Text für mehrere Felder einfügen</DialogTitle>
          <DialogDescription>
            Alle Antworten auf einmal einfügen, zum Beispiel aus einer anderen App. Jede Antwort
            beginnt mit der Nummer des Feldes auf dem Blatt. Zeilen ohne Nummer gehören noch zur
            Antwort davor.
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-md bg-surface-2 p-3 text-small" data-testid="ws-distribute-example">
          <p className="mb-1 font-medium">Beispiel</p>
          <pre className="whitespace-pre-wrap font-mono text-mono">
            {"1: Paris\n2: 48\n3: Weil die Seine dort fließt."}
          </pre>
          <p className="mt-1 text-muted">
            Feld 1 bekommt „Paris“, Feld 2 bekommt „48“, Feld 3 den ganzen Satz.
          </p>
        </div>
        <textarea
          data-testid="ws-distribute-input"
          aria-label="Text mit Feldnummern"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={7}
          placeholder={"1: Paris\n2: 48\n3: Weil …"}
          className="w-full rounded-md border border-input bg-surface-2 p-3 font-mono text-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div data-testid="ws-distribute-preview" aria-live="polite" className="text-small">
          {text.trim() === "" ? (
            <p className="text-muted">Sobald du etwas einfügst, siehst du hier, was wohin kommt.</p>
          ) : (
            <>
              {entries.length === 0 ? (
                <p className="text-danger">Keine Zeile mit Feldnummer gefunden.</p>
              ) : (
                <ul className="grid gap-1">
                  {entries.map(([n, id]) => (
                    <li key={id}>
                      <strong>Feld {n}:</strong> {short(result.texts[id] ?? "")}
                    </li>
                  ))}
                </ul>
              )}
              {result.unmatchedNumbers.length > 0 && (
                <p className="mt-2 text-warning" data-testid="ws-distribute-unmatched">
                  Kein Feld für die Nummer {result.unmatchedNumbers.join(", ")}.
                </p>
              )}
              {result.duplicateNumbers.length > 0 && (
                <p className="mt-2 text-warning" data-testid="ws-distribute-duplicates">
                  Doppelte Nummer {result.duplicateNumbers.join(", ")}: die Texte werden
                  aneinandergehängt.
                </p>
              )}
              {result.unassignedFieldIds.length > 0 && entries.length > 0 && (
                <p className="mt-2 text-muted" data-testid="ws-distribute-unassigned">
                  {result.unassignedFieldIds.length}{" "}
                  {result.unassignedFieldIds.length === 1 ? "Feld bleibt" : "Felder bleiben"} leer.
                </p>
              )}
              {result.ignoredPrefix && (
                <p className="mt-2 text-warning">
                  Text vor der ersten Nummer wird ignoriert: „{short(result.ignoredPrefix)}“
                </p>
              )}
              {overwrites > 0 && (
                <p className="mt-2 text-muted">{overwrites} vorhandene Texte werden ersetzt.</p>
              )}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => props.onOpenChange(false)}>
            Abbrechen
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
            In die Felder einfügen
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
