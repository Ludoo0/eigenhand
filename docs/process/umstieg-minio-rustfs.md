# Umstieg MinIO → RustFS (ADR-0023)

> **Stand:** 2026-11-29 · Nur für Instanzen, die vor Version 0.2.0 mit MinIO liefen. Neue Instanzen brauchen das nicht. Allgemeine Anleitung (Englisch): [deploy.md](deploy.md).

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

1. **Backup und Test auf dem alten Stand.** `dc run --rm backup backup`, danach `dc run --rm backup restore:test latest`. Erwartet „RESTORE TEST PASSED“. Die Zeile „… N objects“ des Backups notieren (= Soll-Objektzahl). Das Backup-Verzeichnis (Volume `backups`) bleibt bis zum Schluss liegen.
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
   - `dc run --rm backup backup` und `dc run --rm backup restore:test latest`: „RESTORE TEST PASSED“, Objektzahl gleich der Soll-Zahl. Das neue Backup enthält `objects.tar.enc` (alte Backups mit `minio.tar.enc` bleiben wiederherstellbar, die neuen liest allerdings nur der neue Backup-Container).
8. **Rückweg** (bei Problemen bis einschließlich Schritt 7, Daten im alten Volume sind unverändert): Wartung wie in Schritt 2 (`dc stop gateway api worker worksheet-worker backup`, `dc rm -sf s3 s3-init`), in Dokploy `COMPOSE_PROFILES=minio` und den **alten** Commit/Tag wählen (bei GHCR: `EIGENHAND_IMAGE_TAG` auf den alten Tag), „Deploy“. Der alte Stand liest das Volume `<projekt>_miniodata` wie zuvor. Das Zurückschalten ist erprobt. Was seit Schritt 7 neu geschrieben wurde (Objekte), fehlt im alten Speicher (bei Bedarf `s3-copy` in Gegenrichtung nach demselben Muster). Das neue Volume `<projekt>_s3data` bleibt zum Auswerten liegen.
9. **Aufräumen, erst nach Bestätigung** (z. B. nach 14 Tagen Betrieb und einem erfolgreichen Restore-Test auf dem neuen Stand): `docker volume rm <projekt>_miniodata`. Das entscheidest du, nicht wir. Danach entfällt auch der Rückweg.

Umgebung nach der Migration: `COMPOSE_PROFILES=s3`, `S3_ENDPOINT` leer lassen oder `http://s3:9000` (ein bestehendes `http://minio:9000` funktioniert über das Netzwerk-Alias weiter). Sonst ändert sich nichts.

