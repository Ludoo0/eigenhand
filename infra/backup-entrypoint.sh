#!/bin/sh
# Einstieg des Backup-Containers. Aufruf: docker compose run --rm backup <befehl> [argumente]
#   daemon (Standard)  täglicher Zeitplan (BACKUP_TIME)
#   backup             sofort ein Backup
#   restore <ordner|latest> --db <neue-db> [--bucket <name>]
#   restore:test [ordner|latest]
#   monitor            Gesundheitsprüfung (API, Backup-Alter)
#   s3-init            Bucket über die S3-API anlegen (Dienst s3-init, ADR-0023)
#   s3-copy            Objekte zwischen zwei Buckets kopieren (Umstieg MinIO -> RustFS, docs/process/umstieg-minio-rustfs.md)
#   shell              Shell im Container
set -e
mkdir -p "${TMPDIR:-/tmp}"
cmd="${1:-daemon}"
[ $# -gt 0 ] && shift
case "$cmd" in
  daemon) exec bun /app/scripts/daemon.ts ;;
  backup) exec bun /app/scripts/backup.ts "$@" ;;
  restore) exec bun /app/scripts/restore.ts "$@" ;;
  restore:test) exec bun /app/scripts/restore.ts --test "$@" ;;
  monitor) exec bun /app/scripts/monitor.ts "$@" ;;
  s3-init) exec bun /app/scripts/s3-init.ts "$@" ;;
  s3-copy) exec bun /app/scripts/s3-copy.ts "$@" ;;
  shell) exec sh "$@" ;;
  *) echo "unknown command: $cmd (daemon|backup|restore|restore:test|monitor|s3-init|s3-copy|shell)" >&2; exit 2 ;;
esac
