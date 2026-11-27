import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";

const SECTIONS: { id: string; title: string; items: string[] }[] = [
  {
    id: "stored",
    title: "Was gespeichert wird",
    items: [
      "Deine E-Mail-Adresse und dein Anzeigename für die Anmeldung.",
      "Profile mit Name, Klassenstufe und Händigkeit.",
      "Handschriftproben: die einzelnen Striche (Position, Zeit, ggf. Druck und Neigung), keine Fotos.",
      "Deine Dokumente (Text, Seiten, Einstellungen) und erzeugte Exportdateien.",
      "Hochgeladene Arbeitsblätter, damit du darauf schreiben kannst.",
      "Anmeldedaten (Sitzungen, Passkeys). Passwörter gibt es nicht.",
    ],
  },
  {
    id: "access",
    title: "Wer Zugriff hat",
    items: [
      "Alle Mitglieder deines Kontos sehen die Profile und Dokumente dieses Kontos.",
      "Der Betreiber der App kann technisch auf die Server-Daten zugreifen und nutzt das nur für Betrieb und Fehlersuche.",
      "Es gibt keine Weitergabe an Dritte und keine KI-Dienste. Die App erzeugt Handschrift allein aus deinen eigenen Strichen.",
    ],
  },
  {
    id: "rights",
    title: "Export und Löschung",
    items: [
      "Der Inhaber des Kontos kann unter Einstellungen alle Daten als ZIP herunterladen.",
      "Profile, Dokumente oder das ganze Konto lassen sich löschen. Beim Konto gilt eine Wartezeit von 7 Tagen, in der du abbrechen kannst. Danach ist alles endgültig weg.",
      "Einwilligungen kannst du jederzeit unter Einstellungen widerrufen.",
    ],
  },
  {
    id: "rules",
    title: "Nutzungsregeln",
    items: [
      "Nutze nur deine eigene Handschrift oder die von Personen, die ausdrücklich zugestimmt haben.",
      "Keine fremden Unterschriften erzeugen und keine Handschrift anderer nachahmen, um jemanden zu täuschen.",
      "Gib erzeugte Texte nicht als selbst geschrieben aus, wenn das eine Täuschung wäre, etwa bei Prüfungen oder Entschuldigungen ohne Wissen der Betroffenen.",
      "Der Zugang gilt nur für den eingeladenen Kreis. Gib deinen Zugang nicht weiter.",
      "Bei Verstößen kann der Betreiber ein Konto sperren.",
    ],
  },
];

/** Datenschutzinfo und Nutzungsregeln (REQ-RMP-044, ADR-0009). Öffentlich erreichbar, ausdrücklich Entwurf. */
export function PrivacyPage() {
  return (
    <section data-testid="page-privacy" className="mx-auto w-full max-w-2xl p-6">
      <button
        type="button"
        onClick={() => window.history.back()}
        className="mb-4 inline-flex min-h-11 items-center gap-2 text-small underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Zurück
      </button>
      <p
        role="note"
        data-testid="privacy-draft-banner"
        className="mb-6 rounded-md border border-warning bg-warning/15 px-3 py-2 text-small"
      >
        <strong>Entwurf – vom Betreiber zu prüfen.</strong> Dieser Text ist eine Vorlage und noch
        keine rechtlich geprüfte Datenschutzerklärung.
      </p>
      <h1 className="mb-6 text-h1">Datenschutzinfo und Nutzungsregeln</h1>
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
      <p className="mt-8 text-small text-muted">
        <Link to="/" className="underline underline-offset-2">
          Zur Startseite
        </Link>
      </p>
    </section>
  );
}
