import { Button } from "@/components/ui/button";
import { tx } from "@/i18n";

/** `|` markiert die Cursorposition nach dem Einfügen. */
export const MATH_SNIPPETS: { id: string; label: string; title: string; snippet: string }[] = [
  { id: "frac", label: "a/b", title: tx.editor.fraction, snippet: "|/" },
  { id: "pow", label: "x²", title: tx.editor.power, snippet: "^|" },
  { id: "sub", label: "x₁", title: tx.editor.index, snippet: "_|" },
  { id: "sqrt", label: "√", title: tx.editor.root, snippet: "sqrt(|)" },
  { id: "dot", label: "·", title: tx.editor.timesDot, snippet: " * " },
  { id: "div", label: ":", title: tx.editor.divided, snippet: " : " },
  { id: "le", label: "≤", title: tx.editor.lessEqual, snippet: " <= " },
  { id: "ge", label: "≥", title: tx.editor.greaterEqual, snippet: " >= " },
  { id: "latex", label: "$…$", title: tx.editor.formula, snippet: "$|$" },
  {
    id: "rechnen",
    label: tx.editor.arithmetic,
    title: tx.editor.writtenArithmetic,
    snippet: "```rechnen\n  |\n+ \n-----\n  \n```\n",
  },
];

/** Einfüge-Leiste für Mathe (REQ-UX Mathe-Hilfe): große Tippflächen für den Finger. */
export function MathSnippets({ onInsert }: { onInsert: (snippet: string) => void }) {
  return (
    <div
      role="toolbar"
      aria-label={tx.editor.insertMath}
      data-testid="math-snippets"
      className="flex flex-wrap gap-1.5"
    >
      {MATH_SNIPPETS.map((s) => (
        <Button
          key={s.id}
          type="button"
          variant="outline"
          size="sm"
          data-testid={`snippet-${s.id}`}
          title={s.title}
          aria-label={s.title}
          className="min-h-11 min-w-11 font-mono"
          // pointerdown verhindert, dass das Textfeld den Fokus (und die Auswahl) verliert
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => onInsert(s.snippet)}
        >
          {s.label}
        </Button>
      ))}
    </div>
  );
}
