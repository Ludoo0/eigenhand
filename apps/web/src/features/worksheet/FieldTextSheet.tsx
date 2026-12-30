/**
 * Texteingabe je Feld (REQ-PAP-031) als Sheet von unten: Vorheriges/Nächstes Feld, Enter springt in einzeiligen
 * Feldern weiter, Autofokus beim Öffnen und Wechseln. Überlauf rot mit Lösungsangeboten (REQ-PAP-034).
 */
import { MIN_FIELD_X_HEIGHT_MM } from "@gng/api-contract";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { fmtDecimal, tx } from "@/i18n";
import { TextPane } from "../editor/TextPane.tsx";

export interface FieldTextSheetProps {
  /** ID des Feldes (Fokus wird bei Wechsel neu gesetzt) */
  fieldId: string;
  number: number;
  total: number;
  kindLabel: string;
  /** Enter springt weiter (Zeile/Lücke) statt Zeilenumbruch */
  singleLine: boolean;
  /** „3 von 12 Feldern ausgefüllt“ */
  progress: string;
  text: string;
  onText: (v: string) => void;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  /** Anzahl nicht untergebrachter Zeichen (0/undefined = passt) */
  overflowChars: number;
  /** Nicht untergebrachte Textbereiche (rot markiert) */
  overflowSpans?: readonly { start: number; end: number }[];
  /** Größte x-Höhe, bei der der Text passt (null = auch mit Minimum nicht) */
  shrinkTo: number | null;
  /** Gesetzte x-Höhe dieses Feldes (undefined = Dokumentwert) */
  xHeightMm: number | undefined;
  onShrink: (xHeightMm: number) => void;
  onResetXHeight: () => void;
  onEnlarge: () => void;
  onClose: () => void;
}

const fmt = (n: number): string => fmtDecimal(n);

export function FieldTextSheet(p: FieldTextSheetProps) {
  const over = p.overflowChars > 0;
  const root = useRef<HTMLElement>(null);

  // Autofokus beim Öffnen und beim Wechsel des Feldes (iPad: Tastatur bleibt offen)
  useEffect(() => {
    root.current?.querySelector("textarea")?.focus({ preventScroll: true });
  }, [p.fieldId]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing &&
      p.singleLine &&
      e.target instanceof HTMLTextAreaElement
    ) {
      e.preventDefault();
      if (p.onNext) p.onNext();
      else p.onClose();
    }
  };

  return (
    <section
      ref={root}
      data-testid="ws-text-sheet"
      aria-label={tx.worksheet.textForField(p.number)}
      onKeyDown={onKeyDown}
      className="flex max-h-[60%] min-h-0 shrink-0 flex-col border-t border-border bg-surface shadow-lg"
    >
      <div className="flex flex-wrap items-center gap-x-2 border-b border-border px-3 py-1">
        <Button
          variant="outline"
          size="sm"
          data-testid="ws-text-prev"
          disabled={!p.onPrev}
          onClick={() => p.onPrev?.()}
        >
          <ChevronLeft aria-hidden="true" />
          {tx.worksheet.previous}
        </Button>
        <h2 className="text-h2" data-testid="ws-text-title">
          {tx.common.field} {p.number}{" "}
          <span className="text-small font-normal text-muted">
            {tx.common.of} {p.total}
          </span>
          <span className="ml-2 text-small font-normal text-muted">({p.kindLabel})</span>
        </h2>
        <Button
          variant="outline"
          size="sm"
          data-testid="ws-text-next"
          disabled={!p.onNext}
          onClick={() => p.onNext?.()}
        >
          {tx.worksheet.nextField}
          <ChevronRight aria-hidden="true" />
        </Button>
        {p.xHeightMm !== undefined && (
          <span
            className="rounded-md bg-surface-2 px-2 py-0.5 text-small"
            data-testid="ws-xheight-badge"
          >
            {tx.worksheet.letterSize} {fmt(p.xHeightMm)} mm
            <button
              type="button"
              className="ml-2 min-h-11 text-accent underline-offset-4 hover:underline"
              onClick={p.onResetXHeight}
              data-testid="ws-xheight-reset"
            >
              {tx.worksheet.reset}
            </button>
          </span>
        )}
        <span
          data-testid="ws-text-progress"
          className="ml-auto hidden text-small text-muted md:inline"
        >
          {p.progress}
        </span>
        <Button size="sm" data-testid="ws-text-close" onClick={p.onClose}>
          {tx.common.done}
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto" data-testid="ws-text-pane">
        <TextPane
          value={p.text}
          onChange={p.onText}
          overflow={p.overflowSpans}
          footer={
            over ? (
              <div
                role="alert"
                data-testid="ws-overflow"
                className="flex flex-wrap items-center gap-2 border-t border-danger bg-danger/10 px-3 py-2 text-small"
              >
                <AlertTriangle className="size-4 shrink-0 text-danger" aria-hidden="true" />
                <span className="font-medium text-danger">
                  {tx.worksheet.tooLongFieldA} {p.overflowChars} {tx.worksheet.tooLongFieldB}
                </span>
                {p.shrinkTo !== null ? (
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="ws-shrink"
                    onClick={() => p.onShrink(p.shrinkTo as number)}
                  >
                    {tx.worksheet.shrink}
                    {fmt(p.shrinkTo)} mm)
                  </Button>
                ) : (
                  <span className="text-muted">
                    {tx.worksheet.smallestA}
                    {fmt(MIN_FIELD_X_HEIGHT_MM)} {tx.worksheet.smallestB}
                  </span>
                )}
                <Button size="sm" variant="outline" data-testid="ws-enlarge" onClick={p.onEnlarge}>
                  {tx.worksheet.enlarge}
                </Button>
              </div>
            ) : null
          }
        />
      </div>
    </section>
  );
}
