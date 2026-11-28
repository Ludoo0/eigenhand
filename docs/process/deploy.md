# Deployment (Produktion)

> **Stand:** 2026-11-28 · Gilt für `docker-compose.prod.yml`. Lokale Entwicklung und der lokale Docker-Stack bleiben wie in [infra/README.md](../../infra/README.md). Erprobt: Stack ohne Domain (HTTP und HTTPS auf localhost), Backup, Restore, Remote-Upload. **Ungetestet:** Let's Encrypt (ACME) und Dokploy selbst, siehe Abschnitt „Teststand“.

## Überblick
Ein Stack, zwei Wege. Alle Dienste laufen unter dem Compose-Projekt `eigenhand`, **ohne Host-Ports** (außer dem Gateway im Standalone-Betrieb):

| Dienst | Aufgabe |
|---|---|
| `postgres`, `minio` (+ `minio-init`) | Datenbank und S3-Speicher (MinIO optional, externer S3 möglich) |
| `migrate` | Einmal-Job: Datenbankmigrationen (Image von `api`) |
| `api`, `worker` | HTTP-API, Hintergrundjobs |
| `worksheet-worker` | Sandbox für fremde Arbeitsblätter (Netz `sandbox`, `internal: true`, kein Internet, ADR-0018) |
| `web` | Frontend (nginx) |
| `gateway` | Caddy: einziger Einstiegspunkt, Security-Header, `/metrics` und `/readyz` nach außen 404 |
| `backup` | Tägliches verschlüsseltes Backup, optional Upload zu S3 |

Kein Mailpit: Anmeldung läuft über Mail, dafür ist ein **externer SMTP-Server** Pflicht (`SMTP_HOST`).

## Voraussetzungen
- Server mit Docker Engine ≥ 25 und Docker Compose v2 (≥ 2.24 wegen `required: false` bei `depends_on`), **RAM ≥ 4 GB** (Bauen der Images mit opencv/sharp; zur Laufzeit belegt der Sandbox-Worker bis 2 GB) und ca. 10 GB Platz für Images und Daten. Wer nur GHCR-Images zieht, braucht zum Bauen nichts, aber weiterhin ≥ 2 GB.
- DNS: A/AAAA-Eintrag der Domain (z. B. `eigenhand.example.org`) zeigt auf den Server.
- Externer SMTP-Zugang (Host, Port, Login) mit passendem Absender (SPF/DKIM).
- Nur Weg A: Firewall erlaubt eingehend TCP 80 und 443 sowie UDP 443 (HTTP/3). Alles andere bleibt zu (Postgres, MinIO und API sind nie veröffentlicht).

## Konfiguration (beide Wege)
1. `.env.production.example` kopieren (Weg A nach `.env`, Weg B: Werte in die Dokploy-Umgebung eintragen).
2. Secrets erzeugen, Befehle stehen in der Vorlage: `POSTGRES_PASSWORD`, `S3_SECRET_KEY`, `BETTER_AUTH_SECRET`, `DATA_MASTER_KEY` (`openssl rand -base64 32`), `BACKUP_PASSPHRASE`.
3. **`DATA_MASTER_KEY` und `BACKUP_PASSPHRASE` getrennt aufbewahren** (zwei Einträge im Passwortmanager plus Offline-Kopie, nie zusammen mit Backups). Ohne `DATA_MASTER_KEY` ist die gesamte Handschrift unlesbar, ohne `BACKUP_PASSPHRASE` jedes Backup.
4. Pflichtwerte fehlen? `docker compose` bricht mit einer klaren Meldung ab (z. B. „DATA_MASTER_KEY fehlt“). Zusätzlich prüfen API und Worker beim Start ihre Konfiguration (`NODE_ENV=production`) und beenden sich bei Dev-Werten, fehlendem https usw.
5. Aus `EIGENHAND_DOMAIN` werden abgeleitet: `APP_ORIGIN` und `API_ORIGIN` (`https://<domain>`), `PASSKEY_RP_ID` (die Domain), Cookies `Secure`, HSTS ein Jahr. Die Domain später zu ändern macht Passkeys unbrauchbar.

