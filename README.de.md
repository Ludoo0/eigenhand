<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/og-dark.png">
    <img src="assets/brand/og-light.png" alt="Eigenhand – getippter Text in deiner eigenen Handschrift, exportiert als editierbare Striche für Goodnotes" width="840">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/Ludoo0/eigenhand/actions/workflows/ci.yml"><img src="https://github.com/Ludoo0/eigenhand/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/Lizenz-MIT-2443C9" alt="Lizenz: MIT"></a>
  <img src="https://img.shields.io/badge/selbst%20gehostet-Docker%20%C2%B7%20Dokploy-1B1D23" alt="Selbst gehostet mit Docker oder Dokploy">
</p>

# Eigenhand

[English](README.md) · **Deutsch**

**Getippter Text in deiner eigenen Handschrift – mit Export als echte, editierbare Striche für Goodnotes.**

Du schreibst einmal ein paar Handschriftproben auf dem iPad. Danach tippst oder fügst du Text ein, und Eigenhand setzt ihn in deiner Schrift auf eine leere, linierte oder karierte Seite oder direkt in die Felder eines Arbeitsblatts. Heraus kommt eine `.goodnotes`-Datei mit nativen Kugelschreiber-Strichen, die du in Goodnotes wie selbst geschrieben weiterbearbeiten kannst.

> [!NOTE]
> **Inoffiziell.** Eigenhand ist nicht mit Goodnotes Ltd. verbunden und wird von Goodnotes weder unterstützt noch geprüft. „Goodnotes“ steht hier nur beschreibend für die Kompatibilität. Das Dateiformat ist nicht offiziell dokumentiert, ein Goodnotes-Update kann den Import brechen. Als Rückfall gibt es immer ein PDF.

