# CLAUDE.md – Eigenhand

Anleitung für Agenten, die an diesem Repo arbeiten. **Zuerst lesen:** `docs/STATUS.md` (wo wir stehen, was als Nächstes kommt), dann `docs/process/hypervisor-runbook.md` (wie die Umsetzung per Agenten-Hierarchie läuft: Rollen, Modelle, Regeln, Fallstricke), dann `docs/README.md` (Index).

## Worum es geht
- Eine Web-App, die **getippten oder eingefügten Text** in die **eigene Handschrift** eines Profils umsetzt und als **`.goodnotes`-Datei mit nativen, editierbaren Kugelschreiber-Strichen** exportiert.
- Ziele: leere, linierte oder karierte Seiten und importierte Arbeitsblätter (PDF/Foto).
- Multi-User im **engeren Kreis** (Familie und Freunde, Konten nur per Einladung). iPad + Apple Pencil ist das Hauptgerät.
- Grundlage: Handschriftproben, die live im Browser geschrieben werden und eine Glyphenbibliothek pro Profil bilden.

## Feste Entscheidungen (nicht ohne neuen ADR ändern)
- **Keine KI-Anbindung.** Keine LLM-, Vision- oder Cloud-KI-Aufrufe, die App erzeugt keine Inhalte ([ADR-0004](docs/architecture/decisions/ADR-0004-keine-ki.md)). Schlag keine KI-Antwortgenerierung vor und baue keine ein. Erlaubt ist der MCP-Server, über den Nutzer ihren eigenen Assistenten verbinden ([ADR-0026](docs/architecture/decisions/ADR-0026-mcp-server.md)).
- **Stack:**
  - Bun + TypeScript (strict), Bun-Workspaces-Monorepo
  - `apps/web`: React + Vite + Tailwind + shadcn/ui
  - `apps/api`: Hono + Drizzle + better-auth
  - `apps/worker`: pg-boss
  - Postgres, RustFS (S3), Docker Compose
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
- **Texte der App immer auf Deutsch und Englisch** ([ADR-0027](docs/architecture/decisions/ADR-0027-zweisprachigkeit.md)): Oberfläche in `apps/web/src/i18n/`, Mails in `apps/api/src/mail/texts.ts`, Server- und Engine-Meldungen in `packages/api-contract/src/server-texts.ts`. `README.md` (Englisch) und `README.de.md` gemeinsam pflegen.
- **Erst denken, dann bauen:** Der Inhaber will vor der Umsetzung Recherche, Plan und Rückfragen. Wenn er eine Frage stellt oder „mach noch nichts“ sagt, nur antworten bzw. planen, nichts umsetzen. Größere Schritte vor dem Start kurz vorschlagen und auf Freigabe warten.
- **Arbeitsweise ab Phase 1:** Hypervisor orchestriert Team Leads und Worker (Runbook). Jeder Sub-Agent bekommt explizit ein passendes Modell (haiku/sonnet/opus), der Inhaber will keine Verschwendung.
- **Bei echten Entscheidungen fragen** (Optionen mit Empfehlung). Konventionelle Details selbst entscheiden und nennen.
- **Git:**
  - Es gelten die globalen Git-Regeln des Inhabers (Commit-Identität, keine Claude-Attribution).
  - **Vor jedem Commit, Push, PR, Merge, Rebase oder Tag fragen**, auch wenn es früher schon erlaubt wurde.
- **Doku pflegen:** Erkenntnisse und Entscheidungen gehören in `docs/`, nicht nur in den Chat.
  - Nach jedem nennenswerten Schritt `docs/STATUS.md` aktualisieren (Aktuell, Nächste Schritte, Verlauf).
  - Das Repo ist öffentlich: keine echten Hostnamen, IPs, lokalen Pfade, Backup-Kennungen oder Angaben zu echten Konten und zur laufenden Instanz, sondern Platzhalter (`<LAN-IP>`, `<lokale-domain>`).
  - Neue Entscheidung → neuer ADR (Vorlage `docs/architecture/decisions/ADR-0000-vorlage.md`). Alte ADRs nicht umschreiben, sondern als ersetzt markieren.
  - Spec-Änderungen: `Stand` aktualisieren. Anforderungs-IDs (`REQ-<PRÄFIX>-<NNN>`) nie neu vergeben, Gestrichenes ~~durchstreichen~~.
  - Recherche-Aussagen mit Belegstatus **[V]/[T]/[U]** und Quellen.
