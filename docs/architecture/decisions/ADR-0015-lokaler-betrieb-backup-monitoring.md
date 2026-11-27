# ADR-0015 – Lokaler Betrieb: Backup, Restore-Test, Monitoring

> **Status:** Vorgeschlagen (vom Hypervisor während der Abwesenheit des Inhabers getroffen, Freigabe ausstehend) · **Datum:** 2026-11-27

## Kontext
REQ-RMP-043 verlangt einen produktiven Betrieb mit Backups, einem Restore-Test und Monitoring. Mit dem Inhaber ist vereinbart, dass die App **nur lokal per Docker** läuft, ohne Server. Ein EU-Server entfällt damit.

## Entscheidung
- **Backup:** Bun-Skripte in `infra/scripts/` (`bun run backup`).
  - `pg_dump -Fc` läuft im Postgres-Container.
  - Der MinIO-Bucket wird mit `mc` im Container gespiegelt und als tar abgelegt.
  - Optional verschlüsselt mit AES-256-GCM (Schlüssel per scrypt aus `BACKUP_PASSPHRASE`), dazu ein SHA-256-Manifest.
  - Die Aufbewahrung regelt `BACKUP_RETENTION_DAYS`.
  - Kein restic und kein zweiter Standort. Die Kopie auf ein externes Medium macht der Inhaber von Hand.
- **Restore-Test** (`bun run restore:test`): Stellt in eine Wegwerf-DB und einen Wegwerf-Bucket wieder her, vergleicht Hashes, Zeilen- und Objektzahlen und räumt danach auf. Eine echte Wiederherstellung geht nur in eine **neue** DB, die Quell-DB ist geschützt.
- **Monitoring** (`bun run monitor`):
  - prüft `/healthz`, `/readyz` und `/metrics` (Bearer `METRICS_TOKEN`), die Health der Docker-Container, das Alter des letzten Backups und die PDF-Fallback-Rate,
  - schreibt nach `logs/monitor.log` und endet bei Alarm mit Exit 1,
  - kann regelmäßig über die Windows-Aufgabenplanung laufen (`infra/schedule.ps1`, noch nicht eingerichtet).
- **Images** sind per Digest gepinnt, darunter `bitnamilegacy/minio`. Die App-Container laufen `read_only`, mit `cap_drop: ALL` und `no-new-privileges`.

## Folgen
- + Keine externen Dienste und keine Host-Installation außer Docker und Bun.
- + Der Restore-Test lief tatsächlich (DB `gng_p4`: 36 Tabellen, 457 Zeilen, 14 Objekte, keine Abweichungen).
- − Kein Offsite-Backup, solange der Inhaber nicht von Hand kopiert. Die Passphrase muss der Inhaber selbst verwalten.
- − Alarme gibt es nur als Log und Exit-Code, keine Push-Benachrichtigung. Alarme für 5xx-Rate, Queue-Wartezeit und Zertifikat fehlen noch.
- − Die erste `infra:up` nach dem Pinning erstellt postgres, minio und mailpit neu. Die Daten in den Volumes bleiben erhalten.
