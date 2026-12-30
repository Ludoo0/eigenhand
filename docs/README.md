# Eigenhand – Projektdokumentation

> **Stand:** 2026-12-30

Eine Web-App (Multi-User, iPad-first), die **getippten oder eingefügten Text** in die **eigene Handschrift** des Nutzers umsetzt und als **`.goodnotes`-Datei mit echten, editierbaren Strichen** ausgibt. Das Ziel ist eine leere, linierte oder karierte Seite oder ein importiertes Arbeitsblatt. Es gibt keine KI ([ADR-0004](architecture/decisions/ADR-0004-keine-ki.md)).

**Stack:** Bun + TypeScript · React + Vite + Tailwind + shadcn/ui · Hono · Postgres · RustFS (S3) · Docker Compose. Details: [Architektur](architecture/overview.md).

## Wegweiser

| Ich will … | Lies |
|---|---|
| wissen, wo das Projekt gerade steht | [STATUS](STATUS.md) |
| wissen, wie mit Agenten weitergearbeitet wird | [Hypervisor-Runbook](process/hypervisor-runbook.md) |
| die App auf einem Server betreiben (docker compose, Dokploy) | [Deployment](process/deploy.md) (Englisch) |
| verstehen, was gebaut wird | [Spec 00 Produkt](specs/00-produkt.md) |
| wissen, wie es aussehen und sich anfühlen soll | [Spec 01 UX/UI](specs/01-ux-ui.md) |
| den technischen Aufbau verstehen | [Architektur-Überblick](architecture/overview.md) |
| wissen, warum etwas so entschieden wurde | [ADRs](#entscheidungen-adrs) |
| wissen, was als Nächstes kommt | [Spec 11 Roadmap](specs/11-roadmap.md) |
| Hintergrundwissen (Format, Synthese, Pencil …) | [Recherche](#recherche) |

## Specs
| Nr. | Dokument | Präfix |
|---|---|---|
| 00 | [Produkt](specs/00-produkt.md) | `PRD` |
| 01 | [UX/UI & Designsystem](specs/01-ux-ui.md) | `UX` |
| 02 | [Handschriftproben & Glyphenbibliothek](specs/02-handschriftproben.md) | `SMP` |
| 03 | [Texteingabe & Markup](specs/03-texteingabe-und-markup.md) | `MKP` |
| 04 | [Render-Engine](specs/04-render-engine.md) | `ENG` |
| 05 | [Seiten & Arbeitsblätter](specs/05-seiten-und-arbeitsblaetter.md) | `PAP` |
| 06 | [Export (.goodnotes / PDF)](specs/06-export.md) | `EXP` |
| 07 | [API](specs/07-api.md) | `API` |
| 08 | [Datenmodell](specs/08-datenmodell.md) | `DAT` |
| 09 | [Konten & Datenschutz](specs/09-konten-und-datenschutz.md) | `ACC` |
| 10 | [Nichtfunktionale Anforderungen](specs/10-nichtfunktional.md) | `NFR` |
| 11 | [Roadmap](specs/11-roadmap.md) | `RMP` |

## Architektur
- [Überblick](architecture/overview.md): Systemkontext, Monorepo, Datenfluss, Querschnittsthemen

### Entscheidungen (ADRs)
| ADR | Titel | Status |
|---|---|---|
| [0001](architecture/decisions/ADR-0001-bun-typescript.md) | Bun + TypeScript, getrennte Apps | Beschlossen |
| [0002](architecture/decisions/ADR-0002-react-vite-shadcn.md) | React + Vite + Tailwind + shadcn/ui | Beschlossen |
| [0003](architecture/decisions/ADR-0003-postgres-docker-minio.md) | Postgres, Docker Compose, MinIO | Beschlossen |
| [0004](architecture/decisions/ADR-0004-keine-ki.md) | Keine KI-Anbindung | Beschlossen |
| [0005](architecture/decisions/ADR-0005-glyphen-bibliothek.md) | Glyphen-Bibliothek statt ML | Beschlossen |
| [0006](architecture/decisions/ADR-0006-goodnotes-export-pdf-fallback.md) | `.goodnotes`-Export mit PDF-Fallback | Beschlossen (Spike ausstehend) |
| [0007](architecture/decisions/ADR-0007-inkdocument-mm.md) | InkDocument in mm | Beschlossen |
| [0008](architecture/decisions/ADR-0008-isomorphe-engine-seed.md) | Isomorphe Engine mit Seed | Beschlossen |
| [0009](architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md) | Betrieb im engeren Kreis, Repo ggf. Open Source | Beschlossen |
| [0010](architecture/decisions/ADR-0010-phase0-go-nativer-export.md) | Phase 0: Go für nativen `.goodnotes`-Export | Beschlossen |
| [0011](architecture/decisions/ADR-0011-mathjax-als-box-setzer.md) | MathJax als Box-Setzer für Mathe-Layout | Beschlossen |
| [0014](architecture/decisions/ADR-0014-konten-sicherheit-phase4.md) | Konten und Sicherheit (Phase 4) | Beschlossen |
| [0015](architecture/decisions/ADR-0015-lokaler-betrieb-backup-monitoring.md) | Lokaler Betrieb: Backup, Restore-Test, Monitoring | Beschlossen |
| [0016](architecture/decisions/ADR-0016-admin-bereich-geschlossene-registrierung.md) | Admin-Bereich, geschlossene Registrierung, Anmelde-Codes | Beschlossen |
| [0017](architecture/decisions/ADR-0017-crypto-shredding-aufbewahrung.md) | Crypto-Shredding, inaktive Konten, Aufräumen abgelaufener Tokens | Beschlossen |
| [0018](architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md) | Arbeitsblatt-Pipeline: Analyse im Worker, Sandbox, Verschlüsselung | Beschlossen |
| [0019](architecture/decisions/ADR-0019-veroeffentlichung-repo.md) | Veröffentlichung des Repos (Goodnotes-AGB, Marke) | Beschlossen |
| [0020](architecture/decisions/ADR-0020-produktion-docker-dokploy.md) | Produktionsbetrieb per Docker Compose und Dokploy | Beschlossen |
| [0021](architecture/decisions/ADR-0021-code-login-passkey-wiederherstellung.md) | Einmal-Code-Login darf einen Passkey anlegen | Beschlossen |
| [0022](architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md) | Ein Nutzer, ein Konto (keine Mitglieder, keine Rollen) | Beschlossen |
| [0023](architecture/decisions/ADR-0023-rustfs-statt-minio.md) | RustFS statt MinIO als Objektspeicher | Beschlossen |
| [0024](architecture/decisions/ADR-0024-einladung-ohne-anmeldung.md) | Einladung annehmen ohne Anmeldung: Formular mit Passkey | Beschlossen |
| [0025](architecture/decisions/ADR-0025-demo-modus-landingpage.md) | Demo-Modus mit Landingpage | Beschlossen |
| [0026](architecture/decisions/ADR-0026-mcp-server.md) | Eigenhand hat einen MCP-Server | Beschlossen |
| [0027](architecture/decisions/ADR-0027-zweisprachigkeit.md) | Oberfläche auf Deutsch und Englisch | Beschlossen |

## Recherche
| Nr. | Thema |
|---|---|
| 01 | [GoodNotes-Dateiformat](research/01-goodnotes-dateiformat.md): Aufbau, Community-Projekte, Import, Fallback, TS-Umsetzung |
| 02 | [Handschrift-Synthese](research/02-handschrift-synthese.md): ML-Modelle vs. Glyphen-Bibliothek, Mathe, Datensätze |
| 03 | [Erfassung im Browser](research/03-erfassung-im-browser.md): Pointer Events, Apple Pencil, Recorder |
| 04 | [Arbeitsblätter](research/04-arbeitsblaetter.md): PDF-Vektoren, Foto-Entzerrung, Feldvorschläge |
| 05 | [Datenschutz & Auth](research/05-datenschutz-und-auth.md): DSGVO, Minderjährige, Passkeys |

**Archiv:** [KI-Anbindung (verworfen)](archive/ki-anbindung.md)

## Konventionen
- **Kopfzeile** jeder Datei: `> **Status:** … · **Stand:** JJJJ-MM-TT · **Verwandt:** …`
  - Status-Werte: *Entwurf*, *Beschlossen*, *Abgeschlossen (Recherche)*, *Verworfen*, *Ersetzt durch …*
- **Anforderungen:** `REQ-<PRÄFIX>-<NNN>` mit Priorität **MUSS / SOLL / KANN** und Phase (0–5 laut [Roadmap](specs/11-roadmap.md)).
  - IDs werden nie neu vergeben. Gestrichene Anforderungen werden ~~durchgestrichen~~ markiert.
- Jede Spec endet mit **Akzeptanzkriterien** und **Offenen Fragen**.
- **Belegstatus** in Recherchen: **[V]** geprüft · **[T]** von Dritten behauptet · **[U]** unsicher. Quellen jeweils am Dokumentende.
- **Sprache:** Deutsch. Code-Bezeichner, Pfade und Typnamen auf Englisch.
- **Neue Entscheidungen** werden als neuer ADR festgehalten (Vorlage: [ADR-0000-vorlage.md](architecture/decisions/ADR-0000-vorlage.md)). Bestehende ADRs werden nicht umgeschrieben, sondern mit „Ersetzt durch ADR-XXXX“ markiert.
- Änderungen an Specs: `Stand` aktualisieren, Wesentliches im Abschnitt „Änderungshistorie“ am Ende der Spec notieren.

## Glossar
| Begriff | Bedeutung |
|---|---|
| **Profil** | Eine Handschrift, z. B. ein Kind. Gehört zu einem Konto. |
| **Probe / Sample** | Live im Recorder geschriebene Striche zu einem Vorlagen-Feld |
| **Glyphe / Variante** | Normalisierte Striche eines Zeichens bzw. Bigramms; mehrere Varianten pro Glyphe |
| **Glyphenbibliothek** | Versionierte Menge aller Glyphen eines Profils |
| **InkDocument** | Zwischenformat: Seiten, Hintergrund, Striche in mm ([ADR-0007](architecture/decisions/ADR-0007-inkdocument-mm.md)) |
| **Block-AST** | Ergebnis des Markup-Parsers (Absätze, Mathe, Rechnen …) |
| **Feld** | Rechteck auf einem Arbeitsblatt, in das Text geschrieben wird |
| **Lineatur** | Deutsche Schul-Linierung (LIN 1–4, Erwachsene) |
| **Golden File** | Echte, mit GoodNotes erzeugte Referenzdatei für Tests |
| **Seed** | Startwert des Zufallsgenerators. Gleicher Seed ergibt die gleiche Handschrift-Variation |
