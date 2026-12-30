import { tx } from "@/i18n";

const SIMPLE: { syntax: string; text: string }[] = [
  { syntax: "3/4", text: tx.editor.helpFraction },
  { syntax: "1 3/4", text: tx.editor.helpMixed },
  { syntax: "2^3   x^(n+1)", text: tx.editor.helpPower },
  { syntax: "x_1   a_(n)", text: tx.editor.helpIndex },
  { syntax: "sqrt(9)   root(3, 8)", text: tx.editor.root },
  { syntax: "3 * 4   3 x 4", text: tx.editor.helpTimes },
  { syntax: "12 : 4", text: tx.editor.helpDivide },
  { syntax: "<=  >=  !=  ->  =>", text: tx.editor.helpRelations },
];

const RECHNEN = "```rechnen\n  345\n+ 128\n-----\n  473\n```";

/** Mathe-Teil der Schreibweisen-Hilfe (Spec 03 §4). */
export function MathHelp() {
  return (
    <div data-testid="math-help" className="mt-4 border-t border-border pt-3">
      <p className="mb-2 text-small text-muted">{tx.editor.mathIntro}</p>
      <dl className="flex flex-col gap-3">
        {SIMPLE.map((h) => (
          <div key={h.syntax}>
            <dt>
              <code className="block whitespace-pre rounded bg-surface-2 px-2 py-1 font-mono text-mono">
                {h.syntax}
              </code>
            </dt>
            <dd className="mt-1 text-small text-muted">{h.text}</dd>
          </div>
        ))}
        <div>
          <dt>
            <code className="block whitespace-pre rounded bg-surface-2 px-2 py-1 font-mono text-mono">
              {"$\\frac{a+b}{2}$   $$ x^2 $$"}
            </code>
          </dt>
          <dd className="mt-1 text-small text-muted">{tx.editor.helpLatex}</dd>
        </div>
        <div>
          <dt>
            <code className="block whitespace-pre rounded bg-surface-2 px-2 py-1 font-mono text-mono">
              {RECHNEN}
            </code>
          </dt>
          <dd className="mt-1 text-small text-muted">{tx.editor.helpArithmetic}</dd>
        </div>
      </dl>
      <p className="mt-3 text-small text-muted">{tx.editor.helpColon}</p>
    </div>
  );
}
