import { BrandMark } from "@/components/brand/Logo";
import { Cond } from "@/features/landing/Cond";
import { PrivacyContent } from "./PrivacyContent";

const linkClass =
  "inline-flex min-h-11 items-center rounded-sm text-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";
const navLink =
  "inline-flex min-h-11 items-center rounded-sm text-body text-muted outline-none hover:text-text focus-visible:ring-2 focus-visible:ring-ring";
const container = "mx-auto w-full max-w-[1120px] px-6";

/**
 * Datenschutzseite als vorgerendertes, öffentliches Dokument (`privacy.html`, ADR-0025): Kopf und Fuß im Stil der
 * Landingpage, Inhalt aus `PrivacyContent`. Reines HTML/CSS, kein JavaScript nötig. Im Vorlagenmodus steht der
 * Impressum-Link als `__LANDING_IMPRINT_URL__` in einem `IMPRINT`-Block.
 */
export function PrivacyStaticPage({
  imprintUrl,
  template,
}: {
  imprintUrl?: string;
  template?: boolean;
}): React.JSX.Element {
  const imprintHref = template ? "__LANDING_IMPRINT_URL__" : imprintUrl;
  return (
    <div data-testid="privacy-static" className="min-h-dvh bg-bg text-text">
      <header className="border-b border-border bg-bg">
        <div
          className={`${container} flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3`}
        >
          <a
            href="/"
            aria-label="Eigenhand – zur Startseite"
            className="inline-flex min-h-11 items-center gap-2.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandMark className="size-8" />
            <span className="font-brand text-xl font-bold tracking-tight">Eigenhand</span>
          </a>
          <nav aria-label="Hauptnavigation" className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <a href="/" className={navLink}>
              Startseite
            </a>
            <a
              href="/login"
              data-testid="privacy-login"
              className="inline-flex min-h-11 items-center rounded-md border-[1.5px] border-border px-4 font-semibold outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
            >
              Anmelden
            </a>
          </nav>
        </div>
      </header>
      <main id="inhalt" className="mx-auto w-full max-w-2xl p-6 py-10">
        <PrivacyContent />
      </main>
      <footer className="border-t border-border">
        <div
          className={`${container} flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-8 text-small text-muted`}
        >
          <span>Eigenhand · getippter Text in eigener Handschrift</span>
          <nav aria-label="Rechtliches" className="flex flex-wrap gap-x-5 gap-y-1">
            <a href="/privacy" aria-current="page" className={linkClass}>
              Datenschutz
            </a>
            <Cond name="IMPRINT" show={Boolean(imprintUrl)} template={template}>
              <a href={imprintHref} data-testid="privacy-imprint" className={linkClass}>
                Impressum
              </a>
            </Cond>
          </nav>
        </div>
      </footer>
    </div>
  );
}
