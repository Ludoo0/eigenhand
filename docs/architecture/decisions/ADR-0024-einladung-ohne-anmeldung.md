# ADR-0024 – Einladung annehmen ohne Anmeldung: Formular mit Passkey

> **Status:** Beschlossen (Entscheidung des Inhabers vom 2026-11-29) · **Datum:** 2026-11-29 · **Ersetzt teilweise:** [ADR-0016](ADR-0016-admin-bereich-geschlossene-registrierung.md) (Annahme einer Einladung über den Magic Link) · **Verwandt:** [ADR-0021](ADR-0021-code-login-passkey-wiederherstellung.md), [ADR-0022](ADR-0022-ein-nutzer-ein-konto.md), [09 Konten & Datenschutz](../../specs/09-konten-und-datenschutz.md) REQ-ACC-001/007/030

## Kontext
- Bisher führt ein Einladungslink zur Anmeldung: E-Mail eingeben, Magic Link per Mail, klicken, dann Einwilligungen. Für eine neue Person ist „anmelden“ irreführend, und es sind zwei Mails nötig.
- Beim iPad-Test meldete der Magic Link danach „Der Link ist abgelaufen“. Lokal lag es an `API_ORIGIN` (Cookie auf anderer Domain als die Rückleitung) [V]. In Produktion tritt es laut Inhaber auch auf, Ursache ungeklärt [U].
- better-auth erlaubt das Anlegen eines Passkeys nur mit frischer Session (ADR-0021). Ein „Passkey zuerst“-Modus (`registration.requireSession: false`, `resolveUser`, `afterVerification`) existiert [V], gilt aber global und würde die Frische-Prüfung beim normalen Hinzufügen abschalten.

## Entscheidung
**Der Einladungslink öffnet ein Formular, das den Zugang direkt anlegt. Danach legt man sofort einen Passkey an.** (Weg 1 des Inhabers)

- **Formular `/invitation/<token>`:**
  - E-Mail: bei Einladungen mit Adresse vorgegeben und gesperrt. Bei Links ohne Adresse selbst eingeben **und per Code bestätigen**: „Code senden“ schickt einen 6-stelligen Code an diese Adresse, den man im selben Formular einträgt.
  - Name (optional), Häkchen Nutzungsbedingungen, Datenschutz (aktuelle Versionen, REQ-ACC-030) und „Ich bin mindestens 18 Jahre alt“ (REQ-ACC-001).
  - Knopf „Zugang anlegen“: legt den Zugang an. Danach folgt ein eigener Schritt „Letzter Schritt: Passkey anlegen“ mit eigenem Knopf. Grund: Safari verlangt für den Passkey-Dialog eine frische Nutzergeste, und zwischen dem ersten Klick und dem Dialog lägen sonst zwei Netzwerkaufrufe [T].
- **Ablauf technisch:**
  1. `POST /api/auth/invitation/email-code` (nur Links ohne Adresse): `{ token, email }` → Code per Mail. Gespeichert nur als HMAC (Server-Geheimnis), 10 Minuten gültig, höchstens 5 Fehlversuche, ein neuer Code ersetzt den alten. Rate-Limit je IP und je Einladung.
  2. `POST /api/auth/invitation/register`: `{ token, email, code?, displayName?, acceptTerms: true, acceptPrivacy: true, adult: true }` → prüft Einladung (gültig, nicht verbraucht), E-Mail (gleich der gebundenen Adresse bzw. Code korrekt), legt Nutzer (`emailVerified` = true, wenn per Code bestätigt oder die Einladung per Mail ging), Konto (ADR-0022), Einwilligungen und eine **normale Session** an, verbraucht die Einladung, setzt das Cookie. Antwort `{ ok: true }`.
  3. Im zweiten Schritt ruft der Knopf „Passkey anlegen“ den normalen Passkey-Dialog (`passkey.addPasskey`) auf. Er klappt, weil die Session frisch ist.
  - Beide Endpunkte liegen in einem better-auth-Plugin (wie der Einmal-Code), damit Session und Cookie über better-auth entstehen und die Session-Hooks greifen (Sperren, Audit `auth.login`). Audit zusätzlich `invitation.accepted` mit `via: "form"`.
  - Hat die Adresse schon einen Zugang: 409 `invitation.already_member`.
- **Wenn der Passkey nicht klappt** (abgebrochen, Gerät kann es nicht): Der Zugang existiert, die Person ist auf diesem Gerät angemeldet. Die Seite bietet „Nochmal versuchen“ und „Später in den Einstellungen“ an.
- **Geräte ohne Passkey-Unterstützung** (kein HTTPS, alter Browser): Die Seite zeigt den bisherigen Weg „Per E-Mail-Link fortfahren“.
- Magic Link und Einmal-Code bleiben als Anmeldewege. Der alte Endpunkt `POST /invitations/:token/accept` bleibt für den Magic-Link-Weg.

## Folgen
- + Eine neue Person braucht keine Anmeldung und bei Einladungen mit Adresse keine Mail.
- + Umgeht das Problem „Der Link ist abgelaufen“ für Einladungen.
- + Nutzt die bestehende Mechanik (frische Session, ADR-0021) statt better-auths globalen Passkey-zuerst-Modus.
- − Bricht der Passkey-Dialog ab, existiert ein Zugang ohne Passkey. Er ist angemeldet und kann den Passkey nachholen; sonst Magic Link oder Einmal-Code.
- − Bei Einladungen mit Adresse, deren Link der Admin selbst weitergibt (ohne Mail), ist die Adresse nicht bestätigt (`emailVerified` = false). Akzeptiert für den engen Kreis.
- − Neue Daten: Code-Spalten an `invitations` (Migration `0009`).
- Normale Magic-Link-Logins sind vom ungeklärten Produktionsbefund weiter betroffen [U]. Bei erneutem Auftreten die URL der Fehlerseite sichern (`?error=…`).
