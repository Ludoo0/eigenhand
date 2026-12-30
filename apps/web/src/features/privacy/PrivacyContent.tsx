import { type Lang, lang as uiLang } from "@/i18n";
import { common as commonDe } from "@/i18n/de/common";
import { privacy as de } from "@/i18n/de/privacy";
import { common as commonEn } from "@/i18n/en/common";
import { privacy as en } from "@/i18n/en/privacy";

const sections = (t: typeof de): { id: string; title: string; items: string[] }[] => [
  {
    id: "stored",
    title: t.stored,
    items: [t.stored1, t.stored2, t.stored3, t.stored4, t.stored5, t.stored6],
  },
  {
    id: "access",
    title: t.access,
    items: [t.access1, t.access2, t.access3, t.access4],
  },
  {
    id: "rights",
    title: t.rights,
    items: [t.rights1, t.rights2, t.rights3],
  },
  {
    id: "demo",
    title: t.demo,
    items: [t.demo1, t.demo2, t.demo3],
  },
  {
    id: "rules",
    title: t.rules,
    items: [t.rules1, t.rules2, t.rules3, t.rules4, t.rules5],
  },
];

/**
 * Text der Datenschutzinfo (REQ-RMP-044, ADR-0009), vom Inhaber am 2026-11-28 freigegeben;
 * Absatz zu KI-Assistenten seit Version 2 (ADR-0026).
 * Eine Quelle für die SPA-Seite (`routes/privacy.tsx`) und die vorgerenderte `privacy.html`.
 * Ohne `lang` gilt die Sprache der Oberfläche; die vorgerenderten Seiten geben sie vor.
 */
export function PrivacyContent({ lang = uiLang }: { lang?: Lang }): React.JSX.Element {
  const t = lang === "de" ? de : en;
  return (
    <>
      <h1 className="mb-6 text-h1">{(lang === "de" ? commonDe : commonEn).privacyAndTerms}</h1>
      {lang !== "de" && (
        <p data-testid="privacy-authoritative" className="mb-6 text-small text-muted">
          {t.authoritative}
        </p>
      )}
      <div className="flex flex-col gap-6">
        {sections(t).map((s) => (
          <section key={s.id} aria-labelledby={`privacy-${s.id}`}>
            <h2 id={`privacy-${s.id}`} className="mb-2 text-h2">
              {s.title}
            </h2>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {s.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
