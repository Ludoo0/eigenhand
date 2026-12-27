# 00 – Produkt-Spezifikation

> **Status:** Entwurf · **Stand:** 2026-11-26 · **Verwandt:** [Architektur](../architecture/overview.md) · [UX/UI](01-ux-ui.md) · [Roadmap](11-roadmap.md) · [ADR-0004 Keine KI](../architecture/decisions/ADR-0004-keine-ki.md)

## 1. Vision
Getippter oder eingefügter Text erscheint **in der eigenen Handschrift** als GoodNotes-Datei mit **echten, bearbeitbaren Stiftstrichen**. Das Ergebnis lässt sich in GoodNotes radieren, mit dem Lasso verschieben und umfärben wie selbst Geschriebenes. Die Seite kann leer, liniert oder kariert sein oder ein importiertes Arbeitsblatt.

Arbeitstitel: **Handschrift-Generator** (Paketpräfix `@hwg/`).

## 2. Zielgruppen / Personas
| Persona | Beschreibung | Bedürfnis |
|---|---|---|
| **Kontoinhaber:in (Elternteil, Erwachsene)** | Legt das Konto an, verwaltet Profile, erteilt Einwilligungen | Schnell Text einfügen, Datei aufs iPad bringen, Kontrolle über Daten |
| **Profil (z. B. Kind)** | Liefert die Handschrift über geführte Proben am iPad | Kurze, angenehme Erfassung (in mehreren Sitzungen), Ergebnis sieht „nach mir“ aus |
| **Mitnutzer:in (später)** | Eingeladene Person im selben Haushalt | Eigene Profile, eigene Dokumente |

## 3. Kernnutzen (Jobs to be done)
1. „Ich füge Text ein und bekomme in Sekunden eine Seite in meiner Schrift.“
2. „Ich lege ein Arbeitsblatt hinein und schreibe Text an die richtigen Stellen.“
3. „Ich öffne die Datei in GoodNotes und kann darin ganz normal weiterarbeiten.“

## 4. Scope
### In Scope
- Geführte **Handschriftproben** pro Profil, live mit Apple Pencil im Browser ([02](02-handschriftproben.md))
- **Texteingabe** mit leichtgewichtigem Markup, inkl. Mathe-Notation und schriftlichem Rechnen ([03](03-texteingabe-und-markup.md))
- **Render-Engine**: Glyphen-Bibliothek mit Variation, deterministisch per Seed ([04](04-render-engine.md))
- **Papier**: leer, liniert (Schul-Lineaturen), kariert, gepunktet; **Arbeitsblätter** aus PDF/Foto mit Feldvorschlägen ([05](05-seiten-und-arbeitsblaetter.md))
- **Export** `.goodnotes` (native Striche), PDF als Fallback ([06](06-export.md))
- **Multi-User**: Konten, Profile, Einwilligungen, Löschung ([09](09-konten-und-datenschutz.md))

### Non-Goals
- **Keine KI-Anbindung** (keine Antwortgenerierung, keine Vision-Erkennung) – siehe [ADR-0004](../architecture/decisions/ADR-0004-keine-ki.md); ein eigener Assistent lässt sich per MCP verbinden ([ADR-0026](../architecture/decisions/ADR-0026-mcp-server.md))
- **Keine Unterschriften** und kein Nachahmen fremder Handschrift (kein Bild-Upload fremder Schrift als Probe)
- Kein eigener Notiz-Editor (GoodNotes bleibt das Werkzeug zum Weiterarbeiten)
- Keine native iOS-App im MVP (PWA im Safari reicht)
- Keine ML-Synthese im MVP (Ausblick, Phase 5)

