# ADR-0020 – Produktionsbetrieb per Docker Compose und Dokploy

> **Status:** Beschlossen (Entscheidungen des Inhabers vom 2026-11-28) · **Datum:** 2026-11-28 · **Ersetzt teilweise:** [ADR-0015](ADR-0015-lokaler-betrieb-backup-monitoring.md) (nur die Festlegung „nur lokal, kein Server“; Backup-Format, Restore-Test und Monitoring gelten weiter) · **Verwandt:** [ADR-0017](ADR-0017-crypto-shredding-aufbewahrung.md), [ADR-0018](ADR-0018-arbeitsblatt-pipeline.md), [Deploy-Anleitung](../../process/deploy.md)

## Kontext
Bisher lief Eigenhand nur lokal (ADR-0015). Der Inhaber will die App auf einem Server betreiben, wahlweise per `docker compose` oder über Dokploy. Dokploy nutzt Traefik für Domains und TLS und legt die Variablen aus dem UI als `.env` neben die Compose-Datei.

Für einen Server fehlten bisher:
- echtes SMTP
- Let's-Encrypt-HTTPS
- ein Backup ohne Host-Werkzeuge
- eine Prüfung gegen Dev-Werte in Produktion
- eine fälschungssichere Client-IP hinter mehreren Proxys

## Entscheidung
- **Compose-Dateien im Repo-Root:**
  - `docker-compose.prod.yml` ist die Basis und direkt in Dokploy nutzbar: ohne Host-Ports, im Traefik-Modus.
  - `docker-compose.standalone.yml` ist der Override für einen eigenen Server: Ports 80/443, Caddy holt Zertifikate per ACME.
  - `docker-compose.external-s3.yml` ersetzt MinIO durch einen externen S3-Dienst.
- **Gateway:** Caddy mit eingebackener Config (`infra/Caddyfile.prod`) setzt Security-Header und routet `/api`. `/metrics` und `/readyz` liefern nach außen 404.
  - Unter Dokploy terminiert Traefik TLS. Caddy vertraut dann privaten Netzen, die API nutzt `TRUST_PROXY_HOPS=2`.
  - Standalone ist Caddy die Kante: Hops 1, keine vertrauenswürdigen Proxys.
  - In beiden Fällen nimmt die API den Eintrag von rechts aus `X-Forwarded-For`, ein vom Client mitgeschickter Wert wird ignoriert.
- **Speicher:** MinIO wird mitgeliefert (Profil `minio`), ein externer S3-Dienst ist optional. Mit externem S3 verliert der Sandbox-Worker die Netz-Isolation. Der Betreiber muss das bewusst entscheiden, der Selbsttest wird dafür ausdrücklich abgeschaltet.
- **Images:** Jeder App-Dienst hat `build:` und `image:` mit `pull_policy` aus `EIGENHAND_PULL_POLICY`.
  - `build`: Das Image wird auf dem Server aus dem Repo gebaut.
  - `always`: Das Image kommt fertig aus GHCR (`.github/workflows/images.yml`, nach grüner CI, Tags `latest`/`sha-…`/Version).
- **Migrationen:** Ein One-Shot-Dienst `migrate` (`bun apps/api/scripts/migrate.ts`, drizzle-orm-Migrator) läuft vor API und Workern.
- **Start-Prüfung:** Bei `NODE_ENV=production` starten API und Worker nicht, wenn eines davon zutrifft:
  - Dev-Secrets oder ein fehlender oder ungültiger `DATA_MASTER_KEY`
  - Origins ohne https oder eine `PASSKEY_RP_ID`, die nicht passt
  - `OPEN_SIGNUP`, abgeschaltete Rate Limits oder `SMTP_IGNORE_TLS`
- **Mail:** SMTP mit Login, STARTTLS oder implizitem TLS. `SMTP_REQUIRE_TLS=true` wird in Produktion empfohlen.
- **Sandbox (REQ-NFR-022):** Der `worksheet-worker` hängt nur am internen Netz `sandbox` und bekommt nie eine Domain. Er verweigert den Start, wenn er nach außen kommt (`SANDBOX_REQUIRE_ISOLATION`).
  - **Dokploy „Isolated Deployments“ bleibt aus**: Die Option hängt ein nicht-internes Netz an jeden Dienst und höbe damit die Isolation auf.
- **Backups:** Ein eigener Container (`postgres:17` plus Bun) sichert täglich im Direktmodus.
  - Gesichert werden der Dump, die Objekte und der getrennte Schlüsselbund nach ADR-0017. Die Daten liegen im Volume `backups`.
  - Optional lädt er die verschlüsselte Kopie auf ein S3-Ziel hoch.
  - Das Shredding gelöschter Konten gilt auch für die Remote-`keys.json.enc`.
  - Restore, Restore-Test und Monitor laufen per `docker compose run --rm backup …`.
  - Die Dokploy-eigenen Backups werden nicht genutzt, weil sie Schlüsseltrennung und Shredding nicht kennen.
- **Lokale Entwicklung** bleibt unverändert (`infra/docker-compose.yml`, Projekt `gng`).

## Folgen
- + Eine Compose-Basis für beide Wege, und Fehlkonfigurationen fallen beim Start auf statt im Betrieb.
- + Backups funktionieren auf dem Server ohne Host-Werkzeuge, und das Shredding erfasst auch die Remote-Kopie.
- − Das MinIO-Image `bitnamilegacy/minio` ist eingefroren und bekommt keine Sicherheitsupdates. Mittelfristig steht ein Wechsel an.
- − Bauen auf dem Server braucht mindestens 4 GB RAM. Sonst die GHCR-Images nutzen.
- − Ungetestet: Dokploy selbst, ACME, echter SMTP, externer S3 und der GHCR-Workflow auf GitHub. Lokal getestet ist der komplette Stack mit E2E, Sandbox-Prüfung, Backup und Restore-Test.
