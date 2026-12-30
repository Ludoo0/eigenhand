# Spec 11 – Roadmap

> **Status:** Entwurf · **Stand:** 2026-12-30 (REQ-RMP-053 teilweise umgesetzt; davor ADR-0022: ein Nutzer, ein Konto; REQ-RMP-055 gestrichen, REQ-RMP-056 neu) · **Verwandt:** [00 Produkt](00-produkt.md) · [Architektur](../architecture/overview.md) · [06 Export](06-export.md) · [10 Nichtfunktional](10-nichtfunktional.md) · alle Specs [00](00-produkt.md)–[10](10-nichtfunktional.md)

Jede Phase endet mit überprüfbaren **Exit-Kriterien**. Eine Phase gilt erst als abgeschlossen, wenn alle MUSS-Anforderungen dieser Phase aus den Specs 00–10 umgesetzt und ihre Akzeptanzkriterien erfüllt sind. Zeitangaben sind grobe Schätzungen für eine Person in Teilzeit und dienen nur der Orientierung.

| Phase | Name | Kernergebnis | Grobe Dauer |
|---|---|---|---|
| 0 | Spike | `.goodnotes` aus TypeScript importiert auf dem iPad, Pencil-Erfassung gemessen | 1–2 Wochen |
| 1 | Kern | Eigener getippter Text wird zu `.goodnotes` in eigener Handschrift, lokal, ein Konto | 6–10 Wochen |
| 2 | Mathe | Mathe-Notation, `$LaTeX$`, schriftliches Rechnen auf Karo | 4–6 Wochen |
| 3 | Arbeitsblätter | PDF/Foto importieren, Feldvorschläge, Text pro Feld, Export auf Original | 5–8 Wochen |
| 4 | Multi-User & Betrieb | Mehrere Familien, Einladungen, Datenschutzfunktionen, Produktion in der EU | 5–8 Wochen |
| 5 | Ausblick | ML-Handschrift, weitere Stifttypen, Import eigener Notizen, Englisch | offen |

---

## Phase 0 – Spike

**Ziel:** Das größte technische Risiko klären, bevor das Produkt gebaut wird: Akzeptiert GoodNotes auf dem iPad eine in TypeScript erzeugte `.goodnotes`-Datei mit editierbaren Strichen?

**Umfang**
- REQ-RMP-001 (MUSS): Bun-Workspace-Grundgerüst mit `packages/ink-core` und `packages/goodnotes` (nur das Nötigste), Skript `bun run spike:goodnotes`.
- REQ-RMP-002 (MUSS): Writer-Prototyp: eine A4-Seite, eigenes Karo-PDF (pdf-lib) als Anhang, ca. 50 Kugelschreiber-Striche (z. B. Spirale, Text-Kringel), Schema-24-Stil, `bv41`/LZ4, Koordinaten PDF-pt × 11/6.
- REQ-RMP-003 (MUSS): Reader-Prototyp, der die eigene Datei und Golden Files echter Exporte liest. Erste Golden Files aus der aktuellen GoodNotes-Version exportieren (leer, kariert, PDF, wenige Striche).
- REQ-RMP-004 (MUSS): Gerätetest auf dem iPad nach Checkliste REQ-EXP-073. Die Kompatibilitätsmatrix ([06](06-export.md) §7) wird ausgefüllt.
- REQ-RMP-005 (MUSS): Mini-Recorder-Seite (Vite + React, ohne Backend): Pencil-Striche aufnehmen, Abtastrate, Druck und Neigung messen und als JSON herunterladen.
- REQ-RMP-006 (SOLL): Gegenprobe PDF mit `/Ink`-Annotation und Vektorpfad in GoodNotes importieren. Damit wird belegt, dass Ink-Annotationen nicht editierbar werden (Recherche 01 §4).

**Exit-Kriterien**
- AK-EXP-1 ist erfüllt: Import, Lasso, Teil-Radieren, Umfärben, Wiederöffnen auf dem iPad.
- Die gemessenen Pencil-Daten sind in [Recherche 03](../research/03-erfassung-im-browser.md) nachgetragen (Abtastrate, Druckverlauf, Coalesced Events).
- Die Go/No-Go-Entscheidung ist als ADR dokumentiert. Bei No-Go wird ADR-0006 überarbeitet (PDF als Hauptweg).

**Risiken**
- GoodNotes stürzt beim Import ab, ohne Fehlerhinweis. Gegenmittel: Golden-File-Diffs Event für Event, schrittweise Annäherung an echte Exporte.
- iPad verhält sich anders als der Mac-Bericht aus goodnotes-codec.
- Die LZ4/`bv41`-Implementierung in TS braucht länger als geplant.

---

## Phase 1 – Kern