## Weg A: docker compose auf dem eigenen Server (Let's Encrypt durch Caddy)
```
git clone <repo> eigenhand && cd eigenhand
cp .env.production.example .env        # ausfüllen
docker compose -f docker-compose.prod.yml -f docker-compose.standalone.yml --env-file .env up -d --build
```
Ab jetzt geben wir die Dateien als Kurzform an: `dc` = `docker compose -f docker-compose.prod.yml -f docker-compose.standalone.yml --env-file .env`.
- Caddy holt beim ersten Aufruf das Zertifikat (braucht erreichbare Ports 80/443 und korrektes DNS). Zertifikate liegen im Volume `caddy_data`.
- `docker-compose.standalone.yml` setzt außerdem `TRUST_PROXY_HOPS=1` (nur Caddy vor der API) und lässt Caddy keinen `X-Forwarded-*`-Headern von Clients trauen.
- **Erster Login:** In `ADMIN_EMAILS` eingetragene Adressen dürfen sich immer anmelden. Auf `https://<domain>/login` die Admin-Adresse eingeben, den Code bzw. Link aus der Mail nutzen. Danach unter `/admin` Einladungen für Familie und Freunde erzeugen (Registrierung ist geschlossen, `OPEN_SIGNUP` ist in Produktion verboten).
- **Status/Logs:** `dc ps`, `dc logs -f api worker`, `curl -s https://<domain>/healthz`. Ein Dienst im Status `unhealthy` zeigt `dc logs <dienst>`.
- **Update:** `git pull && dc up -d --build` (Migrationen laufen im Dienst `migrate` automatisch vor der API). Alte Images aufräumen: `docker image prune`.
- **Stoppen:** `dc down` (Daten bleiben in den Volumes). Nie `down -v`, das löscht Datenbank, Speicher und Backups.
- **Externer S3 statt MinIO:** `COMPOSE_PROFILES=` leer lassen, `S3_*` setzen und `docker-compose.external-s3.yml` als dritte Datei anhängen. Achtung: Der Sandbox-Worker verliert dort seine Netz-Isolation (Datei erklärt warum). Entscheidung bewusst treffen.

## Weg B: Dokploy
Dokploy übernimmt TLS und Routing (Traefik). Das Gateway spricht nur HTTP auf Port 80.
1. **Neuer Dienst → Compose.** Quelle: Git (Repo-URL, Branch `main`; bei privatem Repo Deploy-Key/Token), Compose-Typ **Docker Compose**, **Compose Path:** `docker-compose.prod.yml`.
2. **Environment:** Inhalt der ausgefüllten `.env.production.example` einfügen. Dokploy legt sie als `.env` neben die Compose-Datei, die Compose-Datei liest sie per Variablen-Ersetzung (`${VAR}`), daher kein `env_file` nötig. `TRUST_PROXY_HOPS` bleibt unbelegt (Standard 2: Traefik → Caddy → API).
3. **Advanced → Isolated Deployments: AUS lassen.** Dokploy hängt damit ein eigenes, nicht-internes Netz an *jeden* Dienst. Der `worksheet-worker` käme ins Internet und an api/web, das bricht die Sandbox (REQ-NFR-022, ADR-0018). Ohne Isolated Deployments hängt Dokploy `dokploy-network` nur an den Dienst mit Domain, also `gateway`.
4. **Domains:** Domain nur für **Service `gateway`**, **Port 80**, HTTPS an, Zertifikat **Let's Encrypt**. Host = `EIGENHAND_DOMAIN`. Nie eine Domain an einen anderen Dienst, vor allem nicht an `worksheet-worker`. Das Gateway hat in der Compose-Datei explizit `networks: [default]`, damit es nach dem Zusatz von `dokploy-network` weiter `api` und `web` erreicht (ungetestet in Dokploy).
5. **Deploy.** Der erste Deploy baut alle Images auf dem Server (RAM ≥ 4 GB, ca. 5 bis 10 Minuten). Danach wie Weg A: Admin-Login, Einladungen.
- **Update:** Auto-Deploy per Webhook oder „Deploy“ im UI. Mit `pull_policy: build` wird jedes Mal gebaut (Layer-Cache), mit GHCR-Images nur gezogen.
- Die Compose-Datei hat keine `ports:` (Traefik braucht 80/443 selbst) und keine Bind-Mounts auf Repo-Dateien (die Gateway-Konfiguration steckt im Image). Daten liegen in benannten Volumes.
- **Nach dem ersten Deploy** immer „Sandbox prüfen“ ausführen (Dokploy-Terminal oder Server-Shell).
- Zusätzlich prüft der `worksheet-worker` beim Start selbst (`SANDBOX_REQUIRE_ISOLATION`, Standard true; Name vorläufig): Hat er eine Verbindung nach außen, startet er nicht. Nur `docker-compose.external-s3.yml` setzt es bewusst auf `false`.

