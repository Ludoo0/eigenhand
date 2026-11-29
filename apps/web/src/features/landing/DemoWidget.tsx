import { Download } from "lucide-react";
import { useDeferredValue, useEffect, useId, useMemo, useState } from "react";
import { ensureMathSupport } from "@/features/editor/engine";
import { cn } from "@/lib/utils";
import {
  clampText,
  DEMO_PAPERS,
  DEMO_PEN,
  DEMO_START_TEXT,
  type DemoPaperId,
  paperSpec,
  renderDemo,
} from "./demo-logic";
import { createDemoPdf, downloadPdf } from "./demo-pdf";
import { SheetSvg } from "./SheetSvg";

/** Die Demo-Insel (ADR-0025): Engine, Demo-Bibliothek und pdf-lib stecken in diesem lazy geladenen Chunk. */
export function DemoWidget({ maxChars }: { maxChars: number }): React.JSX.Element {
  const id = useId();
  const [text, setText] = useState(clampText(DEMO_START_TEXT, maxChars));
  const [paper, setPaper] = useState<DemoPaperId>("lined");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const deferred = useDeferredValue(text);
  // Formeln (1/2, 1*1, $…$) brauchen die Mathe-Unterstützung der Engine (MathJax, eigener Chunk). Sie wird
  // erst geladen, wenn der Text Formeln enthält; danach einmal neu rendern (sonst TeX-Rohtext wie „frac{1}{1}“).
  const [mathEpoch, setMathEpoch] = useState(0);
  useEffect(() => {
    let alive = true;
    void ensureMathSupport(deferred).then((loaded) => {
      if (alive && loaded) setMathEpoch((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, [deferred]);

  const result = useMemo(() => {
    void mathEpoch; // Abhängigkeit: nach dem Laden der Mathe-Unterstützung neu rendern
    try {
      return renderDemo(deferred, paper);
    } catch (e) {
      console.warn("Demo-Vorschau fehlgeschlagen", e);
      return null;
    }
  }, [deferred, paper, mathEpoch]);

  const download = async () => {
    if (!result) return;
    setBusy(true);
    setError(null);
    try {
      downloadPdf(await createDemoPdf(result.ink));
    } catch (e) {
      console.warn("Demo-PDF fehlgeschlagen", e);
      setError("Die PDF konnte nicht erzeugt werden. Bitte versuche es noch einmal.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-6">
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-text`} className="text-small font-semibold">
            Dein Text
          </label>
          <textarea
            id={`${id}-text`}
            data-testid="demo-text"
            rows={7}
            maxLength={maxChars}
            value={text}
            onChange={(e) => setText(clampText(e.target.value, maxChars))}
            className="box-border w-full resize-y rounded-md border border-border bg-bg p-3 text-base leading-6 text-text"
          />
          <span
            data-testid="demo-count"
            className="self-end text-small text-muted"
            aria-live="polite"
          >
            {text.length} / {maxChars} Zeichen
          </span>
        </div>
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="pb-2 text-small font-semibold">Papier</legend>
          <div className="flex gap-1.5 rounded-md bg-surface-2 p-1">
            {DEMO_PAPERS.map((p) => (
              <button
                key={p.id}
                type="button"
                data-testid={`demo-paper-${p.id}`}
                aria-pressed={paper === p.id}
                onClick={() => setPaper(p.id)}
                className={cn(
                  "min-h-11 flex-1 rounded-sm text-body font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                  paper === p.id ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </fieldset>
        <button
          type="button"
          data-testid="demo-download"
          onClick={() => void download()}
          disabled={!result || busy}
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-md bg-brand-ink px-6 font-semibold text-accent-fg outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60"
        >
          <Download className="size-5" aria-hidden="true" />
          {busy ? "Erzeuge PDF …" : "Als PDF herunterladen"}
        </button>
        {error && (
          <p role="alert" className="text-small text-danger">
            {error}
          </p>
        )}
        <p className="text-small text-muted">
          Dein Text verlässt deinen Browser nicht. Es wird nichts gespeichert.
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-2.5">
        <div
          data-testid="demo-preview"
          className="overflow-hidden rounded-lg border border-border bg-paper shadow-md"
          style={{ aspectRatio: "148 / 210" }}
        >
          {result && (
            <SheetSvg
              page={result.page}
              paper={paperSpec(paper)}
              penColor={DEMO_PEN.color}
              penWidthMm={DEMO_PEN.widthMm}
              label="Vorschau der Seite in synthetischer Beispielschrift"
            />
          )}
        </div>
        {result?.overflow && (
          <p
            data-testid="demo-overflow"
            role="status"
            className="rounded-md bg-warning/15 px-3 py-2 text-small font-medium text-text"
          >
            Der Rest deines Textes passt nicht mehr auf die Seite und wird abgeschnitten.
          </p>
        )}
        <p className="text-small text-muted">
          Vorschau DIN A5 · synthetische Beispielschrift, nicht die Handschrift einer Person.
        </p>
      </div>
    </div>
  );
}