**Ziel:** Ein Elternteil erfasst lokal die Handschrift eines Profils, tippt oder fügt Text ein, sieht die Live-Vorschau und lädt eine `.goodnotes`-Datei herunter.

**Umfang**
- REQ-RMP-010 (MUSS): Monorepo komplett: `apps/web`, `apps/api`, `apps/worker`, `packages/{ink-core, handwriting-engine, markup, paper, goodnotes}`, Docker Compose (Postgres, MinIO, Caddy), CI nach REQ-NFR-060.
- REQ-RMP-011 (MUSS): Konto lokal mit Magic Link (Dev-Mailer), ein Konto, mehrere Profile ([09](09-konten-und-datenschutz.md) REQ-ACC-001/002/010).
- REQ-RMP-012 (MUSS): Probenerfassung mit dem Basis-Set (a–z, A–Z, äöüß, 0–9, Satzzeichen, je 3–5 Varianten) plus Verbindungen und Kontrollsätzen. Normalisierung, Qualitätsprüfung, Abdeckungsanzeige, versionierte Glyphenbibliothek ([02](02-handschriftproben.md), [08](08-datenmodell.md)).
- REQ-RMP-013 (MUSS): Markup für Absätze, Überschriften, Unterstreichen, Aufzählungen, Aufgabennummern ([03](03-texteingabe-und-markup.md) ohne Mathe).
- REQ-RMP-014 (MUSS): Render-Engine:
  - Zeilenumbruch auf liniertem, kariertem und leerem Papier
  - Variation (Grundlinie, Größe, Neigung, Jitter), Variantenrotation, Verbindungen
  - Seed und „Neu würfeln“
  - Vorschau im Browser < 100 ms ([04](04-render-engine.md), REQ-NFR-010)
- REQ-RMP-015 (MUSS): Papier: A4/A5, leer, Lineaturen L1–L4 und Erwachsene, Karo 5 mm, gepunktet ([05](05-seiten-und-arbeitsblaetter.md) Teil Papier).
- REQ-RMP-016 (MUSS): Export `.goodnotes` mit Validator, PDF-Fallback, Share- und Download-Flow ([06](06-export.md)).
- REQ-RMP-017 (MUSS): UI nach [01](01-ux-ui.md): Onboarding, Profilübersicht, Recorder, Editor, Export-Dialog, Light und Dark.

**Exit-Kriterien**
- Ein Nutzer erstellt in ≤ 30 min eine vollständige Basis-Bibliothek und exportiert danach eine zweiseitige Notiz, die in GoodNotes auf dem iPad editierbar ist.
- In einem kleinen Blindtest erkennen 3 von 3 Familienmitgliedern die erzeugte Schrift als Schrift des Profils.
- Die Akzeptanzkriterien von Spec 01–04 und 06 (Phase-1-Anteile) sowie AK-NFR-1/2/3/8 sind erfüllt.

**Risiken**
- Verbundene Schreibschrift wirkt an den Übergängen künstlich (Recherche 02). Gegenmittel: Verbindungs-Glyphen, Profilparameter „Druckschrift oder verbunden“.
- Die Vorschau ist auf älteren iPads zu langsam. Gegenmittel: Web Worker, inkrementelles Layout.
- Die Probenerfassung ist für Kinder zu lang. Gegenmittel: aufteilbare Sitzungen, Fortschritt speichern, Mindest-Set zuerst.

---

## Phase 2 – Mathe

**Ziel:** Mathe-Aufgaben lassen sich tippen und sehen handgeschrieben aus, inklusive schriftlichem Rechnen im Karo.

