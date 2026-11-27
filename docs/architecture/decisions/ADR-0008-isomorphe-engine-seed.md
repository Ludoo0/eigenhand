# ADR-0008 – Isomorphe Engine mit deterministischem Seed

> **Status:** Beschlossen · **Datum:** 2026-11-26

## Kontext
Der Nutzer soll beim Tippen sofort sehen, wie die Seite aussieht. Der Export muss danach **genau** so aussehen. Zufällige Variation ist gewollt, aber reproduzierbar.

## Entscheidung
- `markup`, `paper` und `handwriting-engine` sind reines TS ohne Node- oder Bun-APIs und laufen im Browser und im Worker.
- Jede Zufallsentscheidung nutzt einen **Seeded PRNG** (z. B. xoshiro128\*\*) aus `ink-core`. Der Seed wird pro Dokument gespeichert und pro Block abgeleitet (`hash(docSeed, blockId)`). So ändert eine Änderung an Absatz 3 die Absätze 1–2 nicht.
- Das Dokument speichert `engineVersion` und `libraryVersion`. Der Worker rendert mit genau diesen Versionen neu.
- „Neu würfeln“ setzt einen neuen Seed für das Dokument oder einen einzelnen Block.

## Folgen
- + Vorschau ist gleich Export. Golden-Tests sind über Seed-Fixtures möglich.
- + Lokale Änderungen bleiben lokal.
- − Engine-Updates ändern die Optik alter Dokumente, außer man pinnt `engineVersion` (Altversionen werden für bestehende Dokumente in Phase 4 eine begrenzte Zeit mitgeführt).
