# ADR-0009 – Betrieb im engeren Kreis, Repository ggf. Open Source

> **Status:** Beschlossen · **Datum:** 2026-11-26 · **Verwandt:** [Spec 09](../../specs/09-konten-und-datenschutz.md), [Spec 11](../../specs/11-roadmap.md), [ADR-0006](ADR-0006-goodnotes-export-pdf-fallback.md)

## Kontext
Offen war, ob die App öffentlich angeboten wird. Das beeinflusst Rechtstexte, Registrierung, Betrieb und die Bewertung der GoodNotes-AGB.

## Entscheidung
- **Kein öffentlicher Betrieb.** Eine Instanz wird für Familie und Freunde betrieben.
  - Neue Konten nur per **Einladung** durch den Admin, keine offene Registrierung.
  - Kein Bezahlmodell, keine Werbung, kein Tracking.
- **Das Repository wird eventuell Open Source.** Dafür gilt von Anfang an:
  - **Lizenz:** MIT (vereinbar mit goodnotes-codec/parser-for-goodnotes, MIT). Deren Lizenzhinweise kommen in `NOTICE` bzw. `packages/goodnotes/NOTICE`.
  - **Keine personenbezogenen Daten im Repo:** keine echten Handschriftproben, keine Arbeitsblätter, keine `.env`. Test-Handschrift nur synthetisch oder von Freiwilligen mit ausdrücklicher Freigabe.
  - **Golden Files** (echte GoodNotes-Exporte) bleiben **außerhalb des öffentlichen Repos**, z. B. in einem privaten Fixture-Repo oder lokal über die Variable `GOLDEN_DIR`. Sie können GoodNotes-eigene Vorlagen-PDFs enthalten. Öffentliche Tests laufen gegen selbst erzeugte Fixtures.
  - **README-Hinweis:** inoffiziell, nicht mit Goodnotes Ltd. verbunden. Keine GoodNotes-Logos, „Goodnotes“ nur beschreibend.
  - Secrets nur über Umgebungsvariablen. `.gitignore` deckt `.env*`, `fixtures/private/` und `data/` ab.

## Folgen
- + Vereinfacht Spec 09:
  - keine öffentliche Registrierung und keine AGB für Fremde
  - eine kurze Datenschutzinfo für Eingeladene genügt
  - eine formale DSFA ist nicht nötig, das Schutzniveau (Verschlüsselung, Löschung, EU-Hosting) bleibt aber gleich
- + Das AGB-Risiko (Reverse Engineering) ist bei privatem, nicht-kommerziellem Betrieb gering. Ein veröffentlichter Writer macht es sichtbarer, deshalb vor der Veröffentlichung einmal bewerten.
- − Disziplin nötig: Fixtures und Proben dürfen nie versehentlich ins öffentliche Repo.
