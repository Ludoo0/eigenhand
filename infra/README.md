# infra – Betrieb und LAN-Zugriff

> **Produktion** (eigener Server mit Domain, Let's Encrypt, Dokploy, GHCR-Images, Backup-Container): [docs/process/deploy.md](../docs/process/deploy.md) mit `docker-compose.prod.yml` im Repo-Root. Dieses Dokument beschreibt die lokale Entwicklung und den lokalen Stack (`infra/docker-compose.yml`, Projekt `gng`).

## Entwicklung (empfohlen)
```
cp .env.example .env
bun run infra:up        # Postgres, RustFS/S3 (+Bucket), Mailpit
bun run db:migrate
bun run dev             # api :3000, worker, web https://<LAN-IP>:5173
```
Vite lauscht auf allen Interfaces (`host: true`) mit selbstsigniertem Zertifikat und leitet `/api` an `http://localhost:3000` weiter. Das iPad ruft `https://<LAN-IP>:5173` auf (IP steht in der Vite-Ausgabe unter „Network“). Mails (Magic Link) landen in Mailpit: http://localhost:8025.

## Vollständiger Stack (Docker, mit Caddy)
```
GNG_HOSTS="localhost, 192.168.x.y" bun run stack:up   # baut api/worker/web und startet alles inkl. Caddy
```
`GNG_HOSTS` (Komma-Liste, auch in `.env`) bestimmt, für welche Namen/IPs Caddy ein Zertifikat ausstellt. Danach: `https://localhost` bzw. `https://<LAN-IP>`. Migrationen laufen automatisch (Service `migrate`). Stoppen: `bun run infra:down`.
Windows-Firewall: eingehend TCP 443 (und 5173 für Dev) im Privatnetz erlauben.

## APP_ORIGIN und API_ORIGIN
- `APP_ORIGIN` (`.env`): Origin(s), über die die Web-App geöffnet wird; sonst lehnt Better Auth mit „Invalid origin“ ab. Mehrere Origins kommagetrennt, z. B. `https://localhost:5173,https://<LAN-IP>:5173,https://<LAN-IP>`.
- `API_ORIGIN`: Origin, unter dem die API aus Sicht des Browsers erreichbar ist (Basis der Magic Links). Dev über den Vite-Proxy: derselbe Origin wie die Web-App (`https://<LAN-IP>:5173`); hinter Caddy der Caddy-Origin (`https://<LAN-IP>`).
- Die E2E-Config setzt beide auf `https://localhost:5180`. Eine schon laufende API (Port 3000, `reuseExistingServer`) muss mit diesen Werten laufen; der Docker-`api`-Container vorher stoppen (`docker stop gng-api-1 gng-worker-1`).

## Zertifikatswarnung auf dem iPad
Beide Varianten nutzen eigene Zertifikate (Caddy: interne CA, Vite: selbstsigniert), deshalb zeigt Safari eine Warnung.
- **Schnell:** Warnung bestätigen („Details“ → „Webseite trotzdem öffnen“). Für `getCoalescedEvents`/Secure Context reicht das.
- **Sauber (Caddy):** Root-CA exportieren und auf dem iPad installieren:
  1. `docker cp gng-caddy-1:/data/caddy/pki/authorities/local/root.crt caddy-root.crt`
  2. Per AirDrop/Mail aufs iPad, öffnen, „Profil laden“ (Einstellungen → Allgemein → VPN & Geräteverwaltung → installieren).
  3. Einstellungen → Allgemein → Info → Zertifikatsvertrauenseinstellungen → Root vollständig vertrauen.
  Die CA gehört nicht ins Repo (`caddy-root.crt` ist in `.gitignore`). Wird die LAN-IP geändert, `GNG_HOSTS` anpassen und Caddy neu starten.

## Hinweise
- S3-Speicher: RustFS (`rustfs/rustfs`, Dienst `s3`, ADR-0023; löst `bitnamilegacy/minio` ab). S3-API `http://127.0.0.1:9000`, **Web-Konsole `http://127.0.0.1:9001/rustfs/console/`** (Login = `S3_ACCESS_KEY`/`S3_SECRET_KEY` aus `.env`). Host-Ports über `S3_PORT`/`S3_CONSOLE_PORT` änderbar (alte Namen `MINIO_PORT`/`MINIO_CONSOLE_PORT` gelten als Fallback). Den Bucket legt der Einmal-Dienst `s3-init` über die S3-API an (`infra/scripts/s3-init.ts`, kein `mc`); von Hand: `bun run s3:init`. Bun ist auf 1.4.4 gepinnt.
- **Umstieg von MinIO (lokal):** altes Volume `gng_miniodata` bleibt unangetastet. Neuen Speicher parallel auf anderen Ports starten (`S3_PORT=9100 S3_CONSOLE_PORT=9101 docker compose -f infra/docker-compose.yml --env-file .env up -d s3 s3-init`), Objekte kopieren (`SRC_S3_ENDPOINT=http://localhost:9000 SRC_S3_ACCESS_KEY=… SRC_S3_SECRET_KEY=… SRC_S3_BUCKET=gng DST_S3_ENDPOINT=http://localhost:9100 bun run s3:copy`, Ausgabe „KOPIE VOLLSTÄNDIG“), dann `docker stop gng-minio-1 && docker rm gng-minio-1 gng-minio-init-1` und `bun run infra:up` (s3 jetzt auf 9000/9001). Das Volume `gng_miniodata` löschst du erst, wenn alles läuft (`docker volume rm gng_miniodata`). Ohne Dev-Daten genügt `bun run infra:up`.
- Ports sind nur an 127.0.0.1 gebunden (Postgres, S3, Mailpit); nach außen sind nur Caddy (80/443) bzw. Vite offen.

## Backup, Restore, Monitoring (lokal)
Die Skripte in `infra/scripts` laufen lokal im Dockermodus (`pg_dump`/`psql` per `docker exec` im Postgres-Container; Objekte immer über die S3-API von `S3_ENDPOINT`, kein `mc`). In Produktion laufen dieselben Skripte im Backup-Container im **Direktmodus** (`BACKUP_MODE=direct`: `pg_dump`/`psql`/`pg_restore` per Netz, Objekte über `Bun.S3Client`, kein Docker-Socket), plus Zeitplaner (`daemon.ts`) und optionaler S3-Upload (`remote.ts`), siehe docs/process/deploy.md.
Voraussetzung: `infra:up` läuft (Container `postgres`, `s3`). Alles nutzt nur die Docker CLI und `.env`.
- **Backup:** `bun run backup` erzeugt `BACKUP_DIR/<Zeitstempel>/{db.dump, objects.tar, manifest.json}` (pg_dump -Fc, S3-Spiegel über die S3-API). Backups vor ADR-0023 heißen `minio.tar`; `restore` und `restore:test` lesen beide Namen. Ist `BACKUP_PASSPHRASE` gesetzt, werden die Dateien AES-256-GCM-verschlüsselt (`*.enc`); sonst Warnung und Klartext. Ältere Backups als `BACKUP_RETENTION_DAYS` werden gelöscht. Status in `last-backup.json`. Passphrase separat sichern.
- **Schlüsselbund (ADR-0017):** Der Dump enthält **keine Daten** von `account_keys` (`--exclude-table-data`). Deren Inhalt liegt als `keys.json.enc` (mit `BACKUP_PASSPHRASE` verschlüsselt, Hash im Manifest) neben dem Dump; `manifest.keys` nennt die Zahl. Ohne `BACKUP_PASSPHRASE` warnt das Skript und legt `keys.json` im Klartext ab (nur mit dem Master-Key umhüllte DEKs, der Master-Key liegt nie im Backup); mit `BACKUP_REQUIRE_PASSPHRASE=1` wird das Backup stattdessen verweigert. Fehlt die Tabelle (Schema vor Migration 0005), gibt es eine Warnung und kein `keys.json`.
- **Shredding in alten Backups:** Bei **jedem** Backup-Lauf liest das Skript `shredded_accounts` und entfernt diese Konten aus `keys.json.enc` **aller** Backups im Backup-Ordner (entschlüsseln, filtern, neu verschlüsseln; Datei und Manifest je per temp-Datei + rename). Ausgabe z. B. `Shredding: 1 Schlüssel in 2 von 3 Backup(s) entfernt`. Backups vor ADR-0017 ohne Schlüsselbund werden übersprungen. Scheitert es (z. B. weil die Passphrase gewechselt wurde und alte Backups nicht mehr entschlüsselbar sind), gilt der Lauf als fehlgeschlagen (Monitor-Alarm): Solche Backups löschen oder neu verschlüsseln. **Nicht erfasst:** Kopien, die du von Hand auf externe Medien gelegt hast.
- **Master-Key sichern:** `DATA_MASTER_KEY` (`.env`, 32 Byte base64) liegt nie in Backups. **Getrennt** von den Backups und von der Backup-Passphrase aufbewahren (Passwortmanager, zweite Kopie offline). Verloren = alle Handschrift unwiederbringlich verloren. Beim Restore auf einen neuen Rechner dieselbe `DATA_MASTER_KEY` in die `.env` eintragen. Bestandsdaten verschlüsseln: `bun run crypto:migrate` (idempotent).
- **Restore-Test:** `bun run restore:test [Ordner|latest]` prüft SHA-256, stellt in die Wegwerf-DB `gng_restore_test` und den Bucket `gng-restore-test` wieder her, spielt `keys.json[.enc]` in `account_keys` ein (Schlüssel ohne Konto in der DB werden übersprungen und gemeldet), vergleicht Zeilen-/Objekt-/Schlüsselzahlen mit dem Manifest, entschlüsselt eine Stichprobe von bis zu 3 Datenschlüsseln mit `DATA_MASTER_KEY` (ohne Key übersprungen) und räumt auf. Exit 1 bei Abweichung.
- **Echte Wiederherstellung:** `bun run restore -- latest --db <neue-db> [--bucket <name>]` (nur in neue DB; geschützt: Quell-DB, `gng`, `postgres`).
- **Zeitplan:** `powershell -NoProfile -File infra/schedule.ps1` (Backup täglich 03:00, Monitor alle 15 min; `-Remove` entfernt).
- **Monitoring:** `bun run monitor` prüft `/healthz`, `/readyz`, `/metrics` (braucht `METRICS_TOKEN`; Standard-URL `http://localhost:3001` = API-Container, `MONITOR_API_URL` für die Dev-API), Fallback-Rate des .goodnotes-Exports (Schwelle 5 % im 60-min-Fenster), Docker-Healthstatus, Backup-Alter, `DATA_MASTER_KEY` in der `.env` (Warnung, wenn leer/ungültig) und Klartextzeilen aus `/readyz` (falls gemeldet). Log: `logs/monitor.log`, Exit 1 bei Alarm.
- **Header/HSTS:** Caddy setzt CSP und Security-Header fürs Frontend; `GNG_HSTS` lokal `max-age=60`, mit stabilem Hostnamen `max-age=31536000; includeSubDomains`. `/metrics` und `/readyz` sind über Caddy gesperrt (404).
- **Images** sind per Digest gepinnt (Kommentar nennt die Version). Ein Update ändert Digest und Kommentar bewusst. Achtung: Die erste `infra:up` nach dem Pinning erstellt die Container neu (Daten bleiben in den Volumes).

## E2E-Flows (lokal)
- `bun run e2e` (Smoke, auch in CI), `bun run e2e:flow` (Phase 1), `bun run e2e:phase4` (Einladung, Mitglied, Datenexport, Löschung beantragen/abbrechen, Passkey nur Chromium, API-Header), `bun run e2e:ratelimit` (Rate Limit, schaltet Limits ein).
- Voraussetzung: `bun run infra:up`, migrierte DB (`DATABASE_URL` in `.env`), kein laufender gng-api-/gng-worker-Container auf derselben DB. Die Playwright-Konfiguration startet API (:3100) und Worker selbst, ohne `--watch`, mit `RATE_LIMIT_ENABLED=false` (außer `e2e:ratelimit`), und führt die Flows seriell aus.
- **E2E-Bucket:** API und Worker der Flows schreiben in den S3-Bucket `E2E_S3_BUCKET` (Standard `gng-e2e`), nicht in den Dev-Bucket `gng`. `tests/e2e/global-setup.ts` legt ihn vor dem Lauf über die S3-API an (Endpoint und Zugang aus `S3_*` bzw. `.env`; `gng` wird abgelehnt; `E2E_MINIO_CONTAINER` entfällt). Von Hand: `S3_BUCKET=gng-e2e bun run s3:init`. Aufräumen über die RustFS-Konsole. Parallele Läufe können eigene Buckets nehmen (`E2E_S3_BUCKET=gng-e2e-<name>`).
- Parallele Läufe mehrerer Worktrees: Sperre `mkdir <repo>/../.e2e-lock` (Ports 5180/3100).
- App-Container neben der Dev-Umgebung testen: nur eigene Dienste starten, z. B. `docker compose ... --profile app up -d --no-deps api worker web caddy`, damit postgres/s3/mailpit nicht neu erstellt werden.

## Landingpage und Demo (ADR-0025)
- Produktion: `infra/Caddyfile.prod` (Gateway) wählt per `DEMO_MODE` die Routen (`import demo_<modus>`), füllt `landing.tpl.html` und `privacy.tpl.html` sowie die englischen `*-en.tpl.html` für `/en` und `/en/privacy` (`/privacy` ohne Session-Cookie, Caddy-`templates`, Delimiter `@@{ … }@@`, Werte aus `LANDING_*`, `LEGAL_IMPRINT_URL`, `DEMO_MAX_CHARS`, `PUBLIC_ORIGIN`) und liefert `robots.txt`/`sitemap.xml`. `infra/Dockerfile.web` erzeugt die Templates aus `apps/web/dist/landing.html`, `privacy.html` und `*-en.html` (`infra/scripts/landing-template.ts`, Build bricht ab, wenn eine fehlt oder ein unbekannter Platzhalter bleibt); `GET /api/v1/public/config` geht unverändert an die API. Details und Prüfung: docs/process/deploy.md.
- Der lokale Stack (`infra/Caddyfile`) zeigt keine Landingpage (nur Sperre der Vorlage); im Dev-Server: `VITE_DEMO_MODE=showcase` & Co. (`.env.example`).
- Tests: `bun run e2e:landing` (Vite-Dev-Server :5181/:5182, ohne API), `bun run e2e:landing-stack` (gegen Stack/Gateway, `STACK_URL`), `bun run lighthouse:landing` (`LH_URL` kommagetrennt, Standard `/` und `/privacy`; Lighthouse 13.6.0 per bunx mit Playwright-Chromium).

## Arbeitsblatt-Sandbox (`worksheet-worker`, ADR-0018)
- Fremde Dateien (PDF, Fotos) werden nur im Worker geparst. Im Docker-Betrieb (`--profile app`) übernimmt das der eigene Dienst `worksheet-worker` (gleiches Image wie `worker`, `infra/Dockerfile.worker`).
- **Netz:** nur das interne Netz `sandbox` (`internal: true`): kein Internet, kein Host, kein Mailpit, kein Caddy. Erreichbar sind nur `postgres` und `s3` (sie hängen zusätzlich im Netz `sandbox`). Ändert man das, werden postgres/s3 beim nächsten `up` neu erstellt (Daten bleiben in den Volumes).
- **Härtung:** `read_only`, `tmpfs /tmp`, `cap_drop: ALL`, `no-new-privileges`, Benutzer `bun`, `pids_limit: 256`, `mem_limit`/`memswap_limit` 2 GB (`WORKSHEET_WORKER_MEM`; opencv plus Analyse-Threads belegen im Messlauf ca. 1 GB RSS, 2 GB lassen Reserve für große Seiten), `cpus` 1,5 (`WORKSHEET_WORKER_CPUS`). Ein Worksheet-Job gleichzeitig (`WORKSHEET_CONCURRENCY`, Standard 1).
- **Queue-Auswahl (Worker-Code):** `WORKER_QUEUES` = Allow-List (Komma-getrennt, auch die Gruppe `worksheet` = `worksheet.analyze` + `worksheet.rectify`), `WORKER_QUEUES_EXCLUDE` = Ausschlussliste; beide leer = alle Queues. `worksheet-worker` setzt `WORKER_QUEUES=worksheet`, der normale `worker` `WORKER_QUEUES_EXCLUDE=worksheet`. `bun run dev` startet weiter einen einzelnen Worker für alle Queues. SMTP ist in der Sandbox abgeschaltet.
- Start: `docker compose -f infra/docker-compose.yml --env-file .env --profile app up -d --no-deps --build worksheet-worker`. Prüfen: `docker exec gng-worksheet-worker-1 sh -c 'wget -T2 -qO- http://example.com || echo kein-internet'`.
