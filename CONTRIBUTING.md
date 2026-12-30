# Mitmachen bei Eigenhand

Danke, dass du beitragen willst! Eigenhand ist ein kleines, privat betriebenes Projekt (siehe [Projektstatus](README.de.md#projektstatus)). Beiträge werden gern angenommen, aber nach Zeit und Interesse geprüft. Bei größeren Änderungen eröffne bitte zuerst ein Issue, damit wir die Richtung abstimmen können, bevor du viel Arbeit hineinsteckst.

*English is fine for issues and pull requests. The code base, docs and UI are mostly German; identifiers, paths and commit messages are English.*

## Grundsätze, die nicht verhandelbar sind
Diese Entscheidungen sind in ADRs festgehalten und ändern sich nur mit einem neuen ADR:
- **Keine KI-Anbindung** ([ADR-0004](docs/architecture/decisions/ADR-0004-keine-ki.md)): keine LLM-, Vision- oder Cloud-KI-Aufrufe, die App erzeugt keine Inhalte.
- **Handschrift aus echten Strichen** ([ADR-0005](docs/architecture/decisions/ADR-0005-glyphen-bibliothek.md)): Proben nur live im Recorder. Es gibt keinen Bild-Upload fremder Schrift und keine Funktion zum Nachmachen von Unterschriften.
- **Konservativer Export** ([ADR-0006](docs/architecture/decisions/ADR-0006-goodnotes-export-pdf-fallback.md)): nur Kugelschreiber, eine Breite pro Strich, jede Datei wird vor dem Download geprüft, sonst gibt es ein PDF.
- **Alle Geometrie in mm**, eine isomorphe Engine mit deterministischem Seed ([ADR-0007](docs/architecture/decisions/ADR-0007-inkdocument-mm.md), [ADR-0008](docs/architecture/decisions/ADR-0008-isomorphe-engine-seed.md)).
- **Stack:** Bun und TypeScript (strict), kein Python im Produkt ([ADR-0001](docs/architecture/decisions/ADR-0001-bun-typescript.md)–[0003](docs/architecture/decisions/ADR-0003-postgres-docker-minio.md)).
- **Inoffiziell:** keine Goodnotes-Logos oder -Vorlagen, „Goodnotes“ nur beschreibend ([ADR-0019](docs/architecture/decisions/ADR-0019-veroeffentlichung-repo.md)). Das Format wird nur aus eigenen Exporten und veröffentlichter Community-Doku erschlossen, nicht durch Dekompilieren der App.

## Private Daten – bitte unbedingt beachten
Niemals committen:
- echte Handschriftproben, Arbeitsblätter, Fotos oder Goodnotes-Exporte (auch keine „Golden Files“)
- `.env`-Dateien, Schlüssel, Passwörter und Backups

Tests mit echten Dateien laufen nur lokal. Lege die Dateien dafür in `fixtures/private/` (in `.gitignore`) oder gib einen Ordner per `GOLDEN_DIR` an. Ohne diese Dateien werden die Tests übersprungen. Testdaten im Repo erzeugen die Tests selbst (synthetisch).

## Entwicklungsumgebung
```sh
bun install
cp .env.example .env
bun run infra:up        # Postgres, RustFS (S3), Mailpit per Docker
bun run db:migrate
bun run dev
```
Mehr Befehle stehen in der [README](README.de.md#entwicklung), die Architektur in [docs/architecture/overview.md](docs/architecture/overview.md).

**Tests und Datenbank:** Die DB-Tests schreiben in die Datenbank aus `DATABASE_URL`. Lass sie nie gegen eine Datenbank mit echten Daten laufen. Nimm eine Wegwerf-DB:
```sh
docker exec gng-postgres-1 psql -U gng -d postgres -c "CREATE DATABASE gng_test"
DATABASE_URL=postgres://gng:gng@localhost:5432/gng_test bun run db:migrate
DATABASE_URL=postgres://gng:gng@localhost:5432/gng_test bun run check
```

## Pull Requests
1. Branch von `main` anlegen (z. B. `fix/export-thumbnail`, `feat/worksheet-drag-order`).
2. **`bun run check` muss grün sein** (Typecheck, Biome-Lint, alle Tests). Formatieren mit `bun run format`.
3. Für Änderungen an der Oberfläche: `bun run e2e` (Chromium und WebKit/iPad). Das Hauptgerät ist das iPad mit Stift. Prüfe Touch-Ziele (≥ 44 px) und dass alles mit und ohne Drucksensor funktioniert.
4. **Tests gehören dazu.** Neue Logik bekommt Unit-Tests. Ändert sich die Ausgabe der Engine oder des Writers, erhöhe die Version (`ENGINE_VERSION`) und begründe das im PR.
5. **Doku pflegen:**
   - Ändert sich eine Anforderung, wird die Spec in `docs/specs/` angepasst. Dabei den `Stand` aktualisieren und Anforderungs-IDs (`REQ-…`) nie neu vergeben, Gestrichenes ~~durchstreichen~~.
   - Neue Grundsatzentscheidungen kommen als neuer ADR (Vorlage `docs/architecture/decisions/ADR-0000-vorlage.md`).
   - Recherche-Aussagen bekommen einen Belegstatus [V]/[T]/[U] und Quellen.
6. **Commit-Messages** auf Englisch im Stil von [Conventional Commits](https://www.conventionalcommits.org/): `feat: …`, `fix(paper): …`, `docs: …`, `chore: …`, `ci: …`.
7. Beschreibe im PR, was du **nicht** testen konntest (z. B. kein echtes iPad, keine echte Goodnotes-Version). Angaben zum Goodnotes-Format gelten als unbestätigt, bis sie gegen echte Exporte geprüft sind.

## Fehler melden
- **Bugs:** ein Issue mit Schritten zum Nachstellen, erwartetem und tatsächlichem Verhalten, Browser und Gerät, bei Export-Problemen der Goodnotes-Version. Bitte keine echten Handschriftproben oder privaten Dokumente anhängen.
- **Sicherheitslücken:** bitte nicht öffentlich, sondern wie in [SECURITY.md](SECURITY.md) beschrieben.

## Lizenz
Mit deinem Beitrag stimmst du zu, dass er unter der [MIT-Lizenz](LICENSE) des Projekts veröffentlicht wird.
