# ADR-0027 – Oberfläche auf Deutsch und Englisch

> **Status:** Beschlossen (Freigabe des Plans durch den Inhaber, 2026-12-30) · **Datum:** 2026-12-30 · **Verwandt:** [Spec 10](../../specs/10-nichtfunktional.md) (REQ-NFR-005) · [Spec 02](../../specs/02-handschriftproben.md) · [ADR-0004](ADR-0004-keine-ki.md) · [ADR-0025](ADR-0025-demo-modus-landingpage.md)

## Kontext
Das Repo wird einem englischsprachigen Publikum vorgestellt. Wer kein Deutsch kann, soll die App nach Anleitung aufsetzen und vollständig benutzen können. Bisher waren Oberfläche, Mails, Startmeldungen und Anleitungen deutsch, die Texte standen direkt im Code.

## Entscheidung
- **Texte als typisierte Wörterbücher ohne Bibliothek:** `apps/web/src/i18n/{de,en}/`. Deutsch ist die Quelle, Englisch hat denselben Typ. Fehlt eine Übersetzung, scheitert der Typecheck. Die Übersetzungen sind von Hand gepflegt, die App ruft dafür keinen Dienst auf (ADR-0004).
- **Welche Sprache gilt:** vor der Anmeldung die eigene Auswahl auf dem Gerät, sonst die Browsersprache (`de*` = Deutsch, alles andere Englisch). Nach der Anmeldung `accounts.locale` (`de-DE` oder `en`). Bestehende Konten bleiben deutsch, eine Migration gibt es nicht.
- **Wechsel lädt die Seite neu.** Dadurch dürfen Texte in Modulkonstanten stehen, und keine Komponente muss auf Sprachwechsel reagieren.
- **Mails und Datenexport** in Kontosprache. Bei Einladungen wählt der Admin die Sprache, der Bestätigungscode kommt in der Sprache des Formulars. Die Web-App sendet ihre Sprache als `Accept-Language`; ohne Header gilt Deutsch.
- **Meldungen von Server und Engine bleiben deutsch gespeichert** und werden erst bei der Anzeige übersetzt (`packages/api-contract/src/server-texts.ts`). Die Handschrift-Engine und der Export bleiben so unverändert. Ein Test sucht im Quelltext nach deutschen Meldungen ohne englische Fassung.
- **Nur Englisch:** Startprüfung und Logs des Servers, Ausgaben der Backup-Skripte, MCP-Werkzeuge, `README.md`, `SECURITY.md`, `docs/process/deploy.md` und `.env.production.example`. Die deutsche README liegt in `README.de.md`. Specs, ADRs und Status bleiben deutsch.
- **Proben:** neues Set `saetze_en` (englische Kontrollsätze) und `zeichen` (`$ £ & @ #`), beide optional. In der englischen Oberfläche sind `ä ö ü ß Ä Ö Ü „ “` optional und zählen in der Anzeige nicht mit. Die API rechnet die Abdeckung unverändert.
- **Datenschutzinfo:** Die deutsche Fassung ist maßgeblich, die englische sagt das. Der Inhalt ist gleich, deshalb bleibt es bei Version 2 ohne neue Bestätigung.
- **Später:** Startseite und Demo (ADR-0025) unter `/en` (umgesetzt, siehe Ergänzung), `CONTRIBUTING.md` und `infra/README.md` auf Englisch.

## Ergänzung (2026-12-30): Startseite und Datenschutzseite auf Englisch
- **Adressen:** `/` und `/privacy` bleiben deutsch, `/en` und `/en/privacy` sind englisch. Beide Fassungen kommen aus denselben Komponenten, werden vorgerendert und vom Gateway befüllt (ADR-0025).
- **Die Sprache hängt an der Adresse**, nicht an Browser oder Einstellung. Es gibt keine automatische Umleitung: So sehen alle hinter einem geteilten Link dasselbe, und Suchmaschinen finden beide Fassungen (`hreflang`, `x-default` = `/en`). Ein Verweis im Kopf wechselt die Fassung.
- **Angemeldete** landen von `/en` in der App. „Zur Startseite“ führt in der englischen App nach `/en`.
- **Kontakt-Knopf:** `LANDING_CONTACT_LABEL` gilt nur für die deutsche Seite, die englische sagt immer „Request access“. Das spart eine weitere Variable.
- **Hinweis im Fuß beider Fassungen:** inoffizielles Projekt, nicht mit Goodnotes verbunden.
- **Vorschaubild:** `og-en.png` (und `og-en-dark.png` für die README) aus derselben Vorlage.

## Folgen
- + Keine neue Abhängigkeit, fehlende Texte fallen vor dem Merge auf.
- + `bun run e2e:english` geht die App in Desktop-, iPad- und Handybreite durch und sucht nach deutschen Resten.
- − Beide Wörterbücher stecken im Bundle.
- − Jede neue Meldung in Engine oder API braucht eine Zeile in `server-texts.ts`.
- − Buchstaben mit Akzent (`é`, `ñ`) und das Papierformat US Letter fehlen weiterhin.
