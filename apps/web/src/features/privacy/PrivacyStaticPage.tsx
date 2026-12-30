import { BrandMark } from "@/components/brand/Logo";
import { Cond } from "@/features/landing/Cond";
import { type Lang, landingTexts } from "@/features/landing/texts";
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
  lang,
  imprintUrl,
  template,
}: {
  lang: Lang;
  imprintUrl?: string;
  template?: boolean;
}): React.JSX.Element {
  const t = landingTexts(lang);
  const imprintHref = template ? "__LANDING_IMPRINT_URL__" : imprintUrl;
  return (
    <div data-testid="privacy-static" className="min-h-dvh bg-bg text-text">
      <header className="border-b border-border bg-bg">
        <div
          className={`${container} flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3`}
        >
          <a
            href={t.path}
            aria-label={t.toHome}
            className="inline-flex min-h-11 items-center gap-2.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandMark className="size-8" />
            <span className="font-brand text-xl font-bold tracking-tight">Eigenhand</span>
          </a>
          <nav aria-label={t.mainNav} className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <a href={t.path} className={navLink}>
              {t.home}
            </a>
            <a
              href={t.otherPrivacyPath}
              hrefLang={t.otherLang}
              lang={t.otherLang}
              data-testid="privacy-other-lang"
              className={navLink}
            >
              {t.otherLabel}
            </a>
            <a
              href="/login"
              data-testid="privacy-login"
              className="inline-flex min-h-11 items-center rounded-md border-[1.5px] border-border px-4 font-semibold outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t.signIn}
            </a>
          </nav>
        </div>
      </header>
      <main id="inhalt" className="mx-auto w-full max-w-2xl p-6 py-10">
        <PrivacyContent lang={lang} />
      </main>
      <footer className="border-t border-border">
        <div
          className={`${container} flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-8 text-small text-muted`}
        >
          <span>{t.tagline}</span>
          <nav aria-label={t.legalNav} className="flex flex-wrap gap-x-5 gap-y-1">
            <a href={t.privacyPath} aria-current="page" className={linkClass}>
              {t.privacy}
            </a>
            <Cond name="IMPRINT" show={Boolean(imprintUrl)} template={template}>
              <a href={imprintHref} data-testid="privacy-imprint" className={linkClass}>
                {t.imprint}
              </a>
            </Cond>
          </nav>
        </div>
      </footer>
    </div>
  );
}
