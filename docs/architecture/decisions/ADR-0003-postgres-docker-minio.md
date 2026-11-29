# ADR-0003 – Postgres, Docker Compose, MinIO

> **Status:** Beschlossen · **Datum:** 2026-11-26 · **Teilweise ersetzt durch:** [ADR-0023](ADR-0023-rustfs-statt-minio.md) (RustFS statt MinIO)

## Kontext
Die App ist eine Multi-User-Web-App mit sensiblen Daten (Handschrift, ggf. von Kindern). Sie soll self-hosted in der EU laufen und mit wenig Betriebsaufwand auskommen.

## Entscheidung
- **PostgreSQL 17** als einzige Datenbank. Striche und Glyphen liegen als JSONB, Jobs über **pg-boss** (kein Redis).
- **Drizzle ORM** mit Migrationen im Repo.
- **MinIO** (S3-kompatibel) für PDFs, Bilder und Exporte, angesprochen über den eingebauten `Bun.s3`-Client.
- **Docker Compose** auf einem EU-VPS (z. B. Hetzner): `caddy`, `web` (statisch), `api`, `worker`, `postgres`, `minio`.
- Backups: täglicher `pg_dump` und MinIO-Mirror, verschlüsselt (restic) an einen zweiten EU-Standort.

## Folgen
- + Wenige bewegliche Teile, ein Server reicht lange.
- + Später leicht auf Managed Postgres oder S3 umziehbar.
- − Hochverfügbarkeit ist nicht Teil von Phase 1–4, ein Single-Node-Ausfall ist akzeptiert ([Spec 10](../../specs/10-nichtfunktional.md)).
