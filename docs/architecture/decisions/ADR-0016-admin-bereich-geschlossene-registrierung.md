# ADR-0016 – Admin-Bereich, geschlossene Registrierung, Anmelde-Codes

> **Status:** Beschlossen (Entscheidungen des Inhabers vom 2026-11-27) · **Datum:** 2026-11-27 · **Ersetzt teilweise:** [ADR-0014](ADR-0014-konten-sicherheit-phase4.md) (Rechtstexte, Dev-Standard der Registrierung) · **Teilweise ersetzt durch:** [ADR-0024](ADR-0024-einladung-ohne-anmeldung.md) (Annahme einer Einladung per Formular mit Passkey) · **Teilweise ersetzt durch:** [ADR-0021](ADR-0021-code-login-passkey-wiederherstellung.md) (Umsetzung der nicht frischen Code-Session: Passkey anlegen ist erlaubt)

## Kontext
Die App ist für den engen Kreis gedacht (ADR-0009). Nach dem iPad-Test von Phase 4 wollte der Inhaber Folgendes:
- keine offene Registrierung, Konten nur über Einladungslinks, die ein Admin in der Oberfläche erzeugt,
- einen eigenen Admin-Bereich, in dem sich alle Konten und Nutzer verwalten lassen,
- dass jede Person die Rechtstexte selbst bestätigt.

## Entscheidung
- **Geschlossene Registrierung:**
  - `OPEN_SIGNUP` steht standardmäßig auf `false`, auch im Dev-Betrieb.
  - Admins aus `ADMIN_EMAILS` dürfen sich immer anmelden und legen beim ersten Login ihr Konto an.
  - Ein Magic Link geht nur an bestehende, eingeladene oder Admin-Adressen. Die Antwort ist immer neutral, um Enumeration zu verhindern. Gesperrte Personen bekommen keinen Link.
- **Einladungslinks:**
  - Einmal-Token mit 256 Bit, gespeichert nur als SHA-256, 7 Tage gültig.
  - Optional an eine E-Mail gebunden. Ohne E-Mail bindet sich der Link an die erste Person.
  - Pro Link wählt der Admin das Ziel: neues eigenes Konto oder Mitglied in einem bestehenden Konto (höchstens 4 Mitglieder). Auch Owner können für ihr Konto einen Link erzeugen.
  - Die Annahme ist idempotent, ein Auto-Join beim ersten Login zählt als Annahme.
- **Admin-Bereich `/admin`:**
  - Der Server prüft jede Anfrage mit `requireAdmin`. Admin ist, wer in `ADMIN_EMAILS` steht, ein Flag in der DB gibt es nicht.
  - Konten und Nutzer lassen sich auflisten, sperren und entsperren. Abmelden lässt sich erzwingen, optional mit Zurücksetzen der Passkeys.
  - Konten lassen sich mit Karenzzeit löschen, Einladungen verwalten.
  - Ein Admin kann diese Aktionen nicht auf sich selbst anwenden.
  - Alles wird im Audit-Log festgehalten. Destruktive Aktionen verlangen eine frische Authentifizierung.
- **Einmal-Code zum Anmelden** (zum Beispiel bei verlorenem Gerät):
  - 8 Zeichen, 15 Minuten gültig, nur einmal einlösbar.
  - Gespeichert nur als HMAC-SHA256, das Einlösen ist rate-limitiert. Ein neuer Code macht den alten ungültig.
  - Die daraus entstehende Session ist **nicht frisch**. Datenexport oder Löschung brauchen danach eine eigene Anmeldung per Passkey oder Magic Link. (Seit [ADR-0021](ADR-0021-code-login-passkey-wiederherstellung.md): einen neuen Passkey anlegen geht in den ersten 10 Minuten trotzdem.)
- **Rechtstexte** (Nutzungsbedingungen und Datenschutzinfo) bestätigt **jede Person selbst**. Einwilligungen pro Profil (Speicherung der Handschrift, Forschung) und ihr Widerruf bleiben beim Owner, weil sie Kontodaten betreffen (REQ-ACC-002/003).
- Migration `0003_admin_area` (additiv): `user.disabled_at`, `invitations.email_locked` und `created_at`, Tabelle `login_codes`.

## Folgen
- + Niemand kann sich ohne Einladung ein Konto anlegen, der Admin hat einen Überblick über alle Konten und Nutzer.
- + Ein Gerät lässt sich wiederherstellen, ohne Mailpit oder SMTP zu brauchen.
- − Wer einen Link ohne E-Mail weitergibt, gibt das Konto weiter. Die Oberfläche empfiehlt deshalb einen gebundenen Link.
- − Session-Zeitstempel nach einem Code-Login sind um etwa 11 Minuten zurückdatiert, so wird „nicht frisch“ umgesetzt. In der Geräteliste ist das sichtbar.
- − Ungetestet: echter Passkey auf dem iPad, `e2e:ratelimit` nach dem Umbau, echter SMTP-Versand.
- Verworfen: ein Admin-Flag in der DB (`ADMIN_EMAILS` reicht) und offene Registrierung mit nachträglicher Freigabe (zu viel Angriffsfläche).
