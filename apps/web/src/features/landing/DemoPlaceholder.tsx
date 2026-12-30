import type { ReactNode } from "react";
import type { LandingTexts } from "./texts";

/** Vorgerenderte Beispielseiten (SVG aus der Engine, fester Seed). */
export interface SampleSheets {
  hero: ReactNode;
  demo: ReactNode;
}

/**
 * Statischer Platzhalter der Demo: gleiche Proportionen wie `DemoWidget`, Beispielvorschau, Hinweis auf JavaScript.
 * Wird vorgerendert und bleibt ohne JavaScript stehen.
 */
export function DemoPlaceholder({
  t,
  sheets,
}: {
  t: LandingTexts;
  sheets: SampleSheets;
}): React.JSX.Element {
  return (
    <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6">
        <p className="text-base leading-relaxed">{t.placeholder}</p>
        <noscript data-testid="demo-noscript">
          <p className="rounded-md bg-warning/15 px-3 py-2 text-small font-medium text-text">
            {t.needsJs}
          </p>
        </noscript>
      </div>
      <div className="flex min-w-0 flex-col gap-2.5">
        <div
          data-testid="demo-preview"
          className="overflow-hidden rounded-lg border border-border bg-paper shadow-md"
          style={{ aspectRatio: "148 / 210" }}
        >
          {sheets.demo}
        </div>
        <p className="text-small text-muted">{t.previewNote}</p>
      </div>
    </div>
  );
}
