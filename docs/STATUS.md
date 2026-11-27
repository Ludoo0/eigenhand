# Projektstatus

> **Stand:** 2026-11-27 · Diese Datei wird bei jedem nennenswerten Fortschritt aktualisiert (neueste Einträge oben im Verlauf).

## Aktuell
- **Phase:** 0 – Spike ([Roadmap](specs/11-roadmap.md#phase-0--spike)), **läuft** (seit 2026-11-27).
- **Erledigt:**
  - `git init` (Branch `main`, **noch kein Commit**), `.gitignore`, Biome, strenge TS-Konfiguration.
  - Bun-Workspace mit `packages/ink-core` (Schemas, Einheiten, RNG, 9 Tests grün) und dem Platzhalter `packages/goodnotes`.
  - `apps/pencil-lab` (REQ-RMP-005): Kompilierung und Auslieferung über HTTPS geprüft. **Noch nicht auf dem iPad getestet.**
- **Wartet auf den Projektinhaber:**
  1. Freigabe für den ersten Commit.
  2. Pencil-Lab auf dem iPad ausprobieren (`bun run lab`, `https://<PC-IP>:5173`), Messung als JSON speichern.
  3. Golden Files: `.goodnotes`-Exporte vom iPad, jeweils eine Seite:
     - leer
     - liniert
     - kariert
     - importiertes PDF
     - kariert mit wenigen Kugelschreiber-Strichen
     - dieselbe Seite nach einer Lasso-Verschiebung
     - dazu GoodNotes-Version, iPad-Modell und Pencil-Modell
     - Ablage: `fixtures/private/` (nie ins öffentliche Repo, [ADR-0009](architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md))

## Nächste Schritte (Phase 0)
1. ~~`git init` und `.gitignore`~~ ✓ (Commit wartet auf Freigabe)
2. ~~Bun-Workspace-Grundgerüst~~ ✓ (REQ-RMP-001, Skript `spike:goodnotes` folgt mit dem Writer)
3. Reader → JSON-Dump der Golden Files, Abgleich mit der goodnotes-codec-Format-Doku (REQ-RMP-003).
4. Writer-Prototyp: A4, Karo-PDF, ca. 50 Kugelschreiber-Striche, LZ4/`bv41`, Selbstprüfung mit eigenem Reader, `bun run spike:goodnotes` (REQ-RMP-002).
5. ~~Pencil-Messseite~~ ✓ gebaut (REQ-RMP-005). Offen: Messung auf dem iPad, Ergebnisse in Recherche 03 nachtragen.
6. iPad-Test des Inhabers nach Checkliste REQ-EXP-073. Optional die `/Ink`-Gegenprobe (REQ-RMP-006).
7. Ergebnis festhalten:
   - Go/No-Go als ADR-0010
   - Kompatibilitätsmatrix in [Spec 06](specs/06-export.md) §7 ausfüllen
   - Pencil-Messwerte in [Recherche 03](research/03-erfassung-im-browser.md) nachtragen

## Offene Punkte (außer Phase 0)
- Lineatur-Maße in [Spec 05](specs/05-seiten-und-arbeitsblaetter.md) an echten Heften nachmessen (aktuell [U]).
- Offene Fragen am Ende jeder Spec.

## Verlauf
- **2026-11-27 (2):** Phase 0 gestartet: Grundgerüst (Bun-Workspace, `ink-core`, Biome, TS strict) und Pencil-Lab gebaut. Git initialisiert, kein Commit.
- **2026-11-27:**
  - Betrieb nur im engeren Kreis, Repo eventuell Open Source (MIT) → [ADR-0009](architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md).
  - Spec 09 und Roadmap angepasst (Konten nur per Einladung, keine formale DSFA).
  - `CLAUDE.md` und `STATUS.md` angelegt.
- **2026-11-26:**
  - Recherche (Format, Synthese, Erfassung, Arbeitsblätter, Datenschutz).
  - Entscheidung gegen KI ([ADR-0004](architecture/decisions/ADR-0004-keine-ki.md)).
  - Stack beschlossen: Bun/TS, React+Vite, Postgres/Docker. Specs 00–11, Architektur, ADR-0001–0008.
