# Eigenhand

**Text in deiner eigenen Handschrift – mit Export für Goodnotes.**

Eigenhand ist eine Web-App, die **getippten oder eingefügten Text in die eigene Handschrift** umsetzt und als **`.goodnotes`-Datei mit nativen, editierbaren Kugelschreiber-Strichen** exportiert – auf leere, linierte oder karierte Seiten oder direkt auf ein importiertes Arbeitsblatt (PDF oder Foto).

*A self-hosted web app that turns typed text into your own handwriting and exports it as a `.goodnotes` file with real, editable pen strokes. Documentation is in German.*

> **Inoffiziell.** Dieses Projekt ist nicht mit Goodnotes Ltd. verbunden und wird von Goodnotes weder unterstützt noch geprüft. „Goodnotes“ wird nur beschreibend verwendet. Das Dateiformat ist nicht offiziell dokumentiert; jedes Goodnotes-Update kann den Import brechen. Als Rückfall gibt es immer ein PDF.

## Wie es funktioniert
- **Handschriftproben** schreibst du einmal live im Browser (iPad + Apple Pencil oder ein anderer Stift). Daraus entsteht eine **Glyphenbibliothek** aus echten Strichen – kein Machine Learning, keine KI ([ADR-0004](docs/architecture/decisions/ADR-0004-keine-ki.md), [ADR-0005](docs/architecture/decisions/ADR-0005-glyphen-bibliothek.md)).
- Die **Engine** setzt Text daraus zusammen, mit natürlicher Variation, Mathe-Notation und schriftlichem Rechnen ([ADR-0007](docs/architecture/decisions/ADR-0007-inkdocument-mm.md), [ADR-0008](docs/architecture/decisions/ADR-0008-isomorphe-engine-seed.md)).
- **Arbeitsblätter:** PDF oder Foto hochladen, entzerren, Schreibfelder werden erkannt, Text eintragen, auf dem Original exportieren ([ADR-0018](docs/architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md)).
- **Export** über einen eigenen TypeScript-Writer für `.goodnotes`; jede Datei wird vor dem Download geprüft ([ADR-0006](docs/architecture/decisions/ADR-0006-goodnotes-export-pdf-fallback.md)).
- **Multi-User im engeren Kreis:** Konten nur per Einladung, Handschrift pro Konto verschlüsselt, Crypto-Shredding beim Löschen ([ADR-0009](docs/architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md), [ADR-0017](docs/architecture/decisions/ADR-0017-crypto-shredding-aufbewahrung.md)).

## Stack
Bun + TypeScript (strict) im Workspace-Monorepo · `apps/web` React, Vite, Tailwind, shadcn/ui · `apps/api` Hono, Drizzle, better-auth · `apps/worker` pg-boss · Postgres, MinIO, Docker Compose. Überblick: [docs/architecture/overview.md](docs/architecture/overview.md).

## Schnellstart (Entwicklung)
Voraussetzungen: [Bun](https://bun.sh) 1.4, Docker.

```sh
bun install
cp .env.example .env          # Werte setzen, u. a. DATA_MASTER_KEY (32 Byte, base64)
bun run infra:up              # Postgres, MinIO, Mailpit
bun run db:migrate
bun run dev                   # api :3000, worker, web https://localhost:5173
```

| Befehl | Zweck |
|---|---|
| `bun run check` | Typecheck, Lint, Tests |
| `bun run e2e` | Playwright (Chromium + WebKit/iPad) |
| `bun run stack:up` | kompletter Docker-Stack mit Caddy (siehe [infra/README.md](infra/README.md)) |
| `bun run backup` / `restore` | Backup inkl. getrenntem Schlüsselbund |

Für den Test auf dem iPad braucht die Seite HTTPS im LAN (Secure Context für Pencil-Events).

## Betrieb (Produktion)
Eigenhand läuft als Docker-Stack auf einem eigenen Server – per `docker compose` mit Let's Encrypt oder über [Dokploy](https://dokploy.com). Fertige Images entstehen nach grüner CI in der GitHub Container Registry. Anleitung: [docs/process/deploy.md](docs/process/deploy.md), Entscheidung: [ADR-0020](docs/architecture/decisions/ADR-0020-produktion-docker-dokploy.md).

## Projektstatus
Eigenhand ist ein privates Projekt für den eigenen Kreis (Familie und Freunde), das offen geteilt wird. Es gibt keinen öffentlichen Dienst und keine Supportzusage. Issues und Pull Requests sind willkommen, werden aber nach Zeit und Interesse bearbeitet. Sicherheitslücken bitte vertraulich melden, siehe [SECURITY.md](SECURITY.md).

## Dokumentation
Alles Weitere steht in [`docs/`](docs/README.md): Specs mit Anforderungs-IDs, Architekturentscheidungen (ADRs), Recherche zum Dateiformat und der aktuelle [Stand](docs/STATUS.md). Die Arbeitsweise im Projekt steht im [Runbook](docs/process/hypervisor-runbook.md) und in [`CLAUDE.md`](CLAUDE.md).

## Datenschutz für Beitragende
Niemals echte Handschriftproben, Arbeitsblätter, Goodnotes-Exporte (`fixtures/private/`) oder Secrets committen. Tests mit echten Dateien laufen nur lokal über `GOLDEN_DIR` und werden sonst übersprungen.

## Lizenz
[MIT](LICENSE) · Hinweise zu Drittprojekten: [NOTICE](NOTICE)
