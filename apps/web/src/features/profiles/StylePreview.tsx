import type { PaperSpec } from "@gng/ink-core";
import { useMemo } from "react";
import { getDemoLibrary, renderPreview } from "@/features/editor/engine";
import { InkPage } from "@/features/editor/InkPage";
import { useGlyphLibrary } from "@/features/editor/library";
import { tx } from "@/i18n";
import { useProfile } from "@/lib/hooks";

export const STYLE_SAMPLE = tx.profiles.previewSentence;
const BLANK: PaperSpec = { kind: "blank" };
const PREVIEW_SIZE = { widthMm: 148, heightMm: 60 };
const PX_WIDTH = 480;

/**
 * Stil-Vorschau im Profil: Beispielsatz mit der Profil-Bibliothek und den aktuellen Stil-Reglern
 * (REQ-UX-040 Stil-Vorschau). Ohne Bibliothek erscheint die Demo-Schrift mit Hinweis.
 */
export function StylePreview({ profileId }: { profileId: string }) {
  const profile = useProfile(profileId);
  const lib = useGlyphLibrary(profileId);
  const renderParams = profile.data?.renderParams;

  const result = useMemo(() => {
    if (lib.isPending) return null;
    try {
      const library = lib.data ?? getDemoLibrary(1);
      return renderPreview({
        source: STYLE_SAMPLE,
        library,
        paper: BLANK,
        size: PREVIEW_SIZE,
        seed: 7,
        pen: { color: "#1E3A8A", widthMm: 0.5 },
        ...(renderParams && { renderParams }),
      });
    } catch {
      return null;
    }
  }, [lib.isPending, lib.data, renderParams]);

  const page = result?.ink.pages[0];
  return (
    <div data-testid="style-preview" className="flex flex-col gap-2">
      <h3 className="text-small font-medium">{tx.common.preview}</h3>
      {page ? (
        <div className="overflow-x-auto rounded-md border border-border">
          <InkPage
            page={page}
            paper={BLANK}
            pxWidth={PX_WIDTH}
            penColor="#1E3A8A"
            penWidthMm={0.5}
          />
        </div>
      ) : (
        <div className="h-24 animate-pulse rounded-md bg-surface-2" aria-hidden="true" />
      )}
      {!lib.isPending && !lib.data && (
        <p className="text-small text-muted" data-testid="style-preview-demo">
          {tx.profiles.demoHint}
        </p>
      )}
      {result && result.missing.length > 0 && (
        <p className="text-small text-muted">
          {tx.profiles.missingForSentence} {result.missing.join(" ")}
        </p>
      )}
    </div>
  );
}
