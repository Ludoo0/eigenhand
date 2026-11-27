# CLAUDE.md – Handschrift → GoodNotes

Anleitung für Agenten, die an diesem Repo arbeiten. **Zuerst lesen:** `docs/STATUS.md` (wo wir stehen, was als Nächstes kommt), dann `docs/README.md` (Index).

## Worum es geht
- Eine Web-App, die **getippten oder eingefügten Text** in die **eigene Handschrift** eines Profils umsetzt und als **`.goodnotes`-Datei mit nativen, editierbaren Kugelschreiber-Strichen** exportiert.
- Ziele: leere, linierte oder karierte Seiten und importierte Arbeitsblätter (PDF/Foto).
- Multi-User im **engeren Kreis** (Familie und Freunde, Konten nur per Einladung). iPad + Apple Pencil ist das Hauptgerät.
- Grundlage: Handschriftproben, die live im Browser geschrieben werden und eine Glyphenbibliothek pro Profil bilden.

## Feste Entscheidungen (nicht ohne neuen ADR ändern)
- **Keine KI-Anbindung.** Keine LLM-, Vision- oder Cloud-KI-Aufrufe, die App erzeugt keine Inhalte ([ADR-0004](docs/architecture/decisions/ADR-0004-keine-ki.md)). Schlag keine KI-Antwortgenerierung vor und baue keine ein.
- **Stack:**
  - Bun + TypeScript (strict), Bun-Workspaces-Monorepo
  - `apps/web`: React + Vite + Tailwind + shadcn/ui
  - `apps/api`: Hono + Drizzle + better-auth
  - `apps/worker`: pg-boss
  - Postgres, MinIO, Docker Compose
  - Kein Python im Produkt ([ADR-0001](docs/architecture/decisions/ADR-0001-bun-typescript.md)–[0003](docs/architecture/decisions/ADR-0003-postgres-docker-minio.md))
- **Handschrift = Glyphenbibliothek** aus echten Strichen, kein ML ([ADR-0005](docs/architecture/decisions/ADR-0005-glyphen-bibliothek.md)).
- **Export:** eigener TS-Writer für `.goodnotes`, konservativ (nur Kugelschreiber, eine Breite pro Strich). Jede Datei wird vor dem Download geprüft, bei Fehlern gibt es ein PDF ([ADR-0006](docs/architecture/decisions/ADR-0006-goodnotes-export-pdf-fallback.md)).
- **Alle Geometrie in mm**, Zwischenformat `InkDocument` ([ADR-0007](docs/architecture/decisions/ADR-0007-inkdocument-mm.md)). Engine isomorph (Browser + Worker) mit deterministischem Seed ([ADR-0008](docs/architecture/decisions/ADR-0008-isomorphe-engine-seed.md)).
- **Privatbetrieb, Repo ggf. Open Source (MIT)** ([ADR-0009](docs/architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md)):
  - Niemals echte Handschriftproben, Arbeitsblätter, Golden Files (`fixtures/private/`) oder Secrets committen.
  - Keine GoodNotes-Logos.
  - MIT-Hinweise von goodnotes-codec in `NOTICE`.
- Proben nur live im Recorder, kein Bild-Upload fremder Schrift, keine Unterschriften-Funktion.

## Zusammenarbeit mit dem Projektinhaber
- **Sprache: Deutsch.** Code-Bezeichner, Pfade und Commit-Messages auf Englisch.
- **Erst denken, dann bauen:** Der Inhaber will vor der Umsetzung Recherche, Plan und Rückfragen. Wenn er eine Frage stellt oder „mach noch nichts“ sagt, nur antworten bzw. planen, nichts umsetzen. Größere Schritte vor dem Start kurz vorschlagen und auf Freigabe warten.
- **Bei echten Entscheidungen fragen** (Optionen mit Empfehlung). Konventionelle Details selbst entscheiden und nennen.
- **Git:**
  - Es gelten die globalen Git-Regeln des Inhabers (Commit-Identität, keine Claude-Attribution).
  - **Vor jedem Commit, Push, PR, Merge, Rebase oder Tag fragen**, auch wenn es früher schon erlaubt wurde.
