import { lang, tx } from "@/i18n";

const SECTIONS: { id: string; title: string; items: string[] }[] = [
  {
    id: "stored",
    title: tx.privacy.stored,
    items: [
      tx.privacy.stored1,
      tx.privacy.stored2,
      tx.privacy.stored3,
      tx.privacy.stored4,
      tx.privacy.stored5,
      tx.privacy.stored6,
    ],
  },
  {
    id: "access",
    title: tx.privacy.access,
    items: [tx.privacy.access1, tx.privacy.access2, tx.privacy.access3, tx.privacy.access4],
  },
  {
    id: "rights",
    title: tx.privacy.rights,
    items: [tx.privacy.rights1, tx.privacy.rights2, tx.privacy.rights3],
  },
  {
    id: "demo",
    title: tx.privacy.demo,
    items: [tx.privacy.demo1, tx.privacy.demo2, tx.privacy.demo3],
  },
  {
    id: "rules",
    title: tx.privacy.rules,
    items: [
      tx.privacy.rules1,
      tx.privacy.rules2,
      tx.privacy.rules3,
      tx.privacy.rules4,
      tx.privacy.rules5,
    ],
  },
];

export const PRIVACY_TITLE = tx.common.privacyAndTerms;

/**
 * Text der Datenschutzinfo (REQ-RMP-044, ADR-0009), vom Inhaber am 2026-11-28 freigegeben;
 * Absatz zu KI-Assistenten seit Version 2 (ADR-0026).
 * Eine Quelle für die SPA-Seite (`routes/privacy.tsx`) und die vorgerenderte `privacy.html`.
 */
export function PrivacyContent(): React.JSX.Element {
  return (
    <>
      <h1 className="mb-6 text-h1">{PRIVACY_TITLE}</h1>
      {lang !== "de" && (
        <p data-testid="privacy-authoritative" className="mb-6 text-small text-muted">
          {tx.privacy.authoritative}
        </p>
      )}
      <div className="flex flex-col gap-6">
        {SECTIONS.map((s) => (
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
