import { CircleHelp } from "lucide-react";
import type { ReactNode } from "react";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { MathHelp } from "./MathHelp.tsx";
import { MathSnippets } from "./MathSnippets.tsx";
import { conversionSummary, type MarkdownConversion } from "./markdown-hint.ts";
import {
  findMathRegions,
  highlightSegments,
  type MathRegionKind,
  withMarkdownRegions,
  withOverflowRegions,
} from "./math-regions.ts";

const HELP: { syntax: string; text: string }[] = [
  { syntax: "# Überschrift", text: "Große Überschrift" },
  { syntax: "## Überschrift", text: "Kleinere Überschrift, unterstrichen" },
  { syntax: "- Punkt", text: "Aufzählung (auch 1. Punkt für Nummern)" },
  { syntax: "a) Text", text: "Aufgabe mit Buchstaben" },
  { syntax: "---", text: "Strich über die ganze Breite" },
  { syntax: ">>", text: "Neue Seite (allein in einer Zeile)" },
  { syntax: "__unterstrichen__  ~~durchgestrichen~~", text: "Hervorheben" },
];

const MARK_CLASS: Record<MathRegionKind | "markdown" | "overflow" | "colon", string> = {
  overflow: "bg-danger/30 underline decoration-danger decoration-wavy underline-offset-2",
  markdown: "bg-warning/30",
  auto: "bg-accent/15",
  latex: "bg-accent/25",
  display: "bg-accent/25",
  rechnen: "bg-accent/10",
  colon: "bg-warning/50 underline decoration-warning decoration-2 underline-offset-2",
};

interface Props {
  value: string;
  onChange: (v: string) => void;
  footer: ReactNode;
  /** Vom Parser umgewandelte Markdown-Stellen (Hinweis + Hervorhebung) */
  markdown?: MarkdownConversion[];
  /** Nicht untergebrachte Textbereiche (Arbeitsblatt-Feld), rot markiert */
  overflow?: readonly { start: number; end: number }[];
}

export function TextPane({ value, onChange, footer, markdown = [], overflow }: Props) {
  const [help, setHelp] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  const regions = useMemo(() => findMathRegions(value), [value]);
  const segments = useMemo(
    () =>
      highlightSegments(
        value,
        withOverflowRegions(withMarkdownRegions(regions, markdown), overflow ?? []),
      ),
    [value, regions, markdown, overflow],
  );
  const mdSummary = conversionSummary(markdown);
  const colonCount = useMemo(() => regions.reduce((n, r) => n + r.colons.length, 0), [regions]);

  /** Fügt ein Snippet an der Cursorposition ein; `|` im Snippet markiert die Cursor-Zielposition. */
  const insert = (snippet: string) => {
    const el = areaRef.current;
    const caret = snippet.indexOf("|");
    const text = caret >= 0 ? snippet.slice(0, caret) + snippet.slice(caret + 1) : snippet;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    onChange(value.slice(0, start) + text + value.slice(end));
    const pos = start + (caret >= 0 ? caret : text.length);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };

  return (
    <section aria-label="Text" className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3">
      <div className="relative flex items-center justify-between">
        <label htmlFor="editor-source" className="text-small font-medium">
          Dein Text
        </label>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="editor-help"
          aria-label="Hilfe zur Schreibweise"
          aria-expanded={help}
          aria-controls="editor-help-popover"
          onClick={() => setHelp((h) => !h)}
        >
          <CircleHelp />
        </Button>
        {help && (
          <div
            id="editor-help-popover"
            role="dialog"
            aria-label="Hilfe zur Schreibweise"
            className="absolute top-full right-0 z-20 mt-1 max-h-96 w-full max-w-md overflow-auto rounded-lg border border-border bg-popover p-4 text-popover-foreground shadow-md"
            onKeyDown={(e) => e.key === "Escape" && setHelp(false)}
          >
            <p className="mb-2 text-small text-muted">So schreibst du Text:</p>
            <dl className="flex flex-col gap-3">
              {HELP.map((h) => (
                <div key={h.syntax}>
                  <dt>
                    <code className="block whitespace-pre rounded bg-surface-2 px-2 py-1 font-mono text-mono">
                      {h.syntax}
                    </code>
                  </dt>
                  <dd className="mt-1 text-small text-muted">{h.text}</dd>
                </div>
              ))}
            </dl>
            <MathHelp />
          </div>
        )}
      </div>
      <MathSnippets onInsert={insert} />
      <div className="relative min-h-48 flex-1 rounded-lg border border-border bg-surface focus-within:ring-2 focus-within:ring-ring">
        <div
          ref={backdropRef}
          aria-hidden="true"
          data-testid="editor-highlight"
          className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words p-3 font-mono text-mono text-transparent [scrollbar-gutter:stable]"
        >
          {segments.map((s, i) =>
            s.kind ? (
              <mark
                key={`${i}:${s.text.length}`}
                data-math={s.kind === "markdown" || s.kind === "overflow" ? undefined : s.kind}
                data-markdown={s.kind === "markdown" ? "" : undefined}
                data-overflow={s.kind === "overflow" ? "" : undefined}
                className={`rounded-sm text-transparent ${MARK_CLASS[s.kind]}`}
              >
                {s.text}
              </mark>
            ) : (
              <span key={`${i}:${s.text.length}`}>{s.text}</span>
            ),
          )}
          {"\n "}
        </div>
        <textarea
          ref={areaRef}
          id="editor-source"
          data-testid="editor-source"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => {
            if (backdropRef.current) backdropRef.current.scrollTop = e.currentTarget.scrollTop;
          }}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="Tippe oder füge hier deinen Text ein …"
          className="relative size-full resize-none bg-transparent p-3 font-mono text-mono outline-none [scrollbar-gutter:stable]"
        />
      </div>
      <p data-testid="math-regions" aria-live="polite" className="text-small text-muted">
        {regions.length === 0
          ? "Keine Mathe-Stellen erkannt."
          : `${regions.length} Mathe-${regions.length === 1 ? "Stelle" : "Stellen"} erkannt (blau markiert).`}
        {colonCount > 0 && (
          <span data-testid="math-colon-hint">
            {" "}
            Ein <mark className={`rounded-sm px-0.5 ${MARK_CLASS.colon}`}>:</mark> zwischen Ziffern
            mit Leerzeichen zwischen Ziffern gilt als „geteilt“. Ohne Leerzeichen („12:30“) bleibt
            es ein Doppelpunkt im Text.
          </span>
        )}
      </p>
      {mdSummary && (
        <p data-testid="markdown-hint" role="status" className="text-small text-muted">
          <mark className={`rounded-sm px-0.5 ${MARK_CLASS.markdown}`}>Hinweis</mark> {mdSummary}{" "}
          (gelb markiert). Die Handschrift setzt nur einfachen Text.
        </p>
      )}
      {footer}
    </section>
  );
}
