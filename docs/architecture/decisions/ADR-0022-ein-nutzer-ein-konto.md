# ADR-0022 – Ein Nutzer, ein Konto (keine Mitglieder, keine Rollen)

> **Status:** Beschlossen (Entscheidung des Inhabers vom 2026-11-29) · **Datum:** 2026-11-29 · **Ersetzt teilweise:** [ADR-0014](ADR-0014-konten-sicherheit-phase4.md) (Rollen owner/member, Mitglieder-Einladungen), [ADR-0016](ADR-0016-admin-bereich-geschlossene-registrierung.md) (Admin-Tab „Konten“, Mitglieds-Einladungen durch den Admin) · **Verwandt:** [09 Konten & Datenschutz](../../specs/09-konten-und-datenschutz.md), [ADR-0017](ADR-0017-crypto-shredding-aufbewahrung.md)

## Kontext
- Heute ist ein Konto (`accounts`, „Mandant“) ein Container, in dem mehrere Nutzer als `owner` oder `member` stecken (`account_members`). Dazu kommen Mitglieder-Einladungen, Owner-Prüfungen, Rollen im Vertrag, ein Admin-Tab „Konten“ neben „Nutzer“ und Sonderfälle bei Inaktivität, Datenexport und Löschung.
- Der Inhaber will das nicht: **Jeder Nutzer ist für sich.** Familienmitglieder bekommen je einen eigenen Zugang per Admin-Einladung.
- Das Konto ist aber technisch tief verankert (rund 900 Stellen `accountId`): Datenschlüssel pro Konto und AAD `dek:<accountId>` (ADR-0017), MinIO-Pfade `…/<accountId>/…`, Kontingente, Crypto-Shredding, Schlüsselbund im Backup.
- Echte Daten: ein Nutzer mit einem eigenen Konto ohne Mitglieder. Das zweite Konto mit Mitglied stammt aus Tests.

## Entscheidung
**Weg 1: Das Konto bleibt intern als Datencontainer des Nutzers, 1:1, und verschwindet aus Bedienung und Vertrag.**

- **Datenmodell:**
  - `accounts` und `account_members` bleiben. Jeder Nutzer hat genau ein Konto und ist darin `owner` (Unique-Index auf `account_members.user_id`, Migration `0008`).
  - `account_members.role` bleibt als Spalte, ist immer `owner` und wird nicht mehr ausgewertet.
  - Mitglieds-Einladungen (`invitations.kind = 'member'`) werden gelöscht, neue gibt es nicht mehr.
  - Verschlüsselung, Speicherpfade, Shredding und Backup bleiben unverändert. Es wird nichts neu verschlüsselt.
- **Entfällt:**
  - Rollen (`Role`, `requireOwner`, AuthLevel `owner`), Mitglieder-Endpunkte (`/account/members…`) und Owner-Einladungen (`/account/invitations…`)
  - `MembersCard`, Mitglieder-Hinweise, der Mitglieder-Zweig beim Annehmen einer Einladung
  - „Mitglied entfernen“ bei Inaktivität und Löschung, Mitglieder im Datenexport, Kontingent `members`
  - der Admin-Tab „Konten“ und die Endpunkte `/admin/accounts…`
- **Bleibt:**
  - **Admin-Einladungen** für neue Nutzer. Die Registrierung bleibt geschlossen (ADR-0009, ADR-0016).
  - Der Admin-Tab „Nutzer“ übernimmt alles aus „Konten“: sperren/entsperren, Abmelden erzwingen, Einmal-Code und Löschen mit Karenzzeit, jetzt pro Nutzer (`/admin/users/:id/…`).
  - Datenexport, Löschung und Einwilligungen macht jede Person für sich.
- **Sprache in der UI:** „Konto“ heißt ab jetzt nur noch der eigene Zugang („Konto löschen“). Es gibt keinen Kontonamen mehr in der Bedienung. Die Löschung bestätigt man mit der eigenen E-Mail-Adresse.

### Mittelfristiges Ziel: Konten ganz entfernen
Weg 1 ist ein Zwischenschritt. **Mittelfristig soll `accounts` komplett wegfallen und alles direkt am Nutzer (`user_id`) hängen.**
- Dazu gehören: alle Tabellen auf `user_id` umstellen, `account_members` streichen, Datenschlüssel pro Nutzer (`user_keys`, AAD `dek:<userId>`) mit Umschlüsselung aller Chiffrate, MinIO-Objekte umbenennen, Backup-Format und Restore-Test anpassen, `shredded_accounts` → pro Nutzer.
- Das braucht einen eigenen ADR und eine eigene Phase mit Backup, Probelauf gegen eine Kopie der Produktions-DB und Restore-Test.
- Bis dahin gilt: Neuer Code soll das Konto nur noch als internes Detail behandeln (`ctx.accountId` aus der Session ableiten, nie von außen annehmen) und keine neuen kontobezogenen Begriffe in Vertrag oder UI einführen. Vorgemerkt in [Roadmap](../../specs/11-roadmap.md) und STATUS.

## Folgen
- + Einfachere Bedienung und weniger Sonderfälle (Rollen, Mitglieder, volle Konten, Inhaberwechsel).
- + Kein Risiko für verschlüsselte Bestandsdaten, weil Schlüssel und Pfade unverändert bleiben.
- − Eine Familie kann keine Profile mehr gemeinsam pflegen. Jede Person sieht nur ihre eigenen Profile und Dokumente.
- − Das Schema enthält vorerst eine Ebene (`accounts`), die fachlich keinen Sinn mehr hat. Wird mit dem mittelfristigen Ziel aufgelöst.
- REQ-ACC-003, REQ-ACC-004 und REQ-ACC-005 werden gestrichen, REQ-ACC-001/002/007/013/040/041 angepasst (Spec 09).