## Images bauen oder aus GHCR ziehen
Jeder App-Dienst hat `build:` **und** `image: ${EIGENHAND_IMAGE_REGISTRY}/<dienst>:${EIGENHAND_IMAGE_TAG}`, gesteuert über `EIGENHAND_PULL_POLICY`:

| Wert | Verhalten |
|---|---|
| `build` (Standard) | Beim `up` auf dem Server aus dem Repo bauen. |
| `missing` / `always` | Fertiges Image von `EIGENHAND_IMAGE_REGISTRY` verwenden (`missing`: nur wenn lokal nicht vorhanden, `always`: bei jedem `up` prüfen). |

GHCR (Images entstehen im Workflow `.github/workflows/images.yml` nach grüner CI auf `main` und bei Tags `v*`; Tags `latest`, `sha-<kurz>`, `x.y.z`, `x.y`, `x`):
```
# in der .env:
EIGENHAND_PULL_POLICY=always
EIGENHAND_IMAGE_REGISTRY=ghcr.io/<owner-kleingeschrieben>/eigenhand
EIGENHAND_IMAGE_TAG=latest         # für Rollback/Pinning: 1.2.3 oder sha-abc1234
# privates Paket: einmal anmelden (PAT mit read:packages)
echo "$PAT" | docker login ghcr.io -u <github-user> --password-stdin
dc pull && dc up -d
```
Dokploy: unter Settings → Registry GHCR als Registry anlegen (Benutzer + PAT `read:packages`), oder die Pakete in GitHub auf „public“ stellen.
Hinweis: `migrate` nutzt das Image von `api`, `worksheet-worker` das von `worker`; sie haben kein eigenes `build`, damit gleichnamige Images nicht parallel gebaut werden.

## Update und Rollback
- **Update:** Weg A siehe oben; Weg B Deploy im UI. Vorher ein Backup auslösen: `dc run --rm backup backup`.
- **Rollback (GHCR):** `EIGENHAND_IMAGE_TAG` auf den vorherigen Tag (`sha-…` oder Version) setzen, `dc up -d`. Migrationen sind additiv; ein Rollback über eine Migration hinweg im Zweifel mit Backup-Restore (nächster Abschnitt) absichern.
- **Rollback (Build):** `git checkout <alter-commit>` und `dc up -d --build`.

