import { useEffect, useRef, useState } from "react";
import { BrandMark } from "@/components/brand/Logo";
import { cn } from "@/lib/utils";
import { Cond } from "./Cond";
import { DemoPlaceholder, type SampleSheets } from "./DemoPlaceholder";
import { type LandingTexts, type Lang, landingTexts } from "./texts";
import { onceVisible } from "./visibility";

export interface LandingPageProps {
  /** Sprache der Seite: `/` deutsch, `/en` englisch */
  lang: Lang;
  /** Öffentliche Basis-URL ohne Schrägstrich am Ende */
  origin: string;
  /** `mailto:`/`https:`; fehlt er, entfallen Kontakt-Knopf und -Link */
  contactUrl?: string;
  contactLabel: string;
  /** `https:`; fehlt er, entfällt der Impressum-Link */
  imprintUrl?: string;
  demoMaxChars: number;
  /** Vorgerenderte Beispielseiten (Engine, fester Seed); in der SPA als Platzhalter der Demo */
  sheets: SampleSheets;
  /**
   * Vorlagenmodus (nur Vorrendern, ADR-0025 „Schnittstelle“): bedingte Bereiche werden mit Markern
   * umschlossen, die das Build-Skript in `<!--LANDING:IF:…-->`-Kommentare umwandelt.
   */
  template?: boolean;
}

const container = "mx-auto w-full max-w-[1120px] px-6";
const h2Class = "font-brand text-[28px] font-bold leading-tight tracking-tight sm:text-4xl";
const linkClass =
  "inline-flex min-h-11 items-center rounded-sm text-text underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";

const steps = (t: LandingTexts) => [
  { title: t.step1, text: t.step1Text },
  { title: t.step2, text: t.step2Text },
  { title: t.step3, text: t.step3Text },
];

const principles = (t: LandingTexts) => [
  { title: t.noAi, text: t.noAiText },
  { title: t.encrypted, text: t.encryptedText },
  { title: t.deletable, text: t.deletableText },
  { title: t.circle, text: t.circleText },
];

/** Die Demo als Insel: in der SPA lädt `DemoWidget` (eigener Chunk) bei Sichtbarkeit; vorgerendert bleibt der Platzhalter. */
function DemoMount({
  lang,
  maxChars,
  sheets,
}: {
  lang: Lang;
  maxChars: number;
  sheets: SampleSheets;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [Widget, setWidget] = useState<React.ComponentType<{
    lang: Lang;
    maxChars: number;
  }> | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return onceVisible(el, () => {
      void import("./DemoWidget").then((m) => setWidget(() => m.DemoWidget));
    });
  }, []);
  return (
    <div id="demo-root" ref={ref} data-lang={lang} data-demo-max-chars={maxChars}>
      {Widget ? (
        <Widget lang={lang} maxChars={maxChars} />
      ) : (
        <DemoPlaceholder t={landingTexts(lang)} sheets={sheets} />
      )}
    </div>
  );
}

