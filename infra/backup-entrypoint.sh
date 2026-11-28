#!/bin/sh
# Einstieg des Backup-Containers. Aufruf: docker compose run --rm backup <befehl> [argumente]
#   daemon (Standard)  täglicher Zeitplan (BACKUP_TIME)
#   backup             sofort ein Backup
#   restore <ordner|latest> --db <neue-db> [--bucket <name>]
#   restore:test [ordner|latest]
#   monitor            Gesundheitsprüfung (API, Backup-Alter)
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
  shell) exec sh "$@" ;;
  *) echo "unbekannter Befehl: $cmd (daemon|backup|restore|restore:test|monitor|shell)" >&2; exit 2 ;;
esac
