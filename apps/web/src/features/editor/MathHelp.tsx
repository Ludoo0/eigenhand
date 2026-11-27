const SIMPLE: { syntax: string; text: string }[] = [
  { syntax: "3/4", text: "Bruch, gestapelt (mit Leerzeichen `3 / 4` bleibt es ein Schrägstrich)" },
  { syntax: "1 3/4", text: "Gemischte Zahl" },
  { syntax: "2^3   x^(n+1)", text: "Hochgestellt (Potenz)" },
  { syntax: "x_1   a_(n)", text: "Tiefgestellt (Index)" },
  { syntax: "sqrt(9)   root(3, 8)", text: "Wurzel" },
  { syntax: "3 * 4   3 x 4", text: "Mal, wird zum Malpunkt ·" },
  { syntax: "12 : 4", text: "Geteilt (Doppelpunkt zwischen Ziffern)" },
  { syntax: "<=  >=  !=  ->  =>", text: "Wird zu ≤ ≥ ≠ → ⇒" },
];

const RECHNEN = "```rechnen\n  345\n+ 128\n-----\n  473\n```";

/** Mathe-Teil der Schreibweisen-Hilfe (Spec 03 §4). */
export function MathHelp() {
  return (
    <div data-testid="math-help" className="mt-4 border-t border-border pt-3">
      <p className="mb-2 text-small text-muted">So schreibst du Mathe:</p>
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
          <dd className="mt-1 text-small text-muted">
            Mit Dollarzeichen erzwingst du Mathe (LaTeX), zum Beispiel für Komplexes. Mit \$
            schreibst du ein echtes Dollarzeichen.
          </dd>
        </div>
        <div>
          <dt>
            <code className="block whitespace-pre rounded bg-surface-2 px-2 py-1 font-mono text-mono">
              {RECHNEN}
            </code>
          </dt>
          <dd className="mt-1 text-small text-muted">
            Schriftlich rechnen, eine Ziffer pro Kästchen. Du gibst die Zahlen selbst ein, die App
            rechnet nichts aus.
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-small text-muted">
        Erkannte Mathe-Stellen sind im Textfeld blau hinterlegt. Ein Doppelpunkt, der als „geteilt“
        gelesen wird, ist gelb markiert.
      </p>
    </div>
  );
}