export function LandingPage({
  lang,
  origin,
  contactUrl,
  contactLabel,
  imprintUrl,
  demoMaxChars,
  sheets,
  template,
}: LandingPageProps): React.JSX.Element {
  const t = landingTexts(lang);
  const hasContact = Boolean(contactUrl);
  const hasImprint = Boolean(imprintUrl);
  const contactHref = template ? "__LANDING_CONTACT_URL__" : contactUrl;
  const contactText = contactLabel;
  const imprintHref = template ? "__LANDING_IMPRINT_URL__" : imprintUrl;
  const navLink =
    "inline-flex min-h-11 items-center rounded-sm text-body text-muted outline-none hover:text-text focus-visible:ring-2 focus-visible:ring-ring";
  const primaryBtn =
    "inline-flex min-h-12 items-center rounded-md bg-brand-ink px-6 font-semibold text-accent-fg outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg";
  const secondaryBtn =
    "inline-flex min-h-12 items-center rounded-md border-[1.5px] border-brand-ink bg-surface px-6 font-semibold text-brand-ink outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg";

  return (
    <div data-testid="landing" className="min-h-dvh bg-bg text-text" data-origin={origin}>
      <a
        href="#inhalt"
        className="sr-only rounded-md bg-surface px-4 py-3 focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50"
      >
        {t.skip}
      </a>
      <header className="border-b border-border bg-bg">
        <div
          className={cn(
            container,
            "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3",
          )}
        >
          <a
            href="#top"
            aria-label={t.toTop}
            className="inline-flex min-h-11 items-center gap-2.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandMark className="size-8" />
            <span className="font-brand text-xl font-bold tracking-tight">Eigenhand</span>
          </a>
          <nav aria-label={t.mainNav} className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <a href={`#${t.idHow}`} className={navLink}>
              {t.how}
            </a>
            <a href="#demo" className={navLink}>
              {t.demo}
            </a>
            <a href={`#${t.idPrinciples}`} className={navLink}>
              {t.privacy}
            </a>
            <a
              href={t.otherPath}
              hrefLang={t.otherLang}
              lang={t.otherLang}
              data-testid="landing-other-lang"
              className={navLink}
            >
              {t.otherLabel}
            </a>
            <a
              href="/login"
              data-testid="landing-login"
              className="inline-flex min-h-11 items-center rounded-md border-[1.5px] border-border px-4 font-semibold outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t.signIn}
            </a>
          </nav>
        </div>
      </header>

      <main id="inhalt">
        <section
          id="top"
          aria-labelledby="landing-h1"
          className={cn(container, "py-12 sm:py-[72px]")}
        >
          <div className="flex flex-wrap items-center gap-x-12 gap-y-12">
            <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-5">
              <span className="self-start rounded-full bg-brand-ink/10 px-3 py-1.5 text-small font-semibold uppercase tracking-wider text-brand-ink">
                {t.badge}
              </span>
              <h1
                id="landing-h1"
                className="font-brand text-[40px] font-extrabold leading-[1.05] tracking-[-0.025em] sm:text-[56px]"
              >
                {t.h1a}
                <br />
                {t.h1b}
              </h1>
              <p className="max-w-[520px] text-lg leading-relaxed text-muted sm:text-[19px]">
                {t.intro}
              </p>
              <div className="flex flex-wrap gap-3 pt-1.5">
                <a href="#demo" data-testid="landing-cta-demo" className={primaryBtn}>
                  {t.tryDemo}
                </a>
                <Cond name="CONTACT" show={hasContact} template={template}>
                  <a href={contactHref} data-testid="landing-cta-contact" className={secondaryBtn}>
                    {contactText}
                  </a>
                </Cond>
              </div>
              <Cond name="NOCONTACT" show={!hasContact} template={template}>
                <p data-testid="landing-no-contact" className="text-small text-muted">
                  {t.inviteOnly}
                </p>
              </Cond>
            </div>
            <figure className="m-0 flex min-w-0 flex-[1_1_320px] justify-center">
              <div className="relative w-full max-w-[380px]">
                <div
                  className="overflow-hidden rounded-lg border border-border bg-paper shadow-md"
                  style={{ aspectRatio: "148 / 210" }}
                >
                  {sheets.hero}
                </div>
                <figcaption className="absolute -bottom-3.5 right-3.5 rounded-md bg-[#1c1917] px-2.5 py-1.5 text-xs font-medium text-[#fafaf9]">
                  {t.heroCaption}
                </figcaption>
              </div>
            </figure>
          </div>
        </section>

        <section
          id={t.idHow}
          aria-labelledby="landing-how"
          className="border-y border-border bg-surface"
        >
          <div className={cn(container, "flex flex-col gap-9 py-14 sm:py-[72px]")}>
            <h2 id="landing-how" className={h2Class}>
              {t.how}
            </h2>
            <ol className="m-0 grid list-none gap-6 p-0 sm:grid-cols-[repeat(auto-fit,minmax(260px,1fr))]">
              {steps(t).map((s, i) => (
                <li
                  key={s.title}
                  className="flex flex-col gap-3 rounded-lg border border-border bg-bg p-7"
                >
                  <span
                    className="font-brand text-[15px] font-extrabold text-brand-ink"
                    aria-hidden="true"
                  >
                    {`${i + 1}`}
                  </span>
                  <h3 className="text-xl font-semibold leading-7">{s.title}</h3>
                  <p className="text-base leading-relaxed text-muted">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section
          id="demo"
          aria-labelledby="demo-h2"
          className={cn(container, "flex flex-col gap-7 py-14 sm:py-[72px]")}
        >
          <div className="flex max-w-[680px] flex-col gap-2.5">
            <h2 id="demo-h2" className={h2Class}>
              {t.demoTitle}
            </h2>
            <p className="text-[17px] leading-relaxed text-muted">{t.demoIntro}</p>
          </div>
          <DemoMount lang={lang} maxChars={demoMaxChars} sheets={sheets} />
        </section>

        <section
          id={t.idPrinciples}
          aria-labelledby="landing-principles"
          className="bg-[#1c1917] text-[#f5f5f4]"
        >
          <div className={cn(container, "flex flex-col gap-8 py-14 sm:py-[72px]")}>
            <h2 id="landing-principles" className={h2Class}>
              {t.principles}
            </h2>
            <div className="grid gap-7 sm:grid-cols-[repeat(auto-fit,minmax(230px,1fr))]">
              {principles(t).map((p) => (
                <div key={p.title} className="flex flex-col gap-2">
                  <h3 className="text-lg font-semibold text-white">{p.title}</h3>
                  <p className="text-[15px] leading-relaxed text-[#d6d3d1]">{p.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer id="kontakt" className="border-t border-border">
        <div
          className={cn(
            container,
            "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-8 text-small text-muted",
          )}
        >
          <div className="flex flex-col gap-1">
            <span>{t.tagline}</span>
            <span data-testid="landing-unofficial">{t.unofficial}</span>
          </div>
          <a href={t.aboutProjectUrl} data-testid="landing-about-project" className={linkClass}>
            {t.aboutProject}
          </a>
          <nav aria-label={t.legalNav} className="flex flex-wrap gap-x-5 gap-y-1">
            <Cond name="CONTACT" show={hasContact} template={template}>
              <a href={contactHref} className={linkClass}>
                {contactText}
              </a>
            </Cond>
            <a href={t.privacyPath} data-testid="landing-privacy" className={linkClass}>
              {t.privacy}
            </a>
            <Cond name="IMPRINT" show={hasImprint} template={template}>
              <a href={imprintHref} data-testid="landing-imprint" className={linkClass}>
                {t.imprint}
              </a>
            </Cond>
          </nav>
        </div>
      </footer>
    </div>
  );
}
