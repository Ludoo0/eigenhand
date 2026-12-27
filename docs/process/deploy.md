# Deployment (Produktion)

> **Stand:** 2026-11-29 · Gilt für `docker-compose.prod.yml`. Lokale Entwicklung und der lokale Docker-Stack bleiben wie in [infra/README.md](../../infra/README.md). Erprobt: Stack ohne Domain (HTTP und HTTPS auf localhost), Backup, Restore, Remote-Upload. **Ungetestet:** Let's Encrypt (ACME) und Dokploy selbst, siehe Abschnitt „Teststand“.

## Überblick
Ein Stack, zwei Wege. Alle Dienste laufen unter dem Compose-Projekt `eigenhand`, **ohne Host-Ports** (außer dem Gateway im Standalone-Betrieb):

| Dienst | Aufgabe |
|---|---|
| `postgres`, `s3` (+ `s3-init`) | Datenbank und S3-Speicher (RustFS, ADR-0023; optional, externer S3 möglich). `s3-init` legt den Bucket über die S3-API an |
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
- Nur Weg A: Firewall erlaubt eingehend TCP 80 und 443 sowie UDP 443 (HTTP/3). Alles andere bleibt zu (Postgres, S3 und API sind nie veröffentlicht).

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
- **Externer S3 statt RustFS:** `COMPOSE_PROFILES=` leer lassen, `S3_*` setzen und `docker-compose.external-s3.yml` als dritte Datei anhängen. Achtung: Der Sandbox-Worker verliert dort seine Netz-Isolation (Datei erklärt warum). Entscheidung bewusst treffen.

## Objektspeicher (RustFS)
Der mitgelieferte S3-Speicher ist RustFS (Image per Digest festgenagelt, aktuell 1.0.7; ADR-0023). Profil `s3` (Standard in `.env.production.example`); der alte Name `minio` gilt als Alias, bestehende Dokploy-Umgebungen mit `COMPOSE_PROFILES=minio` starten also unverändert. `S3_ENDPOINT` ist standardmäßig `http://s3:9000`; das Netzwerk-Alias `minio` am Dienst `s3` hält auch ein ausdrücklich gesetztes `S3_ENDPOINT=http://minio:9000` am Laufen.
- Daten: Volume `s3data` (`/data`, Nutzer 10001). Zugang: `S3_ACCESS_KEY` (Standard `eigenhand`) und `S3_SECRET_KEY`. Healthcheck: `GET /health/ready` auf Port 9000.
- **Keine Host-Ports.** Die Web-Konsole (Port 9001, Login mit `S3_ACCESS_KEY`/`S3_SECRET_KEY`) ist nur im Compose-Netz erreichbar. Zum Ansehen: Container-IP auf dem Server ermitteln (`docker inspect -f "{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}" <projekt>-s3-1`), dann vom eigenen Rechner `ssh -L 9001:<container-ip>:9001 <server>` und `http://127.0.0.1:9001/rustfs/console/` öffnen (ungetestet). Die Inhalte sind verschlüsselt (ADR-0017) und dort nicht lesbar.
- Die Sandbox (`worksheet-worker`) erreicht `s3` wie bisher `minio` über das interne Netz `sandbox`.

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
- Zusätzlich prüft der `worksheet-worker` beim Start selbst (`SANDBOX_REQUIRE_ISOLATION`, Standard true): Hat er eine Verbindung nach außen, startet er nicht. Nur `docker-compose.external-s3.yml` setzt es bewusst auf `false`.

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

## MCP-Server (ADR-0026)
Läuft ohne eigene Einstellung unter `https://<domain>/mcp`. Beim ersten Update auf eine Version mit MCP-Server:

1. **Alle Images aktualisieren, auch das Gateway.** Seine Konfiguration ist eingebacken und leitet `/mcp` und `/.well-known/oauth-*` an die API weiter. Migration `0010` ist additiv.
2. **Personen informieren:** Die Datenschutzinfo hat Version 2, alle bestätigen sie beim nächsten Aufruf einmal neu.
3. **Von außen prüfen:**
   ```
   curl -i -X POST https://<domain>/mcp                                  # 401 mit WWW-Authenticate: Bearer resource_metadata=…
   curl https://<domain>/.well-known/oauth-authorization-server          # JSON, issuer = https://<domain>/
   ```
   Kommt stattdessen HTML, ist das Gateway noch alt. Ein vorgeschalteter Reverse Proxy muss `/mcp` und `/.well-known/oauth-*` ebenfalls durchreichen.