- Ehrlich berichten: Was nicht getestet wurde, als ungetestet kennzeichnen. Community-Angaben zum GoodNotes-Format gelten als unbestätigt, bis sie gegen echte Exporte geprüft sind.

## Wo was steht
| Thema | Datei |
|---|---|
| Stand & nächste Schritte | `docs/STATUS.md` |
| Arbeitsweise mit Agenten-Hierarchie | `docs/process/hypervisor-runbook.md` |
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
Voraussetzung: `bun install`, `.env` aus `.env.example` kopieren, Infrastruktur per `docker compose -f infra/docker-compose.yml --env-file .env up -d postgres s3 s3-init mailpit`.

| Befehl | Zweck |
|---|---|
| `bun run dev` | api (:3000) + worker + web (https://localhost:5173) parallel |
| `bun run dev:web` / `dev:api` / `dev:worker` | einzeln |
| `bun run check` | typecheck + lint + test (muss grün sein) |
| `bun run typecheck` / `lint` / `format` / `test` | einzeln |
| `bun run e2e` | Playwright (Chromium + WebKit/iPad) gegen den Vite-Dev-Server, Port 5180 |
| `bun run db:generate` / `db:migrate` | Drizzle-Migrationen (apps/api, Ordner `apps/api/drizzle`) |
| `bun run e2e:flow` | Phase-1-Hauptablauf (braucht `infra:up` + API, siehe `tests/e2e/phase1-flow.spec.ts`) |
| `bun run e2e:invitation` | Einladung per Formular mit Passkey/Code (ADR-0024), wie `e2e:flow` nur mit `E2E_DATABASE_URL` auf eine Wegwerf-DB |
| `bun run e2e:mcp` | KI-Assistent verbinden und Dokument per MCP anlegen (ADR-0026), wie `e2e:flow` nur mit Wegwerf-DB |
| `bun run e2e:english` | Durchlauf auf Englisch, sucht jede Ansicht nach deutschen Resten ab (ADR-0027), wie `e2e:flow` nur mit Wegwerf-DB |
| `bun run infra:up` / `infra:down` / `stack:up` | Postgres+RustFS+Mailpit / alles stoppen / kompletter Docker-Stack mit Caddy (siehe `infra/README.md`) |
| `bun run crypto:migrate` | Bestandsdaten verschlüsseln (ADR-0017, idempotent; braucht `DATA_MASTER_KEY` in `.env`) |
| `bun run backup` / `restore` / `restore:test` / `monitor` | Backup (inkl. Schlüsselbund + Shredding alter Backups), Restore, Restore-Test, Monitoring (siehe `infra/README.md`) |
| `bun run e2e:landing` / `e2e:landing-stack` / `lighthouse:landing` | Landingpage/Demo (ADR-0025): Dev-Server-E2E, Stack-Test (`STACK_URL`), Lighthouse mobil (`LH_URL`) |
| `bun run lab` | Pencil-Lab (HTTPS, LAN) |
| `bun run gn:dump`, `bun run spike:goodnotes` | Phase-0-Werkzeuge |

Hinweis: `bun add`/`bun install` nur zentral ausführen (sonst Konflikte in `bun.lock`). Tests setzen kein laufendes Docker voraus.

## Repo-Layout
- `apps/web` React+Vite+Tailwind v4+shadcn (`@/*`-Alias, eigene tsconfig), `apps/api` Hono+Drizzle (`src/db/schema.ts`, `src/routes/*`), `apps/worker` pg-boss (Job-Namen in `src/jobs.ts`), `apps/pencil-lab` Messseite.
- `packages/ink-core` (Basis), `markup` (AST + parse), `handwriting-engine` (`layout()`, Typen), `paper`, `goodnotes`, `pdf-export`, `worksheet`, `api-contract` (zod-Schemas, `endpoints`-Tabelle, `paths`).
- `infra/` Compose, Caddyfile, Dockerfiles. `tests/e2e/` Playwright. `.github/workflows/ci.yml`.
