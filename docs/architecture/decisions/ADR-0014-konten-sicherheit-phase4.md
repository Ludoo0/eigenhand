# ADR-0014 – Konten und Sicherheit (Phase 4)

> **Status:** Vorgeschlagen (vom Hypervisor während der Abwesenheit des Inhabers getroffen, Freigabe ausstehend), **teilweise ersetzt durch [ADR-0016](ADR-0016-admin-bereich-geschlossene-registrierung.md)** (Rechtstexte bestätigt jede Person selbst, `OPEN_SIGNUP` standardmäßig `false`) · **Datum:** 2026-11-27

## Kontext
Phase 4 öffnet die App für mehrere Personen im engeren Kreis (ADR-0009). Nötig sind Passkeys, Einladungen, Rollen, frische Authentifizierung, Rate Limits und Löschung. Der Betrieb ist nur lokal per Docker, mit einer einzelnen API-Instanz.

## Entscheidung
- **Passkeys** über das Paket `@better-auth/passkey` 1.7.28. `rpID` und `rpName` kommen aus `PASSKEY_RP_ID` und `PASSKEY_RP_NAME`. Der Magic Link bleibt als Fallback und zur Wiederherstellung.
- **Frische Authentifizierung:** Sie ergibt sich aus dem Zeitpunkt, zu dem die Session erstellt wurde (≤ 10 min). Jeder Login per Passkey oder Magic Link erneuert sie. Ein eigenes Reauth-Token gibt es nicht. Betroffen sind die Endpunkte in `REAUTH_REQUIRED_ENDPOINTS`, Fehlercode `auth.reauth_required`.
- **Einladungen:**
  - Das Token liegt nur als SHA-256 vor und gilt 7 Tage.
  - Ein Konto hat höchstens 4 Mitglieder.
  - Konto-Einladungen schicken die Instanz-Admins (`ADMIN_EMAILS`), mit `account_id = null`.
  - Mit `OPEN_SIGNUP=false` lässt sich ohne Einladung kein Konto anlegen.
- **Session-Cookie:** `__Host-`-gehärtet bei HTTPS (`SECURE_COOKIES`). Nach 30 Tagen Inaktivität oder 90 Tagen absoluter Laufzeit läuft die Session ab, beides prüft der Server. Wird ein Konto deaktiviert oder gelöscht, enden seine Sessions sofort.
- **Rechtstexte:** Nutzungsbedingungen und Datenschutzinfo bestätigt der Owner für das ganze Konto. Mitglieder sehen bis dahin `consent.required`. Die Einwilligung zur Speicherung der Handschrift gilt pro Profil.
- **Rate Limits:**
  - Sie liegen im Speicher der einen API-Instanz, ein Neustart setzt sie zurück.
  - Für die Auth-Routen nutzt die App den Mechanismus von better-auth, für die übrigen Routen eine eigene Middleware.
  - Die Client-IP kommt hinter Caddy aus `X-Forwarded-For` (`TRUST_PROXY`).
- **Mandantentrennung** weiter über `inAccount()`. Der Konto-Purge löscht MinIO-Objekte per Präfix und DB-Zeilen per CASCADE.
- **Header:** Hono `secure-headers` mit CSP `WEB_CSP` (`apps/api/src/security.ts`), zusätzlich Caddy. HSTS lokal nur mit kurzem `max-age`, weil HSTS auf `localhost` für alle Ports gilt.

## Folgen
- + Wenige Bausteine, kein externer Dienst, passt zum Betrieb durch eine Person.
- + Phishing-resistente Anmeldung auf dem iPad über Face ID oder Touch ID.
- − Rate Limits gehen bei einem Neustart verloren und funktionieren nur mit einer einzelnen Instanz. Bei mehreren Instanzen müssen sie nach Postgres.
- − Ungetestet: Passkey auf dem echten iPad (nur mit dem virtuellen Authenticator in Chromium) und das `__Host-`-Cookie im echten HTTPS-Betrieb.
- − Noch offen:
  - die Löschung per Mail-Link zurücknehmen,
  - inaktive Konten nach 12 Monaten löschen,
  - Crypto-Shredding (REQ-ACC-063).
