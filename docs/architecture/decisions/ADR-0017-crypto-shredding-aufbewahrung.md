# ADR-0017 – Crypto-Shredding, inaktive Konten und Aufräumen abgelaufener Tokens

> **Status:** Beschlossen (Entscheidungen des Inhabers vom 2026-11-28) · **Datum:** 2026-11-28 · **Verwandt:** [ADR-0014](ADR-0014-konten-sicherheit-phase4.md), [ADR-0015](ADR-0015-lokaler-betrieb-backup-monitoring.md), [Spec 09 §6/§7](../../specs/09-konten-und-datenschutz.md)

## Kontext
Drei Punkte aus Spec 09 waren nach Phase 4 noch offen:
- **REQ-ACC-063 (Crypto-Shredding):** Proben und Glyphen sollen pro Konto verschlüsselt sein, damit nach einer Löschung auch Kopien in Backups unbrauchbar sind.
- **Inaktive Konten (§6):** Erinnerung nach 12 Monaten ohne Login, Löschung nach weiteren 30 Tagen.
- **REQ-ACC-050:** Fristen setzt der tägliche Aufräum-Job durch. Abgelaufene Magic Links, Einmal-Codes, Sessions und Einladungen blieben bisher liegen.

Die Handschrift liegt im Klartext als `strokes` (jsonb) in `sample_cells` und `glyph_variants`, dazu in MinIO-Objekten (`.goodnotes`/PDF-Exporte, Datenexporte nach Art. 20). Backups (ADR-0015) sind `pg_dump` plus MinIO-tar, 30 Tage rollierend, lokal.

Liegt der Datenschlüssel eines Kontos in derselben DB, die gesichert wird, steckt er auch in jedem Backup. Ein gelöschtes Konto wäre dann bis zu 30 Tage über die Backups lesbar. Der Inhaber hat deshalb einen **getrennten Schlüsselbund** gewählt.

## Entscheidung

### 1. Envelope Encryption
- **Master-Key** `DATA_MASTER_KEY` in der `.env`: 32 Byte, base64. Er ist Pflicht für API und Worker, sonst starten sie nicht. Er liegt **nie** in Backups. Der Inhaber bewahrt ihn getrennt auf, ohne ihn sind alle Proben verloren.
- **Datenschlüssel (DEK)** pro Konto: 32 Zufallsbyte, verschlüsselt mit dem Master-Key (AES-256-GCM, AAD = `dek:<accountId>`).
  - Tabelle `account_keys`: `account_id uuid` (PK, FK auf `accounts`, ON DELETE CASCADE), `wrapped_dek bytea`, `kek_id text` (zunächst `"k1"`, für eine spätere Rotation) und `created_at`.
  - Angelegt wird der DEK lazy beim ersten Verschlüsseln.
- **Format jedes Chiffrats:** `0x01` (Version) ‖ IV (12 Byte) ‖ Ciphertext ‖ Tag (16 Byte), AES-256-GCM über `node:crypto`.
  - Die AAD bindet den Ort: `sample_cells:<id>`, `glyph_variants:<id>`, `obj:<storageKey>`. Ein Vertauschen von Chiffraten fällt damit auf.
- **Was verschlüsselt wird:**
  - `sample_cells.strokes` und `glyph_variants.strokes` als `strokes_enc bytea`. Die alte Spalte `strokes` wird nullable und nach der Migration geleert. Lesen geht über `strokes_enc`, ein Fallback auf den Klartext gilt nur für noch nicht migrierte Zeilen.
  - MinIO-Objekte mit Handschrift (Exporte, Datenexporte) werden vor dem Upload mit dem DEK des Kontos verschlüsselt und beim Download entschlüsselt.
  - Metriken, BBoxen und Anker bleiben im Klartext: Sie sind nicht als Schrift reproduzierbar.