4. **Assistenten verbinden:** siehe [README](../../README.md#ki-assistenten-verbinden-mcp).

## Backup und Restore
Der Dienst `backup` sichert täglich um `BACKUP_TIME` (Zeitzone `TZ`) und beim ersten Start sofort: `pg_dump` plus S3-Spiegel plus Schlüsselbund (ADR-0017), alles mit `BACKUP_PASSPHRASE` verschlüsselt, ins Volume `backups` (`/backups`, Aufbewahrung `BACKUP_RETENTION_DAYS`). Jeder Lauf entfernt die Schlüssel gelöschter Konten aus allen lokalen Backups (Crypto-Shredding).
- **Remote-Kopie (optional):** `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY` (+ `BACKUP_S3_REGION`, `BACKUP_S3_PREFIX`) setzen. Nach jedem Backup wird der Ordner hochgeladen (nur bereits verschlüsselt; ohne `BACKUP_PASSPHRASE` verweigert das Skript den Upload), alte Kopien nach Aufbewahrung gelöscht und **die Remote-`keys.json.enc` ebenfalls geshreddert** (herunterladen, filtern, neu hochladen). Schlägt der Upload fehl, gilt das Backup als fehlgeschlagen (Monitor-Alarm), die lokale Kopie bleibt. **Nicht erfasst:** Kopien, die du selbst von Hand wegkopierst.
- **Sofort sichern:** `dc run --rm backup backup`
- **Restore-Test (nichts wird verändert, Wegwerf-DB/-Bucket):** `dc run --rm backup restore:test latest`. Erwartet „RESTORE-TEST BESTANDEN“. Monatlich ausführen.
- **Echte Wiederherstellung** (z. B. neuer Server): Stack mit denselben `.env`-Werten (insbesondere `DATA_MASTER_KEY`, `BACKUP_PASSPHRASE`) starten, Backup-Ordner ins Volume `backups` legen (Remote: Ordner aus dem S3-Ziel herunterladen). Dann in eine **neue** Datenbank und den Bucket zurückspielen: `dc run --rm backup restore latest --db eigenhand_restored --bucket eigenhand`. Danach `POSTGRES_DB=eigenhand_restored` setzen und `dc up -d`. Restore in die laufende Quell-DB ist gesperrt.
- **Backups kopieren:** `docker run --rm -v eigenhand_backups:/b -v "$PWD":/out alpine tar -C /b -czf /out/backups.tgz .` (Volume-Name: `<projekt>_backups`).
- **Monitoring:** `curl https://<domain>/healthz` (Liveness). Von außen sind `/readyz` und `/metrics` gesperrt. Gesamtprüfung (API, DB, S3, Fallback-Rate, Backup-Alter): `dc run --rm backup monitor` (nutzt `METRICS_TOKEN`; Exit 1 bei Alarm, per cron/Uptime-Monitor aufrufbar).

## Umstieg MinIO → RustFS (ADR-0023)
Einmalige Migration der Produktion (Dokploy, Projekt mit mitgeliefertem MinIO, Profil `minio`). Dauer: bei wenigen hundert Objekten etwa 15 Minuten, davon ca. 5 Minuten Wartung. **Nur ausführen, wenn gerade niemand die App braucht.** Das alte Volume wird nirgends gelöscht, der Rückweg bleibt bis zu deinem Schritt 9 offen.

Platzhalter: `<projekt>` = Compose-Projektname in Dokploy (`docker ps` zeigt Container als `<projekt>-api-1`), `dc` = `docker compose -p <projekt> -f <Pfad>/docker-compose.prod.yml --env-file <Pfad>/.env` (Dokploy-Terminal oder Server-Shell; Pfad meist `/etc/dokploy/compose/<projekt>/code`, `.env` liegt dort neben der Compose-Datei). Die Zugangswerte `S3_ACCESS_KEY` (Standard `eigenhand`), `S3_SECRET_KEY`, `S3_BUCKET` (Standard `eigenhand`) stehen in der Dokploy-Umgebung und bleiben **unverändert**. Die Befehle in Schritt 3 und 5 lesen sie aus der Shell, deshalb zuerst Schritt 0. **Alle Schritte in derselben Shell ausführen** (neue Shell oder neues Dokploy-Terminal: Schritt 0 wiederholen).

0. **Zugangsdaten in die Shell laden und prüfen** (im Verzeichnis mit der `.env`):
   ```
   cd <Pfad>
   set -a; . ./.env; set +a
   : "${S3_ACCESS_KEY:=eigenhand}" "${S3_BUCKET:=eigenhand}"
   echo "key=$S3_ACCESS_KEY bucket=$S3_BUCKET secret=${S3_SECRET_KEY:+gesetzt}"
   ```
   Erwartet: `key=… bucket=… secret=gesetzt`. Die zweite Zeile setzt die Standardwerte, die Compose intern nutzt, wenn `S3_ACCESS_KEY`/`S3_BUCKET` nicht in der `.env` stehen. Fehlt `secret=gesetzt`, ist die `.env` nicht geladen: nicht weitermachen.

1. **Backup und Test auf dem alten Stand.** `dc run --rm backup backup`, danach `dc run --rm backup restore:test latest`. Erwartet „RESTORE-TEST BESTANDEN“. Die Zeile „… N Objekte“ des Backups notieren (= Soll-Objektzahl). Das Backup-Verzeichnis (Volume `backups`) bleibt bis zum Schluss liegen.
2. **Wartung beginnen.** In Dokploy unter Domains die Domain des Dienstes `gateway` entfernen oder `dc stop gateway`. Dann alles Schreibende stoppen und den alten Speicher entfernen (nur Container, die Volumes bleiben): `dc stop gateway api worker worksheet-worker backup` und `dc rm -sf minio minio-init`.
3. **Alten Speicher als Einmal-Container starten** (mit dem alten Volume, im Netz des Projekts, unter dem Namen `minio-old`):
   ```
   docker run -d --name minio-old --network <projekt>_default \
     -v <projekt>_miniodata:/bitnami/minio/data \
     -e MINIO_ROOT_USER="$S3_ACCESS_KEY" -e MINIO_ROOT_PASSWORD="$S3_SECRET_KEY" \
     bitnamilegacy/minio:latest@sha256:451fe6858cb770cc9d0e77ba811ce287420f781c7c1b806a386f6896471a349c
   ```
   Prüfen (nach ca. 15 Sekunden):
   ```
   docker ps --filter name=minio-old --format '{{.Names}} {{.Status}}'   # muss "Up …" zeigen
   docker exec minio-old curl -fsS -o /dev/null http://localhost:9000/minio/health/live && echo OK
   docker exec minio-old printenv MINIO_ROOT_USER                         # = key aus Schritt 0
   ```
   Fehlt der Container in `docker ps`, ist er abgestürzt: `docker logs --tail 30 minio-old` (typisch: leeres oder zu kurzes Passwort, weil Schritt 0 fehlte; das Bitnami-Image verlangt mindestens 8 Zeichen). Dann `docker rm -f minio-old`, Schritt 0 wiederholen, Schritt 3 erneut. Das Volume ist davon nicht betroffen. Der Container hat bewusst keine Portfreigabe.
4. **Neue Version deployen.** In Dokploy den Stand mit ADR-0023 auswählen (Branch/Commit), in der Umgebung `COMPOSE_PROFILES=s3` setzen (`minio` funktioniert als Alias auch, `.env.production.example` nennt jetzt `s3`), „Deploy“. Der erste Deploy baut/zieht die Images und startet den neuen Dienst `s3` samt `s3-init` (legt den leeren Bucket an). **Sofort danach** wieder anhalten, damit die App nicht in den leeren Bucket schreibt: `dc stop gateway api worker worksheet-worker backup`. Prüfen: `dc ps s3 s3-init` zeigt `s3` healthy und `s3-init` beendet mit Exit 0; `dc logs s3-init` enthält „bucket ready“.
5. **Objekte kopieren** (beide Seiten über die S3-API; Ziel = neuer `s3`, Quelle = `minio-old`):
   ```
   dc run --rm --no-deps \
     -e SRC_S3_ENDPOINT=http://minio-old:9000 -e SRC_S3_ACCESS_KEY="$S3_ACCESS_KEY" \
     -e SRC_S3_SECRET_KEY="$S3_SECRET_KEY" -e SRC_S3_BUCKET="$S3_BUCKET" \
     backup s3-copy
   ```
   Erwartet am Ende „KOPIE VOLLSTÄNDIG“ und gleiche Zahl und Bytes bei Quelle und Ziel; die Objektzahl der Zeile „Vergleich“ muss der Soll-Zahl aus Schritt 1 entsprechen (nur wenn zwischen Backup und Wartung noch etwas geschrieben wurde, ist sie größer). Bei Fehlern den Befehl einfach wiederholen (idempotent: Vorhandenes wird übersprungen). Das Skript löscht nie etwas, die Quelle bleibt unverändert.
   - Meldung „SRC_S3_… fehlt oder ist leer“: Schritt 0 fehlt in dieser Shell.
   - Meldung „Quelle … nicht erreichbar“: `minio-old` läuft nicht oder hängt in einem anderen Netz (Prüfung aus Schritt 3; Netze: `docker inspect minio-old --format '{{json .NetworkSettings.Networks}}'`, bei Bedarf `docker network connect <projekt>_default minio-old`).
   - Meldung „Ziel …“: Dienst `s3` prüfen (`dc ps s3`, `dc logs s3`).
6. **Alten Einmal-Container entfernen:** `docker rm -f minio-old`. Das Volume `<projekt>_miniodata` bleibt.
7. **Starten und prüfen.** `dc up -d` (alle Dienste), Domain in Dokploy wieder eintragen bzw. `dc start gateway`. Dann:
   - `dc ps`: alle Dienste healthy, `migrate` und `s3-init` beendet (Exit 0).
   - `dc run --rm backup monitor` meldet keinen Alarm (u. a. `gng_storage_up` = S3 erreichbar); `/readyz` intern: `dc exec api bun -e "fetch('http://localhost:3000/readyz').then(async r => console.log(r.status, await r.text()))"` → 200.
   - **Stichprobe:** im Browser anmelden, ein Profil öffnen, eine bestehende Datei (Export oder Arbeitsblatt) herunterladen und öffnen; einen neuen Export erzeugen und herunterladen.
   - `dc run --rm backup backup` und `dc run --rm backup restore:test latest`: „RESTORE-TEST BESTANDEN“, Objektzahl gleich der Soll-Zahl. Das neue Backup enthält `objects.tar.enc` (alte Backups mit `minio.tar.enc` bleiben wiederherstellbar, die neuen liest allerdings nur der neue Backup-Container).
8. **Rückweg** (bei Problemen bis einschließlich Schritt 7, Daten im alten Volume sind unverändert): Wartung wie in Schritt 2 (`dc stop gateway api worker worksheet-worker backup`, `dc rm -sf s3 s3-init`), in Dokploy `COMPOSE_PROFILES=minio` und den **alten** Commit/Tag wählen (bei GHCR: `EIGENHAND_IMAGE_TAG` auf den alten Tag), „Deploy“. Der alte Stand liest das Volume `<projekt>_miniodata` wie zuvor. Das Zurückschalten ist erprobt. Was seit Schritt 7 neu geschrieben wurde (Objekte), fehlt im alten Speicher (bei Bedarf `s3-copy` in Gegenrichtung nach demselben Muster). Das neue Volume `<projekt>_s3data` bleibt zum Auswerten liegen.
9. **Aufräumen, erst nach Bestätigung** (z. B. nach 14 Tagen Betrieb und einem erfolgreichen Restore-Test auf dem neuen Stand): `docker volume rm <projekt>_miniodata`. Das entscheidest du, nicht wir. Danach entfällt auch der Rückweg.

Umgebung nach der Migration: `COMPOSE_PROFILES=s3`, `S3_ENDPOINT` leer lassen oder `http://s3:9000` (ein bestehendes `http://minio:9000` funktioniert über das Netzwerk-Alias weiter). Sonst ändert sich nichts.

## Startseite und Demo (ADR-0025)
Optional: `DEMO_MODE=showcase` zeigt Besuchern ohne Anmeldung unter `/` eine öffentliche Landingpage mit Live-Demo (läuft im Browser, speichert nichts). Angemeldete Nutzer (Session-Cookie vorhanden) sehen weiter die App. Umsetzung: Der Web-Build erzeugt `landing.html` und `privacy.html`; `infra/scripts/landing-template.ts` macht daraus beim Image-Bau die Caddy-Templates `landing.tpl.html` und `privacy.tpl.html` (die Rohdateien werden entfernt; fehlt eine oder bleibt ein unbekannter Platzhalter, bricht der Build ab), die das **Gateway** zur Laufzeit füllt (Werte HTML-escaped). Dasselbe Gateway wählt die Route und liefert `robots.txt` und `sitemap.xml`. Der Web-Container bleibt reines nginx.

| Variable | Standard | Wirkung |
|---|---|---|
| `DEMO_MODE` | `off` | `off`: alles wie bisher, überall `noindex`, `robots.txt` = `Disallow: /`. `showcase`: Landingpage, `robots.txt` erlaubt `/` und `/privacy`, `sitemap.xml` nennt beide. **Anderer Wert: das Gateway startet nicht** (`docker logs <projekt>-gateway-1`: „File to import not found: demo_<wert>“). |
| `DEMO_MAX_CHARS` | `600` | Höchstlänge des Demo-Textes, 100 bis 2000; ungültig = 600. |
| `LANDING_CONTACT_URL` | leer | `mailto:…` oder `https://…` (anderes gilt als nicht gesetzt). Leer: Knopf „Zugang anfragen“ und Kontakt im Fuß entfallen, die Seite sagt „Ein Zugang ist nur mit Einladung möglich.“ |
| `LANDING_CONTACT_LABEL` | „Zugang anfragen“ | Beschriftung des Knopfes. |
| `LEGAL_IMPRINT_URL` | leer | Link „Impressum“ im Fuß; leer: entfällt ohne Warnung. |

Die absoluten URLs (canonical, Open Graph, JSON-LD, Sitemap) stammen aus `EIGENHAND_DOMAIN`. Dokploy: Variablen im Reiter „Environment“ setzen, neu deployen (das Gateway liest sie beim Start). Das Gateway braucht dafür kein neues Image, nur das Web-Image mit der Landingpage.
`/privacy` wird bei `showcase` ohne Session-Cookie als vorgerenderte, befüllte Seite ausgeliefert (eigener Titel, `canonical` `<Domain>/privacy`, Impressum-Link nur mit `LEGAL_IMPRINT_URL`, lesbar ohne JavaScript, indexierbar); mit Cookie liefert das Gateway die App. Bei `off` ändert sich nichts.

**Öffentliche Konfiguration:** `GET /api/v1/public/config` (ohne Anmeldung, `Cache-Control: public, max-age=300`) liefert `{ demoMode, imprintUrl, contactUrl, contactLabel }`; die SPA liest daraus zur Laufzeit den Impressum-Link. Das gibt die API aus `DEMO_MODE`, `LANDING_CONTACT_URL`, `LANDING_CONTACT_LABEL` und `LEGAL_IMPRINT_URL`; `docker-compose.prod.yml` reicht alle vier an die API **und** das Gateway durch (dieselben Werte, eine Quelle in `.env`). Das Gateway lässt den Pfad unverändert durch (API-Antworten tragen `X-Robots-Tag: noindex`, das ist hier gewollt).

Header: Landingpage `Cache-Control: public, max-age=300` und `Vary: Cookie`, gehashte Assets weiter ein Jahr. Alle übrigen Antworten (App, API, Assets) tragen `X-Robots-Tag: noindex`; Landingpage, `/privacy`, `robots.txt` und `sitemap.xml` nicht (bei `off` überall `noindex`). Die CSP bleibt unverändert (JSON-LD ist ein Datenblock, kein Skript). `/landing.html`, `/landing.tpl.html`, `/privacy.html` und `/privacy.tpl.html` liefern 404.

**Prüfung nach dem Deploy** (Domain einsetzen):
```
curl -sI https://<domain>/            # showcase: 200, Cache-Control public, kein X-Robots-Tag; off: noindex
curl -s  https://<domain>/ | grep -c "__LANDING_|LANDING:IF"   # muss 0 sein
curl -s  https://<domain>/privacy | grep -c "__LANDING_|LANDING:IF"   # muss 0 sein; Titel und canonical prüfen
curl -s  https://<domain>/api/v1/public/config   # {"demoMode":"showcase","imprintUrl":…}
curl -s  https://<domain>/robots.txt ; curl -s https://<domain>/sitemap.xml
curl -sI https://<domain>/login       # X-Robots-Tag: noindex
STACK_URL=https://<domain> STACK_EXPECT_ORIGIN=https://<domain> bun run e2e:landing-stack   # optional, siehe unten
LH_URL=https://<domain>/,https://<domain>/privacy bun run lighthouse:landing                   # mobil, alle Kategorien >= 95 (Standard: STACK_URL und STACK_URL/privacy)
```
Stack-Test lokal: Compose-Projekt mit Wegwerf-Secrets und einer Override-Datei, die `gateway` auf einen Host-Port legt (`ports: ["18080:80"]`), dazu `DEMO_MODE=showcase`, `EIGENHAND_DOMAIN=localhost`; `STACK_URL=http://localhost:18080 STACK_EXPECT_ORIGIN=https://localhost bun run e2e:landing-stack`. Erwartungen (Kontakt, Impressum, Modus) über `STACK_EXPECT_*`/`STACK_DEMO_MODE` (Kopf von `tests/e2e/landing-stack.spec.ts`). Danach nur dieses Testprojekt mit `down -v` entfernen.

## Sandbox prüfen
Nach jedem Deploy und jeder Änderung an Netzen oder Domains (Weg B: `docker compose -p <dokploy-projektname> …` oder Container-Terminal im UI):
```
dc exec worksheet-worker bun -e "fetch('https://example.com').then(() => console.log('INTERNET!'), () => console.log('kein Internet (ok)'))"
```

## Teststand (2026-11-28, ergänzt 2026-11-29)
Getestet auf Docker Desktop mit Projekt `eigenhand-test`, Wegwerf-Secrets, Test-Mailpit (nur im Test, nie in Produktion):
- alle Dienste healthy, Migration, `/healthz`, API über Gateway, Header (CSP, HSTS), `/metrics` und `/readyz` extern 404;
- HTTPS mit Caddy-interner CA auf `localhost`, E2E `phase1-flow` und `worksheet-flow` (Chromium und WebKit/iPad) grün über `tests/e2e/playwright.stack.config.ts`;
- Sandbox: kein Internet, kein Mailpit, kein API-Zugriff, aber postgres und s3 (zuvor minio);
- Rate-Limit-Schlüssel: Standalone-Modus ignoriert gefälschte `X-Forwarded-For`-Header, Traefik-Modus (2 Hops) trennt Clients nach dem ersten Eintrag;
- Backup im Container, Restore-Test inkl. Schlüsselbund und Stichprobe, Remote-Upload mit Shredding, Monitor;
- Images aus einer lokalen Registry (`pull_policy: always`).

**Teststand RustFS (2026-11-29, ADR-0023, Image 1.0.7):** Projekt `eigenhand-rustfs-test` mit Wegwerf-Secrets: alle Dienste healthy, `s3-init` Exit 0, Sandbox erreicht `s3` und über das Alias `minio`, E2E `phase1-flow` und `worksheet-flow` (Chromium und WebKit/iPad) grün, Backup mit 30 Objekten, `restore:test` und `monitor` grün. Die Umstiegsanleitung ist an einem Projekt mit altem Stand (MinIO, 31 Objekte) durchgespielt, einschließlich Rückweg (siehe Abschnitt „Umstieg“). Ungetestet bleiben die Web-Konsole hinter SSH-Tunnel und Dokploy selbst.

**Ungetestet:** echtes Let's Encrypt (ACME), Dokploy (nur Compose-Kompatibilität: keine Host-Ports, `.env` neben der Compose-Datei), echter SMTP-Server mit TLS/Login, `images.yml` auf GitHub, Remote-Retention mit alten Backups, externer S3 (nur Konfiguration geprüft).

## Risiken
- **RustFS ist jung** (1.0 seit 2026-09). Image per Digest festgenagelt; Updates (Dependabot-PR) erst nach `restore:test` und einem Lauf der Export-Flows übernehmen. Die Daten liegen im RustFS-eigenen Format im Volume `s3data`: Das Backup (`objects.tar`) bleibt die verlässliche Kopie, nicht das Volume. Der Speicher ist nie veröffentlicht.
- **RAM:** Bauen braucht ≥ 4 GB; sonst GHCR-Images nutzen.
- **Verlust von `DATA_MASTER_KEY` oder `BACKUP_PASSPHRASE`** ist nicht behebbar.
