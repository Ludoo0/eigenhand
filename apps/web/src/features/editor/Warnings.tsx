import { AlertTriangle } from "lucide-react";

interface Props {
  missing: string[];
  overflow: boolean;
  /** Nicht unterstützte LaTeX-Befehle (werden als Text gesetzt) */
  texWarnings?: string[];
  onFixChar: (chars: string[]) => void;
}

export function Warnings({ missing, overflow, texWarnings = [], onFixChar }: Props) {
  const none = missing.length === 0 && !overflow && texWarnings.length === 0;
  return (
    <div data-testid="warnings" aria-live="polite" className="flex flex-col gap-2">
      {none && <p className="text-small text-muted">Alles in Ordnung.</p>}
      {missing.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="flex items-center gap-1.5 text-small text-muted">
            <AlertTriangle className="size-4 text-warning" aria-hidden="true" />
            {missing.length === 1
              ? "1 Zeichen fehlt in deiner Handschrift. Tippe darauf, um es zu schreiben:"
              : `${missing.length} Zeichen fehlen in deiner Handschrift. Tippe darauf, um sie zu schreiben:`}
          </p>
          <ul className="flex flex-wrap gap-2">
            {missing.map((c) => (
              <li key={c}>
                <button
                  type="button"
                  data-testid={`warning-missing-${c}`}
                  onClick={() => onFixChar(missing)}
                  aria-label={`Zeichen ${c} fehlt. Proben schreiben`}
                  className="inline-flex h-11 min-w-11 items-center justify-center rounded-full border border-warning bg-warning/10 px-3 text-body font-medium outline-none hover:bg-warning/20 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {c}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {texWarnings.length > 0 && (
        <ul data-testid="warning-tex" className="flex flex-col gap-1">
          {texWarnings.map((m) => (
            <li
              key={m}
              className="flex items-center gap-1.5 rounded-md border border-warning bg-warning/10 px-3 py-2 text-small"
            >
              <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
              {m}
            </li>
          ))}
        </ul>
      )}
      {overflow && (
        <p
          data-testid="warning-overflow"
          className="flex items-center gap-1.5 rounded-md border border-warning bg-warning/10 px-3 py-2 text-small"
        >
          <AlertTriangle className="size-4 text-warning" aria-hidden="true" />
          Text läuft über die Seite.
        </p>
      )}
    </div>
  );
}