- **Bestandsdaten:** Das Skript `bun run crypto:migrate` ist idempotent und läuft batchweise. Es legt die DEKs an, verschlüsselt die Klartextzeilen und die bestehenden Objekte und meldet, wie viel Klartext übrig ist. `/readyz` zeigt die Zahl der Klartextzeilen als Warnung, sie sperrt nicht. Die alte Spalte fällt erst in einer späteren Migration weg, nachdem die Migration auf `gng` geprüft ist.
- **Shredding:** Der Konto-Purge löscht zuerst die Zeile in `account_keys`, trägt `account_id` und `shredded_at` in `shredded_accounts` ein (ohne FK, wird mitgesichert) und löscht danach die Daten wie bisher.

### 2. Schlüsselbund getrennt vom Backup
- `pg_dump` läuft mit `--exclude-table-data=account_keys`. Der Inhalt von `account_keys` geht als eigene Datei `keys.json.enc` ins Backup (mit `BACKUP_PASSPHRASE` verschlüsselt, Hash im Manifest).
- **Bei jedem Backup-Lauf** liest das Skript `shredded_accounts` und entfernt diese Konten aus `keys.json.enc` **aller vorhandenen Backups**. Danach schreibt es die Datei neu und aktualisiert Manifest und Hash.
  - Damit sind die Daten eines gelöschten Kontos spätestens nach dem nächsten Backup auch in alten lokalen Backups nicht mehr lesbar.
  - Kopien von Hand auf externe Medien erfasst das nicht. Das steht in der Doku.
- **Restore und Restore-Test** spielen `keys.json.enc` nach dem `pg_restore` in `account_keys` ein. Der Restore-Test vergleicht zusätzlich die Zahl der Schlüssel und entschlüsselt eine Stichprobe.

### 3. Inaktive Konten (pro Person, Admins ausgenommen)
- Neue Spalten am `user`: `last_active_at` (gesetzt bei jeder neuen Session und höchstens einmal pro Tag bei authentifizierten Anfragen) und `inactivity_notice_at`. Der Backfill nimmt die jüngste Session, sonst `created_at`.
- Der tägliche Job läuft so:
  1. Nach 12 Monaten ohne Aktivität schickt er eine Erinnerungsmail und setzt `inactivity_notice_at`.
  2. Jede neue Aktivität setzt die Erinnerung zurück.
  3. Wer 30 Tage nach der Erinnerung noch inaktiv ist, ist **fällig**:
     - Ist die Person ein Mitglied und gibt es im Konto noch jemanden, der nicht fällig ist, verliert sie die Mitgliedschaft, und ihr Nutzer wird gelöscht.
     - Sind alle Personen eines Kontos fällig, wird das ganze Konto gelöscht, mit Shredding und über den bestehenden Purge. Die Nutzer werden mit gelöscht.
     - Eine fällige Owner-Person bleibt, solange im Konto noch jemand aktiv ist. Das Konto darf nicht ohne Owner sein.
  - Personen aus `ADMIN_EMAILS` sind ausgenommen.
  - Jede Erinnerung und jede Löschung wird ins Audit-Log geschrieben, ohne Inhalte.

### 4. Aufräumen im täglichen Job `cleanup.retention`
- `verification` (Magic Links, Passkey-Challenges) mit `expires_at` < jetzt
- Einmal-Codes, die abgelaufen oder benutzt sind
- Sessions mit `expires_at` < jetzt
- Einladungen, die abgelaufen, angenommen oder widerrufen sind und deren Status älter als 30 Tage ist. So bleiben sie im Admin-Bereich noch kurz sichtbar.
- Der Job gibt die Zahl je Kategorie zurück, sie landet im Log.

## Folgen
- + Gelöschte Konten sind nach dem nächsten Backup-Lauf auch in alten lokalen Backups nicht mehr lesbar.
- + Ein DB-Dump ohne Master-Key enthält keine lesbare Handschrift.
- − Geht der Master-Key verloren, ist alle Handschrift verloren. Der Inhaber muss ihn getrennt sichern, neben der Backup-Passphrase.
- − Etwas Aufwand beim Lesen (Entschlüsseln, DEK-Cache im Prozess). Bei ein paar tausend Zellen ist er vernachlässigbar, gemessen wird er im Bericht.
- − Die alte Klartextspalte bleibt bis zu einer Folgemigration bestehen, ist aber leer.
- − Kopien von Hand auf externe Medien werden vom Shredding nicht erfasst.
