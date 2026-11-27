import { Button } from "@/components/ui/button";

/** `|` markiert die Cursorposition nach dem Einfügen. */
export const MATH_SNIPPETS: { id: string; label: string; title: string; snippet: string }[] = [
  { id: "frac", label: "a/b", title: "Bruch", snippet: "|/" },
  { id: "pow", label: "x²", title: "Potenz", snippet: "^|" },
  { id: "sub", label: "x₁", title: "Index", snippet: "_|" },
  { id: "sqrt", label: "√", title: "Wurzel", snippet: "sqrt(|)" },
  { id: "dot", label: "·", title: "Malpunkt", snippet: " * " },
  { id: "div", label: ":", title: "Geteilt", snippet: " : " },
  { id: "le", label: "≤", title: "Kleiner gleich", snippet: " <= " },
  { id: "ge", label: "≥", title: "Größer gleich", snippet: " >= " },
  { id: "latex", label: "$…$", title: "Formel (LaTeX)", snippet: "$|$" },
  {
    id: "rechnen",
    label: "Rechnen",
    title: "Schriftlich rechnen",
    snippet: "```rechnen\n  |\n+ \n-----\n  \n```\n",
  },
];

/** Einfüge-Leiste für Mathe (REQ-UX Mathe-Hilfe): große Tippflächen für den Finger. */
export function MathSnippets({ onInsert }: { onInsert: (snippet: string) => void }) {
  return (
    <div
      role="toolbar"
      aria-label="Mathe einfügen"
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
