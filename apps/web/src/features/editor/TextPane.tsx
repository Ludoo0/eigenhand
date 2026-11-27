import { CircleHelp } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

const HELP: { syntax: string; text: string }[] = [
  { syntax: "# Überschrift", text: "Große Überschrift" },
  { syntax: "## Überschrift", text: "Kleinere Überschrift, unterstrichen" },
  { syntax: "- Punkt", text: "Aufzählung (auch 1. Punkt für Nummern)" },
  { syntax: "a) Text", text: "Aufgabe mit Buchstaben" },
  {
    syntax: "```rechnen\n  345\n+ 128\n-----\n  473\n```",
    text: "Schriftlich rechnen, Ziffern in Kästchen",
  },
  { syntax: "$$ \\frac{1}{2} $$", text: "Formel in eigener Zeile" },
  { syntax: "---", text: "Strich über die ganze Breite" },
  { syntax: ">>", text: "Neue Seite (allein in einer Zeile)" },
  { syntax: "__unterstrichen__  ~~durchgestrichen~~", text: "Hervorheben" },
];

interface Props {
  value: string;
  onChange: (v: string) => void;
  footer: ReactNode;
}

export function TextPane({ value, onChange, footer }: Props) {
  const [help, setHelp] = useState(false);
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
            <p className="mb-2 text-small text-muted">So schreibst du Text und Mathe:</p>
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
          </div>
        )}
      </div>
      <textarea
        id="editor-source"
        data-testid="editor-source"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder="Tippe oder füge hier deinen Text ein …"
        className="min-h-48 w-full flex-1 resize-none rounded-lg border border-border bg-surface p-3 font-mono text-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {footer}
    </section>
  );
}