## Backup und Restore
Der Dienst `backup` sichert täglich um `BACKUP_TIME` (Zeitzone `TZ`) und beim ersten Start sofort: `pg_dump` plus S3-Spiegel plus Schlüsselbund (ADR-0017), alles mit `BACKUP_PASSPHRASE` verschlüsselt, ins Volume `backups` (`/backups`, Aufbewahrung `BACKUP_RETENTION_DAYS`). Jeder Lauf entfernt die Schlüssel gelöschter Konten aus allen lokalen Backups (Crypto-Shredding).
- **Remote-Kopie (optional):** `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY` (+ `BACKUP_S3_REGION`, `BACKUP_S3_PREFIX`) setzen. Nach jedem Backup wird der Ordner hochgeladen (nur bereits verschlüsselt; ohne `BACKUP_PASSPHRASE` verweigert das Skript den Upload), alte Kopien nach Aufbewahrung gelöscht und **die Remote-`keys.json.enc` ebenfalls geshreddert** (herunterladen, filtern, neu hochladen). Schlägt der Upload fehl, gilt das Backup als fehlgeschlagen (Monitor-Alarm), die lokale Kopie bleibt. **Nicht erfasst:** Kopien, die du selbst von Hand wegkopierst.
- **Sofort sichern:** `dc run --rm backup backup`
- **Restore-Test (nichts wird verändert, Wegwerf-DB/-Bucket):** `dc run --rm backup restore:test latest`. Erwartet „RESTORE-TEST BESTANDEN“. Monatlich ausführen.
- **Echte Wiederherstellung** (z. B. neuer Server): Stack mit denselben `.env`-Werten (insbesondere `DATA_MASTER_KEY`, `BACKUP_PASSPHRASE`) starten, Backup-Ordner ins Volume `backups` legen (Remote: Ordner aus dem S3-Ziel herunterladen). Dann in eine **neue** Datenbank und den Bucket zurückspielen: `dc run --rm backup restore latest --db eigenhand_restored --bucket eigenhand`. Danach `POSTGRES_DB=eigenhand_restored` setzen und `dc up -d`. Restore in die laufende Quell-DB ist gesperrt.
- **Backups kopieren:** `docker run --rm -v eigenhand_backups:/b -v "$PWD":/out alpine tar -C /b -czf /out/backups.tgz .` (Volume-Name: `<projekt>_backups`).
- **Monitoring:** `curl https://<domain>/healthz` (Liveness). Von außen sind `/readyz` und `/metrics` gesperrt. Gesamtprüfung (API, DB, S3, Fallback-Rate, Backup-Alter): `dc run --rm backup monitor` (nutzt `METRICS_TOKEN`; Exit 1 bei Alarm, per cron/Uptime-Monitor aufrufbar).

## Sandbox prüfen
Nach jedem Deploy und jeder Änderung an Netzen oder Domains (Weg B: `docker compose -p <dokploy-projektname> …` oder Container-Terminal im UI):
```
dc exec worksheet-worker bun -e "fetch('https://example.com').then(() => console.log('INTERNET!'), () => console.log('kein Internet (ok)'))"
```

## Teststand (2026-11-28)
Getestet auf Docker Desktop mit Projekt `eigenhand-test`, Wegwerf-Secrets, Test-Mailpit (nur im Test, nie in Produktion):
- alle Dienste healthy, Migration, `/healthz`, API über Gateway, Header (CSP, HSTS), `/metrics` und `/readyz` extern 404;
- HTTPS mit Caddy-interner CA auf `localhost`, E2E `phase1-flow` und `worksheet-flow` (Chromium und WebKit/iPad) grün über `tests/e2e/playwright.stack.config.ts`;
- Sandbox: kein Internet, kein Mailpit, kein API-Zugriff, aber postgres und minio;
- Rate-Limit-Schlüssel: Standalone-Modus ignoriert gefälschte `X-Forwarded-For`-Header, Traefik-Modus (2 Hops) trennt Clients nach dem ersten Eintrag;
- Backup im Container, Restore-Test inkl. Schlüsselbund und Stichprobe, Remote-Upload mit Shredding, Monitor;
- Images aus einer lokalen Registry (`pull_policy: always`).

**Ungetestet:** echtes Let's Encrypt (ACME), Dokploy (nur Compose-Kompatibilität: keine Host-Ports, `.env` neben der Compose-Datei), echter SMTP-Server mit TLS/Login, `images.yml` auf GitHub, Remote-Retention mit alten Backups, externer S3 (nur Konfiguration geprüft).

## Risiken
- **MinIO-Image:** `bitnamilegacy/minio` ist eingefroren (Stand 2025-05), ohne Sicherheitsupdates. Mittelfristig auf externen S3 oder ein neues Image wechseln; MinIO ist nie veröffentlicht.
- **RAM:** Bauen braucht ≥ 4 GB; sonst GHCR-Images nutzen.
- **Verlust von `DATA_MASTER_KEY` oder `BACKUP_PASSPHRASE`** ist nicht behebbar.
