# ADR-0006 – Nativer `.goodnotes`-Export mit PDF-Fallback

> **Status:** Beschlossen (vorbehaltlich Phase-0-Spike) · **Datum:** 2026-11-26 · **Grundlage:** [Recherche 01](../../research/01-goodnotes-dateiformat.md)

## Kontext
Bearbeitbare Striche gibt es in GoodNotes nur über eine `.goodnotes`-Datei. PDF-Ink-Annotationen werden beim Import nicht zu Strichen. Das Format ist inoffiziell (ZIP + Protobuf + LZ4/TPL), Community-Writer gibt es, aber einen iPad-Test mit der aktuellen App noch nicht.

## Entscheidung
- Ein eigener TS-Writer (`packages/goodnotes`) schreibt konservativ:
  - nur Kugelschreiber (Stifttyp 0), eine Breite pro Strich, RGBA-Farbe
  - eigene PDF-Hintergründe bzw. das Original-Arbeitsblatt als Anhang
  - Schema im 24er-Stil
- Jede Datei wird vor der Auslieferung mit dem **eigenen unabhängigen Reader** validiert und gegen **Golden Files** echter Exporte getestet.
- **Fallback:** ein PDF mit Strichen als Vektorpfaden (nicht editierbar). Es wird automatisch genutzt, wenn die Validierung fehlschlägt oder ein Feature-Flag den Writer abschaltet. Der Nutzer sieht dazu einen Hinweis.
- Go/No-Go durch den Spike in Phase 0 ([Roadmap](../../specs/11-roadmap.md)).

## Folgen
- + Echte GoodNotes-Striche (Lasso, Radierer, Umfärben).
- − Ein App-Update kann den Import brechen → Kompatibilitätsmatrix, Feature-Flag, schnelle Patches.
- − Rechtliche Prüfung (AGB-Klausel zu Reverse Engineering vs. EU-Interoperabilitätsrecht) vor öffentlichem Launch.
