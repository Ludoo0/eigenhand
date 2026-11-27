# Projektstatus

> **Stand:** 2026-11-27 · Diese Datei wird bei jedem nennenswerten Fortschritt aktualisiert (neueste Einträge oben im Verlauf).

## Aktuell
- **Phase:** 0 – Spike ([Roadmap](specs/11-roadmap.md#phase-0--spike)), **läuft** (seit 2026-11-27).
- **Erledigt:**
  - Grundgerüst (Commit `becd122`): Bun-Workspace, `packages/ink-core`, Biome, TS strict.
  - `apps/pencil-lab`: **auf dem iPad gemessen**, Ergebnisse in [Recherche 03 §1a](research/03-erfassung-im-browser.md). Wichtigster Befund: Der Stift des Inhabers hat **keinen Drucksensor** (→ REQ-SMP-021/022).
  - Golden Files liegen in `fixtures/private/`: Goodnotes 7.1.36, iPad 9. Gen., No-Name-Stift.
  - **Reader-Grundlagen** in `packages/goodnotes`: schemaloser Protobuf-Decoder, Apple-LZ4 (`bv41`), Dump-Werkzeug (`bun run gn:dump <datei> [ordner]`).
    - Alle 6 Golden Files sind dekodiert. Das Format ist gegen die echten Dateien geprüft, siehe [Recherche 01 §8b](research/01-goodnotes-dateiformat.md).
    - Bestätigt: Schema 24, Faktor 11/6, LZ4-Framing, TPL-Layout, quadratische Bézier-Segmente, Farbe als float32.
- **Wartet auf den Projektinhaber:**
  1. Freigabe für den Commit (Reader-Grundlagen, Doku-Updates, Pencil-Lab-Fix).
  2. Rückfrage: Wurde beim „Lasso“-Export wirklich verschoben? Die Geometrie ist identisch mit „Kugelschreiber“. Und wurden in „Kugelschreiber“ Striche radiert (7 von 13 sind als gelöscht markiert)?

## Nächste Schritte (Phase 0)
1. ~~`git init` und `.gitignore`~~ ✓
2. ~~Bun-Workspace-Grundgerüst~~ ✓ (REQ-RMP-001, Skript `spike:goodnotes` folgt mit dem Writer)
3. ~~Reader → JSON-Dump~~ ✓ (Analyse). Offen: typisierter Reader (`readGoodnotes()` → Seiten, Striche als InkDocument) als Validator für den Writer (REQ-RMP-003).
4. Writer-Prototyp: A4, Karo-PDF, ca. 50 Kugelschreiber-Striche, LZ4/`bv41`, Selbstprüfung mit eigenem Reader, `bun run spike:goodnotes` (REQ-RMP-002).
5. ~~Pencil-Messseite + Messung~~ ✓ (REQ-RMP-005)
6. iPad-Test des Inhabers nach Checkliste REQ-EXP-073. Optional die `/Ink`-Gegenprobe (REQ-RMP-006).
7. Ergebnis festhalten:
   - Go/No-Go als ADR-0010
   - Kompatibilitätsmatrix in [Spec 06](specs/06-export.md) §7 ausfüllen
   - Pencil-Messwerte in [Recherche 03](research/03-erfassung-im-browser.md) nachtragen

## Offene Punkte (außer Phase 0)
- Lineatur-Maße in [Spec 05](specs/05-seiten-und-arbeitsblaetter.md) an echten Heften nachmessen (aktuell [U]).
- Offene Fragen am Ende jeder Spec.

## Verlauf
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
