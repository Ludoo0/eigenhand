# ADR-0026 – Eigenhand hat einen MCP-Server

> **Status:** Beschlossen (Entscheidung des Inhabers vom 2026-12-28) · **Datum:** 2026-12-28 · **Ergänzt:** [ADR-0004](ADR-0004-keine-ki.md) · **Verwandt:** [07 API](../../specs/07-api.md), [09 Konten & Datenschutz](../../specs/09-konten-und-datenschutz.md)

## Kontext
Texte entstehen oft schon in einem KI-Assistenten und werden von Hand nach Eigenhand kopiert. Über das Model Context Protocol (MCP) kann ein Assistent sie direkt als Dokument anlegen. ADR-0004 schließt eine KI-Anbindung aus und lässt offen, ob ein solcher Zugang erlaubt ist.

## Entscheidung
**Das Projekt darf einen MCP-Server haben.** Alles Übrige aus ADR-0004 gilt weiter: Eigenhand selbst ruft keine KI auf und erzeugt keine Inhalte.

- Der Zugang läuft über OAuth mit der normalen Anmeldung der App. Jede Person verbindet ihren Assistenten selbst und kann ihn jederzeit trennen.
- Umsetzung und Werkzeuge stehen in [Spec 07](../../specs/07-api.md).

## Folgen
- + Kein Kopieren mehr zwischen Assistent und App.
- − Wer einen Assistenten verbindet, gibt dessen Anbieter Titel und Texte seiner Dokumente. Die Datenschutzinfo nennt das (Version 2).
- − Mehr Angriffsfläche: ein öffentlicher Endpunkt und ein eigener OAuth-Server.