## Was Eigenhand kann
- **Deine Schrift, keine KI.** Proben schreibst du live im Browser, mit Apple Pencil oder einem anderen Stift, mit oder ohne Druck. Daraus entsteht eine Glyphenbibliothek aus echten Strichen. Die Engine setzt Text mit natürlicher Variation daraus zusammen. Es gibt kein Machine Learning und keine Cloud-KI ([ADR-0004](docs/architecture/decisions/ADR-0004-keine-ki.md), [ADR-0005](docs/architecture/decisions/ADR-0005-glyphen-bibliothek.md)).
- **Seiten und Papier:** leer, liniert (Schul-Lineaturen) oder kariert, A4 und A5, Schrift und Layout pro Dokument einstellbar.
- **Mathe:** Alltagsnotation und TeX, Brüche, Wurzeln, Exponenten und schriftliches Rechnen im Karo.
- **Arbeitsblätter:** PDF oder Foto hochladen und mit vier Punkten entzerren. Die Schreibfelder werden erkannt, du tippst in jedes Feld und exportierst auf das Original-Blatt ([ADR-0018](docs/architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md)).
- **Export:** ein eigener TypeScript-Writer für `.goodnotes`. Jede Datei wird vor dem Download geprüft, bei Fehlern gibt es ein PDF ([ADR-0006](docs/architecture/decisions/ADR-0006-goodnotes-export-pdf-fallback.md)).
- **MCP-Server:** Verbinde deinen eigenen KI-Assistenten, zum Beispiel Claude. Er kann deine Dokumente lesen und, wenn du es erlaubst, Texte für dich anlegen ([Anleitung](#ki-assistenten-verbinden-mcp), [ADR-0026](docs/architecture/decisions/ADR-0026-mcp-server.md)). Eigenhand selbst ruft keine KI auf.
- **Deutsch und Englisch:** Oberfläche und Mails gibt es in beiden Sprachen, umschaltbar pro Konto ([ADR-0027](docs/architecture/decisions/ADR-0027-zweisprachigkeit.md)).
- **Für den engeren Kreis:** Konten nur per Einladung, Passkeys und Einmal-Codes, Rollen, Admin-Bereich ([ADR-0009](docs/architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md), [ADR-0014](docs/architecture/decisions/ADR-0014-konten-sicherheit-phase4.md)).
- **Datenschutz:**
  - Die Handschrift ist pro Konto verschlüsselt. Beim Löschen eines Kontos wird sein Schlüssel vernichtet (Crypto-Shredding), auch in Backups.
  - Inaktive Konten werden gelöscht.
  - Es gibt einen Datenexport.
  - Hochgeladene Dateien werden in einer Sandbox ohne Netz verarbeitet ([ADR-0017](docs/architecture/decisions/ADR-0017-crypto-shredding-aufbewahrung.md)).

## So läuft es ab
1. **Proben schreiben:** Im Recorder schreibst du die Zeichen einmal mit dem Stift. Die Vorschau zeigt sofort, welche Zeichen noch fehlen.
2. **Text eingeben:** Tippe oder füge Text in ein Dokument ein, oder fülle die Felder eines importierten Arbeitsblatts. Die Vorschau zeigt live deine Handschrift.
3. **Exportieren:** Lade die `.goodnotes`-Datei herunter und öffne sie in Goodnotes. Die Striche lassen sich dort auswählen, verschieben, umfärben und radieren.

## KI-Assistenten verbinden (MCP)
In Claude Code, mit der Adresse deiner Instanz:

```bash
claude mcp add --transport http --scope user eigenhand https://<deine-domain>/mcp
claude mcp login eigenhand
```

Der Browser öffnet sich, du meldest dich wie gewohnt an und wählst „Nur lesen“ oder „Lesen und schreiben“. Andere Assistenten brauchen nur die Adresse `https://<deine-domain>/mcp` (Streamable HTTP, OAuth).

Danach reicht zum Beispiel: „Leg mir in Eigenhand einen Lernzettel zur Bruchrechnung an, kariert, mit drei Beispielen.“ Claude kann:
- deine Profile und Dokumente auflisten und Texte lesen,
- neue Dokumente anlegen, auch mit Formeln und schriftlichem Rechnen,
- Titel und Text bestehender Dokumente ändern (nicht auf Arbeitsblättern).

Du bekommst einen Link, prüfst das Ergebnis in deiner Handschrift und exportierst selbst. Löschen und Exportieren bleibt in der App.

**Datenschutz:** Der Anbieter des Assistenten erhält die Titel und Texte deiner Dokumente und die Namen deiner Profile, aber keine Handschriftproben. Unter **Einstellungen → KI-Assistenten (MCP)** trennst du die Verbindung wieder.

## Selbst betreiben
Eigenhand läuft als Docker-Stack auf einem eigenen Server:
- per `docker compose`; Caddy holt dabei Zertifikate von Let's Encrypt
- oder über [Dokploy](https://dokploy.com)

Mitgeliefert sind Postgres, ein RustFS-Speicher (S3) und ein Backup-Container: tägliche, verschlüsselte Backups, optional auf ein S3-Ziel, mit Restore-Test. Die Images baust du auf dem Server, oder du ziehst sie fertig aus der GitHub Container Registry.

```sh
cp .env.production.example .env     # Domain, Secrets, SMTP eintragen
docker compose -f docker-compose.prod.yml -f docker-compose.standalone.yml --env-file .env up -d --build
```

Schritt für Schritt, auch für Dokploy (auf Englisch): **[docs/process/deploy.md](docs/process/deploy.md)** ([ADR-0020](docs/architecture/decisions/ADR-0020-produktion-docker-dokploy.md)).

## Entwicklung
Voraussetzungen: [Bun](https://bun.sh) 1.4 und Docker.

```sh
bun install
cp .env.example .env          # u. a. DATA_MASTER_KEY setzen (32 Byte, base64)
bun run infra:up              # Postgres, RustFS (S3), Mailpit
bun run db:migrate
bun run dev                   # api :3000, worker, web https://localhost:5173
```

| Befehl | Zweck |
|---|---|
| `bun run check` | Typecheck, Lint und alle Tests (muss grün sein) |
| `bun run e2e` | Playwright gegen den Dev-Server (Chromium und WebKit/iPad) |
| `bun run e2e:flow` | kompletter Ablauf mit API, Datenbank und Speicher |
| `bun run e2e:english` | kompletter Ablauf auf Englisch, sucht jede Ansicht nach deutschen Resten ab |
| `bun run format` | Biome formatiert und sortiert Imports |
| `bun run stack:up` | lokaler Docker-Stack mit Caddy ([infra/README.md](infra/README.md)) |
| `bun run brand:render` | Logos, Icons und Vorschaubilder neu rendern (`assets/brand/`) |

Mails mit Magic Link landen in der Entwicklung in Mailpit (http://localhost:8025). Für den Test auf dem iPad braucht die Seite HTTPS im LAN, weil Pencil-Events einen Secure Context voraussetzen.

### Aufbau
```
apps/
  web/        React + Vite + Tailwind + shadcn/ui
  api/        Hono + Drizzle + better-auth
  worker/     pg-boss-Jobs (Export, Analyse, Aufräumen)
packages/
  ink-core/            Typen, Einheiten (mm), Seeded RNG
  markup/              Text- und Mathe-Parser
  handwriting-engine/  Layout aus der Glyphenbibliothek (isomorph)
  paper/               Lineaturen, Karo, Papier-PDFs
  goodnotes/           Reader, Writer und Validator für .goodnotes
  pdf-export/          PDF-Fallback
  worksheet/           Arbeitsblatt-Analyse (pdf.js, OpenCV.js, sharp)
  api-contract/        gemeinsame zod-Schemas und Endpunkte
infra/        Compose, Dockerfiles, Caddy, Backup-Skripte
docs/         Specs, ADRs, Recherche, Betrieb
```
Den Überblick gibt [docs/architecture/overview.md](docs/architecture/overview.md). Specs mit Anforderungs-IDs, alle Architekturentscheidungen und die Recherche zum Dateiformat findest du in [`docs/`](docs/README.md), den aktuellen Stand in [docs/STATUS.md](docs/STATUS.md).

## Mitmachen
Beiträge sind willkommen. Bitte lies vorher **[CONTRIBUTING.md](CONTRIBUTING.md)**, besonders die Regeln zu privaten Daten. Sicherheitslücken meldest du bitte vertraulich, wie in [SECURITY.md](SECURITY.md) beschrieben.

## Projektstatus
Hintergrund und technische Entscheidungen stehen auf der [Projektseite](https://ludoo.dev/projects/eigenhand). Wie der `.goodnotes`-Export funktioniert, erklärt der englische Artikel [Writing editable Goodnotes strokes from code](https://ludoo.dev/en/blog/editable-goodnotes-strokes).

Eigenhand ist ein privates Projekt für Familie und Freunde, das offen geteilt wird. Es gibt keinen öffentlichen Dienst und keine Support-Zusage. Issues und Pull Requests werden nach Zeit und Interesse bearbeitet. Getestet ist es mit Goodnotes 7.1.36 auf dem iPad, der Sync über iCloud oder die Goodnotes Cloud ist ungetestet.

## Lizenz
[MIT](LICENSE). Hinweise zu Drittprojekten und Schriften stehen in [NOTICE](NOTICE).