- **Doku pflegen:** Erkenntnisse und Entscheidungen gehören in `docs/`, nicht nur in den Chat.
  - Nach jedem nennenswerten Schritt `docs/STATUS.md` aktualisieren (Aktuell, Nächste Schritte, Verlauf).
  - Neue Entscheidung → neuer ADR (Vorlage `docs/architecture/decisions/ADR-0000-vorlage.md`). Alte ADRs nicht umschreiben, sondern als ersetzt markieren.
  - Spec-Änderungen: `Stand` aktualisieren. Anforderungs-IDs (`REQ-<PRÄFIX>-<NNN>`) nie neu vergeben, Gestrichenes ~~durchstreichen~~.
  - Recherche-Aussagen mit Belegstatus **[V]/[T]/[U]** und Quellen.
- Ehrlich berichten: Was nicht getestet wurde, als ungetestet kennzeichnen. Community-Angaben zum GoodNotes-Format gelten als unbestätigt, bis sie gegen echte Exporte geprüft sind.

## Wo was steht
| Thema | Datei |
|---|---|
| Stand & nächste Schritte | `docs/STATUS.md` |
| Index, Konventionen, Glossar | `docs/README.md` |
| Architektur, Monorepo-Layout, Datenfluss | `docs/architecture/overview.md` |
| Anforderungen | `docs/specs/00`–`11` (Roadmap = `11-roadmap.md`) |
| `.goodnotes`-Format (Struktur, Fallen, TS-Umsetzung) | `docs/research/01-goodnotes-dateiformat.md`, `docs/specs/06-export.md` |
| Verworfene KI-Recherche | `docs/archive/ki-anbindung.md` (nur Referenz) |

## Umgebung
- Windows 11, Bun 1.4.4, Git 2.49. Shell: PowerShell oder Git Bash.
- Testgerät des Inhabers: iPad 9. Gen. mit Goodnotes 7.1.36, No-Name-Stift **ohne Drucksensor** (mit Neigung). Die App muss mit und ohne Druck funktionieren.
- Test auf dem iPad mit Safari ≥ 18.2: Die Pencil-Testseite braucht **HTTPS im LAN** (Secure Context für `getCoalescedEvents`).

## Befehle
| Befehl | Zweck |
|---|---|
| `bun install` | Abhängigkeiten aller Workspaces |
| `bun test` | Tests (`packages/*/test`) |
| `bun run typecheck` | `tsc --noEmit` über alle Pakete und Apps |
| `bun run lint` / `bun run format` | Biome prüfen bzw. automatisch korrigieren |
| `bun run check` | typecheck + lint + test (vor jedem Commit) |
| `bun run lab` | Pencil-Lab (`apps/pencil-lab`) mit HTTPS (selbstsigniert) auf Port 5173, auch im LAN |
| `bun run gn:dump <datei.goodnotes> [ordner]` | .goodnotes in lesbares JSON zerlegen (Analyse). Dumps der Golden Files liegen in `fixtures/private/dumps/` |
| `bun run spike:goodnotes [--lab <messung.json>] [--out <ordner>]` | Test-.goodnotes-Dateien für den iPad-Import nach `out/` (ignoriert) |

Geplant: `docker compose up` (ab Phase 1). Tests gegen Golden Files laufen automatisch, wenn `fixtures/private/` (oder `GOLDEN_DIR`) existiert, sonst werden sie übersprungen.

## Repo-Layout (aktuell)
- `packages/ink-core`: zod-Schemas (InkDocument usw., Spec 08), Einheiten (mm/pt/GoodNotes), Seeded RNG
- `packages/goodnotes`:
  - `reader.ts` (`readGoodnotes`), `writer.ts` (`writeGoodnotes`), `validate.ts`
  - Bausteine: Protobuf (`protobuf.ts`, `pb-writer.ts`), LZ4 (`lz4.ts`, `lz4-compress.ts`), TPL (`tpl.ts`), Kurven (`geometry.ts`)
  - Werkzeuge: `scripts/dump.ts`, `scripts/spike.ts`
  - **Formatwissen steht in `docs/research/01-goodnotes-dateiformat.md` §8b/§8c** (gegen echte Exporte geprüft, gilt vor Community-Angaben)
- `packages/paper`: Papier-PDFs (pdf-lib) aus `PaperSpec`
- `apps/pencil-lab`: Wegwerf-Messseite für Phase 0 (REQ-RMP-005), wird nicht Teil von `apps/web`
- `fixtures/private/`: Golden Files des Inhabers, per `.gitignore` ausgeschlossen. `*.goodnotes` ist global ignoriert.
