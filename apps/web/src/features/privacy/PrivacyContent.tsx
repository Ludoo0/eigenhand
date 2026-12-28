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
      "Deine Profile und Dokumente sieht nur du. Jede Person hat einen eigenen Zugang.",
      "Der Betreiber der App kann technisch auf die Server-Daten zugreifen und nutzt das nur für Betrieb und Fehlersuche.",
      "Die App gibt von sich aus nichts an Dritte weiter und nutzt keine KI-Dienste. Sie erzeugt Handschrift allein aus deinen eigenen Strichen.",
      "Ausnahme nur auf deinen Wunsch: Verbindest du selbst einen KI-Assistenten (z. B. Claude), erhält sein Anbieter die Titel und Texte deiner Dokumente und die Namen deiner Profile, aber keine Handschriftproben. Die Verbindung kannst du unter Einstellungen jederzeit trennen.",
    ],
  },
  {
    id: "rights",
    title: "Export und Löschung",
    items: [
      "Du kannst unter Einstellungen alle deine Daten als ZIP herunterladen.",
      "Profile, Dokumente oder das ganze Konto lassen sich löschen. Beim Konto gilt eine Wartezeit von 7 Tagen, in der du abbrechen kannst. Danach ist alles endgültig weg.",
      "Einwilligungen kannst du jederzeit unter Einstellungen widerrufen.",
    ],
  },
  {
    id: "demo",
    title: "Demo auf der Startseite",
    items: [
      "Wenn die Startseite eine Demo zeigt, läuft sie vollständig in deinem Browser: Dein Text bleibt auf deinem Gerät und wird nicht an den Server gesendet.",
      "Es wird nichts gespeichert und kein Text protokolliert. Die Demo nutzt eine synthetische Beispielschrift, nicht die Handschrift einer Person.",
      "Besucher der Startseite bekommen keine Cookies, und es gibt kein Tracking und keine Analyse-Dienste.",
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

export const PRIVACY_TITLE = "Datenschutzinfo und Nutzungsregeln";

/**
 * Text der Datenschutzinfo (REQ-RMP-044, ADR-0009), vom Inhaber am 2026-11-28 freigegeben;
 * Absatz zu KI-Assistenten seit Version 2 (ADR-0026).
 * Eine Quelle für die SPA-Seite (`routes/privacy.tsx`) und die vorgerenderte `privacy.html`.
 */
export function PrivacyContent(): React.JSX.Element {
  return (
    <>
      <h1 className="mb-6 text-h1">{PRIVACY_TITLE}</h1>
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