## 5. Anforderungen
| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-PRD-001 | Nutzer:innen können pro Profil eine Handschrift über geführte Proben anlegen. | MUSS | 1 |
| REQ-PRD-002 | Eingefügter Text wird auf einer gewählten Papierart in der Profil-Handschrift dargestellt (Live-Vorschau). | MUSS | 1 |
| REQ-PRD-003 | Export als `.goodnotes` mit nativen, bearbeitbaren Strichen. | MUSS | 1 |
| REQ-PRD-004 | Automatischer PDF-Fallback, falls der native Export nicht validiert. | MUSS | 1 |
| REQ-PRD-005 | Mathe (Brüche, Potenzen, Wurzeln, Operatoren, LaTeX-Teilmenge) und schriftliches Rechnen. | MUSS | 2 |
| REQ-PRD-006 | Import von Arbeitsblättern (PDF, Foto) mit Feldvorschlägen und manueller Korrektur. | MUSS | 3 |
| REQ-PRD-007 | Mehrere Konten, je Konto mehrere Profile, getrennte Daten. | MUSS | 4 |
| REQ-PRD-008 | Proben dürfen nur live im Recorder des jeweiligen Profils entstehen. | MUSS | 1 |
| REQ-PRD-009 | „Neu würfeln“ erzeugt eine andere natürliche Variante desselben Texts. | SOLL | 1 |
| REQ-PRD-010 | Stiftfarbe und Strichbreite wählbar (Kugelschreiber). | SOLL | 1 |
| REQ-PRD-011 | Mehrseitige Dokumente mit automatischem Seitenumbruch. | MUSS | 1 |
| REQ-PRD-012 | UI auf Deutsch, Struktur für weitere Sprachen vorbereitet (i18n). | SOLL | 4 |
| REQ-PRD-013 | Einfache Skizzen (Linie, Pfeil, Kreis, Dreieck, Koordinatenkreuz) als handgezeichnete Striche. | KANN | 5 |

## 6. Erfolgskriterien (Produkt)
- Zeit von „Text eingefügt“ bis „Datei in GoodNotes geöffnet“ unter **60 s** (bei angelegtem Profil).
- Erstes Profil-Setup (Basis-Set) in unter **20 min** und auf mehrere Sitzungen verteilbar.
- In einem Blindtest halten Bekannte der schreibenden Person mindestens 70 % der generierten Druckschrift-Zeilen für echt (Messverfahren in Phase 1 festlegen).
- Mindestens 95 % der Exporte gehen nativ durch, höchstens 5 % fallen auf PDF zurück.

## 7. Risiken (Produktsicht)
- **Format-Risiko:** `.goodnotes` ist inoffiziell. Ein App-Update kann den Import brechen, deshalb gibt es den PDF-Fallback und Golden-File-Tests. Details: [Recherche 01](../research/01-goodnotes-dateiformat.md).
- **Qualität bei Schreibschrift:** Verbindungen sind die Schwachstelle der Glyphen-Bibliothek. Siehe [Recherche 02](../research/02-handschrift-synthese.md).
- **Datenschutz:** Handschrift ist biometrie-nah, und viele Profile gehören Minderjährigen. Siehe [Recherche 05](../research/05-datenschutz-und-auth.md).
- **Rechtliches:** Reverse Engineering und die GoodNotes-AGB müssen vor einem öffentlichen Start juristisch geprüft werden.

## Akzeptanzkriterien
- [ ] **Gegeben** ein Profil mit vollständigem Basis-Set, **wenn** ein Text mit 300 Zeichen auf kariertem A4 exportiert wird, **dann** öffnet GoodNotes (aktuelle Version, iPad) die Datei, und die Striche lassen sich mit Lasso und Radierer bearbeiten.
- [ ] **Gegeben** ein Export, der den Validator nicht besteht, **dann** erhält der Nutzer automatisch ein PDF und einen sichtbaren Hinweis.
- [ ] Im UI gibt es keine Funktion, die Text generiert oder Inhalte an externe KI-Dienste sendet.
- [ ] Ein Profil kann keine Probe aus einer Bilddatei anlegen.

## Offene Fragen
- Endgültiger Produktname und Domain?
- Soll es neben „privat“ später auch eine Lehrkraft- bzw. Schulvariante geben, die z. B. Arbeitsblätter mit Musterschrift erzeugt?
- Kostenlos oder mit Kontingenten bzw. Bezahlung? Das beeinflusst Phase 4.