**Umfang**
- REQ-RMP-020 (MUSS): Mathe-Vorlagen-Set (Ziffern-Varianten, `+ − · : × = < > ( ) [ ] % , √ π ²` usw.).
- REQ-RMP-021 (MUSS): Markup:
  - Alltagsnotation (`3/4`, `2^3`, `sqrt(9)`, `*`, `:`)
  - `$LaTeX$` für Komplexes
  - Block ```` ```rechnen ```` für schriftliche Addition, Subtraktion, Multiplikation und Division ([03](03-texteingabe-und-markup.md))
- REQ-RMP-022 (MUSS): Mathe-Layout in der Engine:
  - `mathjax-full` (isomorph) liefert die Box-Positionen, darauf kommen die Glyphen des Profils
  - Bruchstriche und Wurzeln werden gestreckt gezeichnet
  - Ziffern werden auf Karo ins Kästchen ausgerichtet ([04](04-render-engine.md))
- REQ-RMP-023 (SOLL): Einfache Skizzen (Strecke, Rechteck, Kreis, Zahlenstrahl, Koordinatenkreuz) als parametrische Formen mit Wackeln.

**Exit-Kriterien**
- Ein Testkorpus von 30 typischen Aufgaben (Klasse 3–10) wird ohne Layoutfehler gerendert. Der visuelle Regressionstest ist stabil.
- Schriftliches Rechnen steht im 5-mm-Karo exakt eine Ziffer pro Kästchen.
- Akzeptanzkriterien der Mathe-Anteile von Spec 03 und 04 sind erfüllt.

**Risiken**
- Die MathJax-Boxen passen nicht zu handgeschriebenen Proportionen. Gegenmittel: Skalierungsregeln pro Symbolklasse.
- Die Notation ist mehrdeutig, z. B. `:` als Division oder Doppelpunkt. Gegenmittel: Kontextregeln plus Vorschau mit Hervorhebung erkannter Mathe-Teile.

---

## Phase 3 – Arbeitsblätter

**Ziel:** Ein vorhandenes Arbeitsblatt (PDF oder Foto) wird importiert, Antwortfelder werden vorgeschlagen und korrigiert, getippter Text landet handgeschrieben an der richtigen Stelle.

**Umfang**
- REQ-RMP-030 (MUSS): Upload von PDF und Bild mit Grenzen und Sandboxing (REQ-API-041, REQ-NFR-022), Rasterung im Worker.
- REQ-RMP-031 (MUSS): Fotos entzerren mit 4-Punkt-Auswahl im UI und perspektivischer Transformation im Worker.
- REQ-RMP-032 (MUSS): Feldvorschläge ohne KI:
  - Linien, Kästchen, Lücken und Tabellenzellen aus PDF-Vektordaten (`pdfjs-dist` Operator-Liste)
  - bei Rasterbildern über OpenCV.js oder eigene Linienerkennung
  - Vorschläge mit Konfidenz ([05](05-seiten-und-arbeitsblaetter.md), [Recherche 04](../research/04-arbeitsblaetter.md))
- REQ-RMP-033 (MUSS): Feld-Editor: Felder ziehen, verschieben, löschen, Reihenfolge festlegen, Text pro Feld, Schrift passt sich dem erkannten Zeilenabstand und der Feldgröße an.
- REQ-RMP-034 (MUSS): Export mit Original-PDF als Hintergrund (REQ-EXP-032).

**Exit-Kriterien**
- Bei einem Testkorpus von 20 echten Arbeitsblättern (10 PDF, 10 Fotos) werden ≥ 80 % der Antwortlinien und -kästchen richtig vorgeschlagen.
- Ein komplettes Arbeitsblatt lässt sich in ≤ 5 min ausfüllen und exportieren.
- AK-EXP-7 ist erfüllt.

**Risiken**
- Schlechte Fotos (Schatten, Wölbung). Gegenmittel: Manuelles Ziehen bleibt immer möglich, Hinweise zur Aufnahme.
- Gescannte PDFs ohne Vektordaten. Dann läuft die Raster-Erkennung als Fallback.
- Bösartige PDFs. Gegenmittel: Sandboxing, AK-NFR-4.

---

## Phase 4 – Multi-User & Betrieb

**Ziel:** Mehrere Familien nutzen die App sicher und datenschutzkonform in einer EU-Produktionsumgebung.

**Umfang**
- REQ-RMP-040 (MUSS): Passkeys, Session-Verwaltung, frische Authentifizierung, ~~Rollen owner und member~~ (entfallen, ADR-0022), Einladungen ([09](09-konten-und-datenschutz.md)).
- REQ-RMP-041 (MUSS): Einwilligungen (versioniert), Datenexport inklusive InkML, Kontolöschung mit Karenzzeit, Aufbewahrungs-Jobs.
- REQ-RMP-042 (MUSS): Rate Limits, Kontingente, Security-Header, CSP, Upload-Härtung (REQ-API-040–043, REQ-NFR-020–029).
- REQ-RMP-043 (MUSS): Produktion: EU-Server, Caddy und TLS, verschlüsselte Volumes und Backups, Restore-Test, Monitoring und Alerts (REQ-NFR-030–043).
- REQ-RMP-044 (SOLL, geändert durch ADR-0009): kurze Datenschutzinfo und Nutzungsregeln (Fälschungsverbot) für Eingeladene, Konten nur per Einladung. Kein Impressum und keine formale DSFA, weil die App nicht öffentlich betrieben wird. Vor einer Open-Source-Veröffentlichung wird das GoodNotes-AGB-Risiko einmal bewertet.
- REQ-RMP-045 (SOLL): Barrierefreiheit WCAG 2.2 AA (REQ-NFR-057), Smartphone-Ansicht (REQ-NFR-003).

**Exit-Kriterien**
- AK-API-1–7, AK-ACC-1–7 und AK-NFR-4–7 sind erfüllt.
- Ein externer Kurz-Pentest oder ein Review nach OWASP ASVS L2 ist ohne offene kritische Befunde abgeschlossen.
- Die Datenschutzinfo für Eingeladene liegt vor (ADR-0009).
- Eine Testphase mit 3–5 befreundeten Familien über 4 Wochen läuft ohne Datenverlust.

**Risiken**
- Rechtliche Bewertung (Art. 9 DSGVO, GoodNotes-AGB) verzögert den Start.
- Betriebsaufwand für eine einzelne Person. Gegenmittel: einfache Compose-Infrastruktur, automatisierte Backups und Restore-Tests.
- Ein GoodNotes-Update bricht den Export im laufenden Betrieb. Gegenmittel: Alert auf die Fallback-Rate, Kill-Switch REQ-EXP-051.

---

## Phase 5 – Ausblick (nicht festgelegt)

**Ziel:** Qualität und Funktionsumfang über das MVP hinaus erweitern, nur bei Bedarf und nach eigener Entscheidung (jeweils mit ADR).

**Kandidaten**
- REQ-RMP-050 (KANN): ML-Handschrift-Engine, z. B. DiffInk, selbst trainiert für lateinische Schrift, hinter der Engine-Schnittstelle (REQ-NFR-070). Trainiert wird nur mit `research_use`-Einwilligung (REQ-ACC-032). Vorher Lizenzen der Trainingsdaten klären ([Recherche 02](../research/02-handschrift-synthese.md)).
- REQ-RMP-051 (KANN): Weitere Stifttypen (Füller mit Druckkontur, Bleistift mit Kraft pro Punkt), Highlighter.
- REQ-RMP-052 (KANN): Eigene GoodNotes-Notizen als zusätzliche Proben importieren (Reader aus Phase 0, Zuordnung von Zeichen zu Strichen).
- REQ-RMP-053 (KANN): Englische UI (App umgesetzt, [ADR-0027](../architecture/decisions/ADR-0027-zweisprachigkeit.md); Startseite und Demo unter `/en`), weitere Sprachen und Zeichensätze.
- REQ-RMP-054 (KANN): Vorlagenbibliothek (Briefpapier, Karteikarten), Stapel-Export.
- ~~REQ-RMP-055 (KANN): Mitgliedschaft in mehreren Konten (REQ-ACC-005).~~ Gestrichen durch [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md): Jeder Nutzer ist für sich.
- REQ-RMP-056 (SOLL, mittelfristig): **Konten ganz entfernen**, alles hängt direkt am Nutzer (`user_id`): Tabellen umstellen, `account_members` streichen, Datenschlüssel pro Nutzer mit Umschlüsselung, MinIO-Objekte umbenennen, Backup-Format anpassen. Eigener ADR und eigene Phase mit Backup, Probelauf gegen eine Kopie der Produktions-DB und Restore-Test ([ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md), „Mittelfristiges Ziel“).

**Exit-Kriterien:** werden pro Kandidat bei der Aufnahme in die Planung festgelegt.

**Risiken:** Lizenzen von Trainingsdaten, GPU-Kosten, höhere Fehlschreibrate von ML-Modellen (Gegenprüfung nötig), Absturzrisiko neuer Stifttypen in GoodNotes.

---

## Akzeptanzkriterien (dieser Roadmap)

1. **AK-RMP-1:** Jede MUSS-Anforderung aus den Specs 00–10 ist genau einer Phase 0–4 zugeordnet. Prüfbar per Skript: Grep nach `REQ-` mit Spalte „Phase“, keine leeren Phasen bei MUSS, Ausnahme „–“ für reine Verbote.
2. **AK-RMP-2:** Vor dem Start einer Phase sind die Exit-Kriterien der vorigen Phase erfüllt und in einem kurzen Phasenabschluss-Vermerk (`docs/architecture/decisions/` oder Changelog) dokumentiert.
3. **AK-RMP-3:** Das Ergebnis von Phase 0 (Go/No-Go) liegt als ADR vor, bevor Phase 1 beginnt.

## Offene Fragen

- Soll Phase 2 (Mathe) vor Phase 3 (Arbeitsblätter) kommen? Bei Bedarf lässt sich die Reihenfolge tauschen, weil beide unabhängig voneinander sind.
- ~~Öffentlicher Betrieb oder engerer Kreis?~~ → **Engerer Kreis**, Konten nur per Einladung ([ADR-0009](../architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md)).
- ~~Open Source?~~ → **Eventuell, MIT-Lizenz.** Golden Files und Proben bleiben außerhalb des öffentlichen Repos ([ADR-0009](../architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md)).
