# ADR-0010 – Phase 0: Go für den nativen `.goodnotes`-Export

> **Status:** Beschlossen (freigegeben vom Inhaber am 2026-11-27) · **Datum:** 2026-11-27 · **Bestätigt:** [ADR-0006](ADR-0006-goodnotes-export-pdf-fallback.md) · **Verwandt:** [Recherche 01 §8b/§8c](../../research/01-goodnotes-dateiformat.md), [Spec 06 §7](../../specs/06-export.md)

## Kontext
ADR-0006 stand unter dem Vorbehalt eines Gerätetests: Nimmt GoodNotes eine in TypeScript erzeugte `.goodnotes`-Datei mit editierbaren Strichen an?

## Ergebnis des Spikes
- Getestet mit **Goodnotes 7.1.36 auf einem iPad 9. Gen.**: drei Dateien aus `bun run spike:goodnotes` (Commit `e102160`).
  - leer
  - kariert mit Formen, Farben, Punkt
  - liniert mit echter Handschrift aus der Pencil-Messung
- **Funktioniert:**
  - Import ohne Fehler
  - Darstellung
  - Lasso (Auswählen, Verschieben)
  - Strich-, Standard- und Präzisionsradierer
  - Umfärben
  - Weiterschreiben mit dem Stift
  - Schließen und Wiederöffnen
- **Nicht getestet:** Sync (iCloud/Goodnotes Cloud), GoodNotes Web.
- **Gefundene Mängel** betrafen nur unsere Papier-PDFs (Lage des Karo-Rasters, Rand), nicht das Dateiformat.

## Entscheidung
- **Go:** Der native `.goodnotes`-Export ist der Hauptweg. Der PDF-Fallback bleibt Sicherheitsnetz (ADR-0006).
- **Writer-Profil `gn7-schema24`:** Schema 24, nur Kugelschreiber, Hintergrund als eigenes PDF. Es wird eingefroren und nur bewusst geändert, mit neuem Gerätetest und einem Eintrag in Spec 06 §7.
- Phase 1 kann beginnen.

## Folgen
- + Das größte Projektrisiko ist entschärft.
- − Sync bleibt ungetestet: ein Risiko, falls Nutzer Goodnotes Cloud oder iCloud-Sync verwenden. Beim ersten Nutzer mit Sync nachholen.
- − Jedes GoodNotes-Update kann das ändern → Checkliste REQ-EXP-073 pro neuer App-Version.
