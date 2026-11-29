# ADR-0021 – Einmal-Code-Login darf einen Passkey anlegen

> **Status:** Beschlossen (Entscheidung des Inhabers vom 2026-11-29) · **Datum:** 2026-11-29 · **Ersetzt teilweise:** [ADR-0016](ADR-0016-admin-bereich-geschlossene-registrierung.md) (nur die Umsetzung „Session des Einmal-Codes ist nicht frisch“; der Grundsatz gilt weiter) · **Verwandt:** [09 Konten & Datenschutz](../../specs/09-konten-und-datenschutz.md) REQ-ACC-007/013

## Kontext
- ADR-0016 führt den Einmal-Code ein, gedacht für ein verlorenes Gerät. Die daraus entstehende Session soll nicht frisch sein.
- Umgesetzt war das so: `session.createdAt` wird hinter das 10-Minuten-Fenster zurückdatiert. Damit galt die Session auch für better-auth als nicht frisch.
- better-auth verlangt aber fürs **Registrieren eines Passkeys** eine frische Session (`freshSessionMiddleware` an `/passkey/generate-register-options` und `/passkey/verify-registration`, `@better-auth/passkey` 1.7.28) [V].
- Folge: Nach dem Code-Login kam beim Hinzufügen eines Passkeys „Session is not fresh“. Wer sein Gerät verloren hat, konnte sich also keinen neuen Zugang anlegen. Auf dem iPad gibt es lokal keinen Magic Link als Ausweg (Mailpit nur auf 127.0.0.1).

## Entscheidung
- Code-Sessions tragen eine neue Spalte `session.via_login_code` (boolean, Standard `false`, Migration `0007`, additiv). `createdAt` wird nicht mehr zurückdatiert.
- **better-auth** sieht dadurch eine normale, 10 Minuten frische Session. In diesem Fenster lässt sich ein Passkey registrieren.
- **Für die App ist die Session nie frisch:** `freshUntil()` liefert bei `viaLoginCode` immer `null`. Löschung, Datenexport, Mitgliederverwaltung, Einwilligungs-Widerruf und Admin-Aktionen verlangen weiter eine eigene Anmeldung per Passkey oder Magic Link (`auth.reauth_required`).
- Der einzige weitere better-auth-Endpunkt mit Frische-Pflicht, der etwas verändert (`/unlink-account`), wird für Code-Sessions per Plugin-Hook mit 403 `SESSION_NOT_FRESH` gesperrt. `/list-sessions` (nur lesen) bleibt erlaubt.
- Die Web-App zeigt bei `SESSION_NOT_FRESH` im Passkey-Bereich einen deutschen Hinweis statt der englischen Meldung.

## Folgen
- + Wiederherstellung nach Geräteverlust funktioniert: Code einlösen, innerhalb von 10 Minuten Passkey anlegen.
- + Die absolute Session-Laufzeit (90 Tage) rechnet jetzt ab dem echten Anmeldezeitpunkt.
- − Wer einen Code abfängt und einlöst, kann einen eigenen Passkey anlegen und behält damit dauerhaft Zugang. Das ist bei einem Anmelde-Code ohnehin der Fall (die Session läuft bis zu 90 Tage). Gegenmaßnahmen bleiben: Code nur 15 Minuten gültig, einmalig, rate-limitiert, Audit `auth.code_login`, Admin kann Passkeys zurücksetzen und abmelden.
- − Kommt in einem better-auth-Update ein weiterer Endpunkt mit `freshSessionMiddleware` dazu, ist er für Code-Sessions offen, bis er in `BLOCKED_FOR_CODE_SESSIONS` (`apps/api/src/login-code-plugin.ts`) steht. Bei Updates von better-auth prüfen.
- Bestehende alte Code-Sessions (zurückdatiert, `via_login_code = false`) bleiben nicht frisch und laufen normal aus.
