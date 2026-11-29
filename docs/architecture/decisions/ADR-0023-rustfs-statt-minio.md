# ADR-0023 – RustFS statt MinIO als Objektspeicher

> **Status:** Beschlossen (Entscheidung des Inhabers vom 2026-11-29), umgesetzt 2026-11-29 (lokal; Produktionsmigration durch den Inhaber steht aus) · **Datum:** 2026-11-29 · **Ersetzt teilweise:** [ADR-0003](ADR-0003-postgres-docker-minio.md) (nur „MinIO“; Postgres, Docker Compose und `Bun.s3` gelten weiter) · **Verwandt:** [ADR-0015](ADR-0015-lokaler-betrieb-backup-monitoring.md), [ADR-0017](ADR-0017-crypto-shredding-aufbewahrung.md), [ADR-0018](ADR-0018-arbeitsblatt-pipeline.md), [ADR-0020](ADR-0020-produktion-docker-dokploy.md)

## Kontext
- Wir nutzen `bitnamilegacy/minio` (MinIO 2025-05-24), ein eingefrorenes Abbild ohne Sicherheitsupdates. Die offiziellen MinIO-Images sind nicht mehr abrufbar, das Open-Source-Repo ist archiviert [T] ([Bitdoze](https://www.bitdoze.com/rustfs-self-host/)).
- Dieses Abbild liefert keine Web-Konsole: Port 9001 antwortet nicht, im Log steht nur die API-Adresse [V] (lokal geprüft am 2026-11-29). Der Inhaber möchte den Speicher im Browser ansehen können.
- RustFS ist ein S3-kompatibler Objektspeicher in Rust, Apache-2.0. Version 1.0 ist seit September 2026 GA, aktuell stabil 1.0.4. Die S3-API gilt als produktionsreif, nur „S3 Tables“ ist Preview [T] ([Linuxiac](https://linuxiac.com/rustfs-1-0-s3-compatible-object-storage-reaches-ga/), [DEV](https://dev.to/ethan-carter/rustfs-10-is-ga-after-25-years-whats-actually-production-ready-and-what-isnt-15go), [Docker Hub](https://hub.docker.com/r/rustfs/rustfs)). Image `rustfs/rustfs`, API auf 9000, Web-Konsole auf 9001 [T].
- Die Produktion (Dokploy) läuft mit dem mitgelieferten MinIO (`COMPOSE_PROFILES=minio`). Die Objekte dort müssen umziehen.

## Entscheidung
- **RustFS ersetzt MinIO** in allen Compose-Dateien (dev, prod, standalone). Das Image wird auf eine stabile Version per Digest festgenagelt. Die Konsole ist nur an `127.0.0.1` gebunden (dev) bzw. nicht öffentlich erreichbar (prod).
- **App-Code bleibt S3-generisch** (`Bun.S3Client`). Es kommen keine RustFS-spezifischen Aufrufe hinzu. Externer S3 (`docker-compose.external-s3.yml`) bleibt möglich.
- **Kein `mc` mehr:**
  - Den Bucket legt ein kleines Bun-Skript über die S3-API an.
  - Backup und Restore laufen nur noch im Direktmodus (`infra/scripts/s3.ts`).
  - Das E2E-Setup legt seinen Bucket ebenfalls über die S3-API an.
- **Migration der Produktion:**
  - Backup im Direktmodus.
  - Umstellung auf RustFS.
  - Nur die Objekte zurückspielen, dann `restore:test`.
  - Schritt für Schritt in `docs/process/deploy.md`, ausgeführt vom Inhaber.
  - Das alte MinIO-Volume bleibt bis zur Bestätigung erhalten.
- Lokal gibt es keine Migration (nur Entwicklungsdaten). Volumes werden neu angelegt.

## Folgen
- + Ein gepflegter Objektspeicher mit Sicherheitsupdates statt eines eingefrorenen Abbilds.
- + Web-Konsole zum Ansehen und Aufräumen der Buckets. Inhalte bleiben unlesbar, weil die App vor dem Upload verschlüsselt (ADR-0017).
- + Weniger Abhängigkeiten (`mc` fällt weg).
- − RustFS ist jung. Kompatibilität mit `Bun.S3Client` (path-style, Multipart, Listen, Löschen), Healthcheck-Pfad und Verhalten bei Neustart sind ungetestet [U] und werden vor dem Umstieg geprüft.
- − Einmalige Datenmigration in der Produktion mit kurzer Wartungszeit.
- Umsetzung: Platform-Lead. Tests: Dev-Stack, E2E, Backup mit Restore-Test, kompletter Produktions-Stack als Testprojekt (wie bei ADR-0020).

## Umsetzung (2026-11-29)
- Image `rustfs/rustfs:1.0.7` per Digest [V]. Env `RUSTFS_ACCESS_KEY`/`RUSTFS_SECRET_KEY`, Daten `/data` (Nutzer 10001), Healthcheck `/health/ready`, Konsole auf 9001 unter `/rustfs/console/` [V].
- Dienst `s3` (Profile `s3` und Alias `minio`, Netzwerk-Alias `minio`), Init `s3-init` per Bun-Skript über die S3-API, Kopie alt → neu mit `infra/scripts/s3-copy.ts` (idempotent, vergleicht Anzahl und Bytes, keine Inhalts-Hashes).
- Backups heißen jetzt `objects.tar`, alte `minio.tar` bleiben wiederherstellbar [V]. Ein alter Backup-Container (Rollback) kann `objects.tar` nicht lesen.
- Getestet [V]: lokale Generalprobe mit Dev-Daten (23/23 Objekte, `restore:test` neu und alt bestanden), `check` 1229 grün, E2E 70 grün, Produktions-Stack lokal, Probe der Produktionsmigration inkl. Rückweg. Ungetestet [U]: Dokploy selbst, Konsole per SSH-Tunnel.
