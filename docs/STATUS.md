# Projektstatus

> **Stand:** 2026-11-27 · Diese Datei wird bei jedem nennenswerten Fortschritt aktualisiert (neueste Einträge oben im Verlauf).

## Aktuell
- **Phase:** 0 – Spike ([Roadmap](specs/11-roadmap.md#phase-0--spike)), **läuft** (seit 2026-11-27).
- **Erledigt:**
  - Grundgerüst (Commit `becd122`): Bun-Workspace, `packages/ink-core`, Biome, TS strict.
  - `apps/pencil-lab`: **auf dem iPad gemessen**, Ergebnisse in [Recherche 03 §1a](research/03-erfassung-im-browser.md). Wichtigster Befund: Der Stift des Inhabers hat **keinen Drucksensor** (→ REQ-SMP-021/022).
  - Golden Files liegen in `fixtures/private/`: Goodnotes 7.1.36, iPad 9. Gen., No-Name-Stift.
  - Commit `e9ea571`: Protobuf-/LZ4-Decoder, Dump-Werkzeug, Phase-0-Befunde in der Doku.
  - **Reader, Writer und Validator** in `packages/goodnotes` (noch nicht committet):
    - `readGoodnotes()` liest alle 7 Golden Files, inklusive Lasso-Versatz und gelöschter Striche.
    - `writeGoodnotes()` erzeugt Dateien mit eigenem PDF-Hintergrund. Die Feldsignaturen sind identisch zu den Golden Files.
    - `validateGoodnotes()` prüft vor der Auslieferung.
    - Dazu `packages/paper` (Papier-PDFs: leer, kariert 5 mm, liniert L4/Erwachsene, gepunktet). 23 Tests grün.
  - **Testdateien für das iPad:** `bun run spike:goodnotes [--lab <messung.json>]` erzeugt `out/spike-*.goodnotes` (siehe [Recherche 01 §8c](research/01-goodnotes-dateiformat.md)).
  - Commit `0fbd5f4`: Reader, Writer, Validator, Papier-PDFs.
  - **iPad-Test bestanden** (Goodnotes 7.1.36): Import, Lasso, alle drei Radierer, Umfärben, Weiterschreiben, Wiederöffnen. Sync nicht getestet. Ergebnis in [Spec 06 §7](specs/06-export.md).
  - Papier korrigiert (nach Gerätetest, **vom Inhaber auf dem iPad bestätigt**): randlos wie GoodNotes, Karo ab Blattecke ausgerichtet, `paperGeometry()`. Die Spike-Kreuze lagen 1 mm neben dem Raster, weil das alte Karo bei y = 11 mm begann. Das war ein Fehler in den Testdaten, kein Skalierungsfehler.
- **Wartet auf den Projektinhaber:**
  1. **Freigabe von [ADR-0010](architecture/decisions/ADR-0010-phase0-go-nativer-export.md)** (Go, Status „Vorgeschlagen“). Der Inhaber gibt eigene Anweisungen, sobald alles für Phase 1 bereit ist.
  2. Anweisungen für Phase 1 (kommen vom Inhaber).

## Nächste Schritte (Phase 0)
1. ~~`git init` und `.gitignore`~~ ✓
2. ~~Bun-Workspace-Grundgerüst~~ ✓ (REQ-RMP-001)
3. ~~Reader~~ ✓ (REQ-RMP-003)
4. ~~Writer-Prototyp + `bun run spike:goodnotes`~~ ✓ (REQ-RMP-002). Offen: Thumbnail wird über `Bun.file` geladen, das ist noch nicht browser-tauglich (für Phase 0 egal).
5. ~~Pencil-Messseite + Messung~~ ✓ (REQ-RMP-005)
6. iPad-Test des Inhabers nach Checkliste REQ-EXP-073. Optional die `/Ink`-Gegenprobe (REQ-RMP-006).
7. Ergebnis festhalten:
   - Go/No-Go als ADR-0010
   - Kompatibilitätsmatrix in [Spec 06](specs/06-export.md) §7 ausfüllen

## Offene Punkte (außer Phase 0)
- Lineatur-Maße in [Spec 05](specs/05-seiten-und-arbeitsblaetter.md) an echten Heften nachmessen (aktuell [U]).
- Offene Fragen am Ende jeder Spec.

## Verlauf
- **2026-11-27 (5):**
  - iPad-Test bestanden.
  - ADR-0010 (Go) vorgeschlagen.
  - Papier randlos und am Blatt ausgerichtet, `paperGeometry()` ergänzt, 26 Tests.
- **2026-11-27 (4):**
  - Lasso2 analysiert: Verschieben = Versatz in Feld 6, Geometrie bleibt.
  - Notes-ID = UUID + 1 mit Übertrag.
  - Reader, Writer, Validator, Papier-PDFs und Tests gebaut. Spike-Dateien erzeugt.
- **2026-11-27 (3):**
  - Pencil-Messung ausgewertet: ~250 Hz mit Coalescing, kein Druck, Neigung vorhanden, `pointerup`-Zeitstempel nicht monoton. Spec 02 angepasst: REQ-SMP-021/022 neu, REQ-SMP-007 gestrichen.
  - Golden Files dekodiert, Recherche 01 §8b ergänzt.
- **2026-11-27 (2):** Phase 0 gestartet: Grundgerüst (Bun-Workspace, `ink-core`, Biome, TS strict) und Pencil-Lab gebaut. Git initialisiert, kein Commit.
- **2026-11-27:**
  - Betrieb nur im engeren Kreis, Repo eventuell Open Source (MIT) → [ADR-0009](architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md).
  - Spec 09 und Roadmap angepasst (Konten nur per Einladung, keine formale DSFA).
  - `CLAUDE.md` und `STATUS.md` angelegt.
- **2026-11-26:**
  - Recherche (Format, Synthese, Erfassung, Arbeitsblätter, Datenschutz).
  - Entscheidung gegen KI ([ADR-0004](architecture/decisions/ADR-0004-keine-ki.md)).
  - Stack beschlossen: Bun/TS, React+Vite, Postgres/Docker. Specs 00–11, Architektur, ADR-0001–0008.
