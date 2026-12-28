# Spec 09 – Konten und Datenschutz

> **Status:** Entwurf · **Stand:** 2026-11-29 (Einladung annehmen per Formular mit Passkey, [ADR-0024](../architecture/decisions/ADR-0024-einladung-ohne-anmeldung.md); Ein Nutzer, ein Konto: keine Mitglieder und Rollen, [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md); zuvor Code-Login darf Passkey anlegen, ADR-0021) · **Verwandt:** [Recherche 05 – Datenschutz & Auth](../research/05-datenschutz-und-auth.md) · [00 Produkt](00-produkt.md) · [02 Handschriftproben](02-handschriftproben.md) · [07 API](07-api.md) · [08 Datenmodell](08-datenmodell.md) · [10 Nichtfunktional](10-nichtfunktional.md) · [ADR-0004 – Keine KI](../architecture/decisions/ADR-0004-keine-ki.md)

> Hinweis: Diese Spec ist keine Rechtsberatung.

> **Rahmen ([ADR-0009](../architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md)):** Die App läuft **nur im engeren Kreis** (Familie, Freunde), ohne öffentlichen Betrieb. Neue Konten entstehen **nur per Einladung durch den Admin** der Instanz, eine offene Registrierung gibt es nicht. Wo diese Spec von „Registrierung“ spricht, ist die Annahme einer Einladung gemeint. Das technische Schutzniveau bleibt unverändert.

## 1. Kontenmodell

```
Nutzer = Konto (1:1, ADR-0022)
 ├─ Kontoinhaber:in (Owner, ein Elternteil, Login)
  └─ Profile (je eine Handschrift, z. B. Kind A, Kind B, Elternteil selbst) – KEIN eigener Login
```

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-ACC-001 | **Jede Person hat genau ein eigenes Konto** (ein Nutzer, ein Konto, [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md)). Es gibt keine Mitglieder, keine Rollen und keinen Kontonamen in der Bedienung. Intern bleibt das Konto der Datencontainer (Schlüssel, Speicherpfade, Kontingente); ein Unique-Index auf `account_members.user_id` erzwingt 1:1. Bei der Registrierung bestätigt die Person, dass sie mindestens 18 Jahre alt ist. | MUSS | 1 |
| REQ-ACC-002 | **Profile** sind Handschriften ohne eigenen Login. Ein Profil für ein minderjähriges Kind darf nur die erziehungsberechtigte Person im eigenen Konto anlegen ([ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md)). | MUSS | 1 |
| ~~REQ-ACC-003~~ | ~~Rollen:<br>– **owner:** alles, inklusive Mitglieder verwalten, Einwilligungen, Datenexport, Konto löschen, Profile löschen<br>– **member:** Profile, Proben, Dokumente und Arbeitsblätter anlegen, bearbeiten und exportieren; kein Konto löschen, keine Mitglieder verwalten, keine Einwilligungen widerrufen~~ **Gestrichen** ([ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md)): keine Rollen mehr; jede Person darf in ihrem Konto alles. | ~~MUSS~~ | 4 |
| ~~REQ-ACC-004~~ | ~~**Einladungen:** Der Owner lädt per E-Mail ein. Der Link enthält ein Einmal-Token (gespeichert nur als SHA-256), gültig 7 Tage. Die eingeladene Person meldet sich mit Magic Link oder Passkey an und wird Mitglied. Es gibt höchstens 4 Mitglieder pro Konto.~~ **Gestrichen als Mitglieder-Einladung** ([ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md)). Bleibt als Admin-Einladung für neue Nutzer (Einmal-Token nur als SHA-256, 7 Tage, siehe Abschnitt Admin-Bereich). | ~~SOLL~~ | 4 |
| ~~REQ-ACC-005~~ | ~~Ein Nutzer kann Mitglied in mehreren Konten sein, z. B. getrennt lebende Eltern. Das aktive Konto wählt er in der UI.~~ **Gestrichen** ([ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md)): ein Nutzer, ein Konto. | ~~KANN~~ | 5 |
| REQ-ACC-007 | **Instanz-Admin:** Eine per Umgebungsvariable (`ADMIN_EMAILS`) festgelegte Person kann Einladungen für neue Nutzer verschicken sowie Nutzer sperren, abmelden und mit Karenzzeit löschen. Ohne gültige Einladung lässt sich kein Zugang anlegen (ADR-0009, [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md)). | MUSS | 1 |
| REQ-ACC-006 | Für das Schreiben der Proben auf dem iPad des Kindes gibt es einen **Erfassungsmodus**. Ein angemeldetes Elternteil startet ihn. Er ist auf die Probenerfassung eines Profils beschränkt, ohne Zugriff auf andere Bereiche, und endet nach 60 Minuten Inaktivität oder wenn das Elternteil ihn beendet. | SOLL | 1 |

## 2. Authentifizierung (better-auth)

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-ACC-010 | Angemeldet wird mit **Passkey** (WebAuthn, auf dem iPad mit Face ID oder Touch ID) als Hauptweg und **Magic Link** per E-Mail als Fallback und zur Wiederherstellung. Passwörter gibt es nicht. | MUSS | 1 (lokal: nur Magic Link mit Dev-Mailer), 4 (Passkey) |
| REQ-ACC-011 | Magic Links sind 15 Minuten gültig, einmal verwendbar und an den anfragenden Browser gebunden (better-auth-Standard). | MUSS | 1 |
| REQ-ACC-012 | Session: Cookie `__Host-` mit `HttpOnly`, `Secure`, `SameSite=Lax`. Inaktivitäts-Timeout 30 Tage, absolute Laufzeit 90 Tage. Sessions lassen sich in den Einstellungen einsehen und beenden. | MUSS | 4 |
| REQ-ACC-013 | Kritische Aktionen verlangen eine **frische Authentifizierung** (≤ 10 min alt): Konto löschen, Datenexport, Einwilligung widerrufen; beim Admin zusätzlich Nutzer löschen, Passkeys zurücksetzen, Einmal-Code erzeugen. | MUSS | 4 |
| REQ-ACC-014 | E-Mails gehen über einen EU-SMTP-Anbieter. Sie enthalten keine Profilnamen und keine Inhalte, nur Links. | MUSS | 4 |
| REQ-ACC-015 | Social Login (Apple, Google) wird **nicht** angeboten. | MUSS | – |

## 3. Handschriftproben: Herkunft und Missbrauchsschutz

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-ACC-020 | Proben entstehen **ausschließlich live** im Browser-Recorder mit Stift (`pointerType === "pen"`). Bilder, Scans oder Dateien mit fremder Handschrift können **nicht** als Probe hochgeladen werden. | MUSS | 1 |
| REQ-ACC-021 | Vor der ersten Erfassung bestätigt die anlegende Person: „Die Proben schreibt die Person, zu der dieses Profil gehört, selbst. Bei Kindern unter 16 bin ich erziehungsberechtigt und willige ein.“ Diese Einwilligung wird als `consents.kind = handwriting_storage` pro Profil versioniert gespeichert. | MUSS | 1 |
| REQ-ACC-022 | Die App erzeugt **keine Unterschriften**: kein Vorlagen-Set für Unterschriften, kein Markup für Unterschriften. Der Hinweis in den Nutzungsbedingungen verbietet die Nutzung zur Fälschung von Unterschriften, Urkunden oder Dokumenten Dritter. | MUSS | 1 |
| REQ-ACC-023 | Die App bietet **keine KI-Funktionen** und schickt keine Inhalte an KI-Dienste ([ADR-0004](../architecture/decisions/ADR-0004-keine-ki.md)). Ausnahme nur durch die Person selbst: ein per MCP verbundener Assistent ([ADR-0026](../architecture/decisions/ADR-0026-mcp-server.md)). Der eingegebene Text kommt vom Nutzer selbst. | MUSS | – |
| REQ-ACC-024 | Proben und Glyphen eines Kontos sind für andere Konten technisch unzugänglich: Mandantenfilter in jeder Abfrage, Tests nach AK-API-1. Es gibt keine öffentlichen Profile und kein Teilen von Handschriften zwischen Konten. | MUSS | 1 |

## 4. Einwilligungen und Rechtstexte

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-ACC-030 | Bei der Registrierung werden Nutzungsbedingungen und Datenschutzerklärung (jeweils versioniert) bestätigt und in `consents` protokolliert. Bei einer neuen Version wird die Bestätigung beim nächsten Login erneut verlangt. | MUSS | 4 |
| REQ-ACC-031 | Die Einwilligung zur Probenspeicherung (`handwriting_storage`) gilt pro Profil und lässt sich jederzeit widerrufen. Ein Widerruf **löscht** alle Proben, Glyphenbibliotheken und Varianten des Profils (Job, Ausführung ≤ 24 h). Bestehende Dokumente bleiben als Text erhalten, ein Export ist dann nicht mehr möglich. | MUSS | 4 |
| REQ-ACC-032 | Eine Nutzung der Proben zu Forschung oder Modelltraining (Phase 5, ML) braucht eine **eigene, freiwillige, standardmäßig abgelehnte** Einwilligung (`research_use`) und ist ohne sie ausgeschlossen. | MUSS | 5 |
| REQ-ACC-033 | Tracking- oder Analyse-Cookies gibt es nicht. Nur technisch nötige Cookies (Session) werden gesetzt, ein Cookie-Banner ist deshalb nicht nötig (§ 25 Abs. 2 TDDDG). Produktmetriken entstehen nur serverseitig und aggregiert, ohne Personenbezug. | MUSS | 4 |

## 5. Betroffenenrechte

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-ACC-040 | **Datenexport (Art. 15/20):** Jede Person startet den Export-Job für ihr eigenes Konto. Das Ergebnis ist ein ZIP mit:<br>– `account.json` (eigene Person, Konto, Einwilligungen; keine Mitglieder, [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md))<br>– pro Profil die Proben als JSON und **InkML**, Glyphenbibliotheken als JSON<br>– Dokumente (Quelltext + InkDocument), Arbeitsblatt-Originale, ein Auszug aus dem Audit-Log<br>Der Download-Link ist 24 h gültig, nach 7 Tagen wird die Datei gelöscht. | MUSS | 4 |
| REQ-ACC-041 | **Konto löschen (Art. 17):** Die Person bestätigt mit ihrer eigenen E-Mail-Adresse (ohne Groß/Klein, `confirmEmail`). Der Antrag startet eine **Karenzzeit von 7 Tagen** (Rückgängig per Link in der Bestätigungsmail). Danach werden alle Datenbank-Zeilen und MinIO-Objekte des Kontos gelöscht (AK-DAT-3). Sessions werden sofort beendet. | MUSS | 4 |
| REQ-ACC-042 | Ein **Profil löschen** entfernt sofort alle zugehörigen Proben, Glyphen, Dokumente und Exporte. | MUSS | 1 |
| REQ-ACC-043 | **Backups:** Gelöschte Daten verschwinden spätestens mit dem Ablauf der Backup-Rotation (**≤ 30 Tage**). Wird ein Backup eingespielt, laufen anstehende Löschungen erneut (Löschprotokoll ohne Inhalte in `audit_log`). | MUSS | 4 |

## 6. Aufbewahrung

| Datenart | Frist |
|---|---|
| Proben, Glyphen, Dokumente | bis Löschung durch den Nutzer oder Widerruf |
| Exportdateien | 7 Tage (Spec 06) |
| Arbeitsblatt-Uploads | bis zur Löschung des Arbeitsblatts; KANN: automatische Löschung nach 180 Tagen ohne Nutzung |
| Datenexporte (Art. 20) | 7 Tage |
| Inaktive Konten | Erinnerung nach 12 Monaten ohne Login, Löschung nach weiteren 30 Tagen |
| Audit-Log | 12 Monate |
| Server-Logs (ohne Inhalte, IPs gekürzt oder gehasht) | 14 Tage |
| Backups | 30 Tage rollierend |

REQ-ACC-050 (MUSS, Phase 4): Die Fristen setzt ein täglicher Aufräum-Job (pg-boss `cron`) automatisch durch.

## 7. Technischer Schutz

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-ACC-060 | **Hosting nur in der EU**, bei einem deutschen oder EU-Anbieter (z. B. Hetzner). Es gibt keine Auftragsverarbeiter außerhalb der EU. Die Liste der Unterauftragsverarbeiter (Hosting, E-Mail) wird in der Datenschutzerklärung veröffentlicht. | MUSS | 4 |
| REQ-ACC-061 | **Verschlüsselung at rest:**<br>– Volumes von Postgres und MinIO sind verschlüsselt (LUKS bzw. vom Anbieter)<br>– MinIO nutzt Server-Side Encryption (SSE-S3 mit KMS-Schlüssel)<br>– Backups sind verschlüsselt (z. B. restic mit eigenem Schlüssel) | MUSS | 4 |
| REQ-ACC-062 | Transportverschlüsselung über TLS 1.2+ (Caddy, automatische Zertifikate) mit HSTS. Intern laufen die Container im eigenen Docker-Netzwerk ohne nach außen veröffentlichte Ports, außer Caddy. | MUSS | 4 |
| REQ-ACC-063 | Proben und Glyphen werden zusätzlich auf Anwendungsebene pro Konto verschlüsselt (Envelope Encryption, Datenschlüssel pro Konto, mit Master-Key verschlüsselt). Wird der Datenschlüssel gelöscht, sind auch Kopien in Backups unbrauchbar (Crypto-Shredding). | SOLL | 4 |
| REQ-ACC-064 | Administrativer Zugriff auf Produktionsdaten nur nach Vier-Augen-Prinzip oder auf ausdrücklichen Supportwunsch, und jeder Zugriff wird protokolliert. | SOLL | 4 |
| REQ-ACC-065 | Das Audit-Log enthält die sicherheitsrelevanten Aktionen (Login, Einladung, Einwilligung, Export, Löschung), aber keine Inhalte. | MUSS | 4 |

## 8. Datenschutz-Folgenabschätzung (DSFA)

REQ-ACC-070 (~~MUSS~~ → **KANN**, Phase 4, geändert durch ADR-0009): Da kein öffentlicher Betrieb stattfindet, ist keine formale DSFA geplant. Optional wird eine kurze Risiko-Notiz nach dieser Gliederung erstellt. Grund: Daten Minderjähriger, verhaltensbezogene Merkmale (dynamische Handschrift, mit Fälschungspotenzial). Ob die Proben biometrische Daten nach Art. 9 sind, ist offen. Bis zur Klärung werden sie **so geschützt, als wären sie es** (Recherche 05).

Inhalte der DSFA: Verarbeitungsbeschreibung, Notwendigkeit, Risiken (Fälschung, Datenleck, unbefugte Profile fremder Personen), Maßnahmen (§3, §7) und Restrisiko.

## 9. Akzeptanzkriterien

1. **AK-ACC-1:** Ein Konto ohne Einwilligung `handwriting_storage` für ein Profil kann für dieses Profil keine Probensitzung starten (`422 consent.required`).
2. **AK-ACC-2:** Der Recorder nimmt Touch- und Maus-Eingaben nicht als Probe an. Ein Bild-Upload als Probe ist in UI und API nicht vorhanden.
3. **AK-ACC-3:** Nach einem Widerruf von `handwriting_storage` sind innerhalb von 24 h alle `sample_cells`, `glyph_libraries`, `glyphs` und `glyph_variants` des Profils gelöscht. Ein Exportversuch ergibt `422 profile.no_library`.
4. **AK-ACC-4:** Ein Mitglied (`member`) erhält bei `POST /account/deletion` und `POST /account/invitations` die Antwort `403`.
5. **AK-ACC-5:** Das Datenexport-ZIP enthält alle in REQ-ACC-040 genannten Teile. Die InkML-Dateien sind gegen das W3C-InkML-Schema gültig.
6. **AK-ACC-6:** Eine Kontolöschung nach Ablauf der Karenzzeit hinterlässt keine Daten (AK-DAT-3). Ein Magic-Link-Login mit der alten E-Mail-Adresse legt ein neues, leeres Konto an.
7. **AK-ACC-7:** Die Seite enthält keine Cookies außer der Session. Ein externer Request (Fonts, CDN, Analytics) findet nicht statt (Playwright-Netzwerkprotokoll).

## 10. Offene Fragen

- Reicht die Selbstauskunft „ich bin erziehungsberechtigt“, oder sind „angemessene Anstrengungen“ nach Art. 8 Abs. 2 DSGVO mehr (z. B. Bestätigung per E-Mail)?
- Gelten die Proben als biometrische Daten (Art. 9)? Juristische Prüfung in Phase 4.
- Kostenpflichtiges Angebot später: Wer ist Vertragspartner, und welche Pflichten (Impressum, Widerrufsrecht) kommen dazu?
- Soll ein Profil auch ohne Kind-Bezug ausdrücklich „Ich selbst“ sein können? Dann wäre die Einwilligung vereinfacht.
- Muss der AI Act Art. 50 (Kennzeichnung synthetischer Inhalte) berücksichtigt werden, obwohl keine KI eingesetzt wird? Vermutlich nein (regelbasierte Engine), aber prüfen, sobald Phase 5 (ML) kommt.

## Umsetzungsstand Admin-Bereich und geschlossene Registrierung (2026-11-27)

Entscheidungen des Inhabers; die Phase-1/4-Abschnitte darunter bleiben als Verlauf, wo sie widersprechen, gilt dieser.

- **Keine offene Registrierung:** `OPEN_SIGNUP` ist standardmäßig `false` (auch in der Entwicklung). Ein Konto entsteht nur über einen Einladungslink. Admins aus `ADMIN_EMAILS` dürfen sich immer anmelden (Bootstrap legt ihr Konto an). Ein Login mit unbekannter Adresse ohne gültige Einladung erzeugt weder Konto noch Mail. Die API antwortet auf `POST /api/auth/sign-in/magic-link` immer gleich (Enumerationsschutz), die Oberfläche sagt „Falls ein Konto oder eine Einladung besteht, ist ein Link unterwegs. Die Anmeldung ist nur mit Einladung möglich.“ Auch an gesperrte Nutzer oder Konten geht still kein Link.
- **Admin = `ADMIN_EMAILS`** (kein DB-Flag). Navigation und Route `/admin` nur für Admins; der Server prüft unabhängig (`requireAdmin`).
- **REQ-ACC-004 (erweitert, durch [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md) eingeschränkt), Einladungslinks:** Der Admin erzeugt in der Oberfläche einen kopierbaren Einmal-Link (7 Tage, einmal einlösbar, Token nur als SHA-256, Klartext nur in der Antwort auf das Erzeugen). Ziel jedes Links ist ein neuer Nutzer mit eigenem Konto (Owner); den Mitglieder-Zweig und das Mitgliederlimit gibt es nicht mehr. Mit E-Mail gilt der Link nur für diese Adresse und lässt sich zusätzlich per Mail schicken; ohne E-Mail bindet er sich an die erste Person, die ihn benutzt (Magic-Link-Anfrage mit Token oder Annahme mit Sitzung; bis zur Annahme darf sich die Adresse noch ändern, z. B. nach einem Tippfehler). Einladen kann nur der Admin. Die Seite `/invitations/<token>` zeigt über `GET /invitations/:token` nur `{ email, expiresAt }`, die Annahme antwortet `{ ok: true }`. Hat eine Adresse schon einen Zugang, scheitert die Einladung mit `invitation.already_member` (409).
- **REQ-ACC-007 (erweitert, durch [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md) geändert), Admin-Bereich `/admin`:** Tabs Nutzer (E-Mail, Profile, Dokumente, Speicher, Passkeys, aktive Sitzungen, zuletzt angemeldet, gesperrt, Löschantrag; Suche und Statusfilter) und Einladungen (erzeugen, offene Admin-Links, widerrufen). Den Tab „Konten“ und `/admin/accounts…` gibt es nicht mehr. Aktionen pro Nutzer: sperren/entsperren (Sitzungen enden sofort), Abmelden erzwingen (optional Passkeys zurücksetzen), Löschen mit Karenzzeit (`POST /admin/users/:id/deletion`, 7 Tage, Bestätigung mit der E-Mail des Nutzers, abbrechbar per `DELETE`, bestehender Purge-Job, Sitzungen enden sofort, Mail an den Nutzer), Einmal-Code zum Anmelden. Der Admin kann sich selbst weder sperren noch abmelden noch einen Code erzeugen noch löschen (`admin.self_action`, 403). Jede Aktion schreibt einen Audit-Eintrag (`admin.*`, actor = Admin, `admin.user_deletion_requested`/`_cancelled`); frische Anmeldung verlangen Nutzer löschen, Passkeys zurücksetzen und Code erzeugen. Ein altes Konto-Sperrkennzeichen (`accounts.disabled_at`) wirkt weiter, wird aber nicht mehr gesetzt.
- **Einmal-Code zum Anmelden (z. B. Gerät verloren):** 8 Zeichen (Alphabet ohne 0/O/1/I/L) und Link `/login?code=…`, 15 Minuten gültig, einmal verwendbar, in der DB nur als HMAC-SHA256 (Server-Geheimnis), wird nur einmal im Admin-UI angezeigt; ein neuer Code macht den alten ungültig. Einlösen auf der Login-Seite („Code eingeben“) per `POST /api/auth/login-code/redeem` (Rate Limit 10 je 10 min je IP, global 200/h). Die entstehende Sitzung zählt für die App **nicht** als frische Authentifizierung (`session.via_login_code = true`, `freshUntil` = null): Löschung, Datenexport usw. verlangen danach einen eigenen Login per Passkey oder Magic Link. Einen neuen Passkey anlegen geht in den ersten 10 Minuten trotzdem (better-auth `freshAge`, Wiederherstellung nach Geräteverlust); `/unlink-account` ist für Code-Sitzungen gesperrt ([ADR-0021](../architecture/decisions/ADR-0021-code-login-passkey-wiederherstellung.md)). Audit `auth.code_login` (meta `issuedBy`).
- **REQ-ACC-030 (geändert):** Nutzungsbedingungen und Datenschutz bestätigt **jede Person selbst** (Eintrag in `consents` mit `granted_by_user_id` = diese Person, nicht mehr der Owner für das ganze Konto). Jede Person darf `GET /account/consents/current` und `POST /account/consents` für `terms`/`privacy` aufrufen (nur erteilen, kein Widerruf). `consent.required` prüft pro Nutzer. Bestehende Owner-Einträge gelten für den Owner weiter. Profil-Einwilligungen (`handwriting_storage`, `research_use`) und ihr Widerruf gelten pro Profil des eigenen Kontos; seit [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md) darf sie jede Person für ihre Profile erteilen (vorher nur der Owner).
- **Datenmodell:** Migration 0003 (additiv): `user.disabled_at`, `invitations.email_locked` und `created_at`, Tabelle `login_codes`.

## Umsetzungsstand Phase 1 (2026-11-27)

- Anmeldung: better-auth, Magic Link (15 Min., einmalig) über Mailpit, Cookie `better-auth.session_token`.
- Dev-Modus (überholt: Standard ist jetzt `OPEN_SIGNUP=false`): Mit `OPEN_SIGNUP=true` legt der erste Login Nutzer und Konto (Owner) an. Mit `false` sind nur `ADMIN_EMAILS` und Nutzer mit offener Einladung zugelassen (ADR-0009).
- Einladungen (Token als SHA-256, 7 Tage, max. 4 Mitglieder) und Einwilligungen sind als API vorhanden; Passkeys, Datenexport und Kontolöschung folgen in Phase 4.

## Umsetzungsstand Phase 4 (Backend, 2026-11-27)

- **Umgesetzt:** REQ-ACC-003 (Rollen serverseitig, Inhaberschaft übertragbar), -004 (Token nur SHA-256, 7 Tage, max. 4 inkl. offener Einladungen), -007 (`ADMIN_EMAILS`, Konto-Einladungen, deaktivieren/aktivieren beendet Sessions und sperrt den Login), -010 (Passkey-Plugin, rpID/rpName/Origin aus Env), -012 (Cookie `__Host-gng_session` mit Secure/HttpOnly/SameSite=Lax automatisch bei https-`API_ORIGIN` oder `SECURE_COOKIES=true`; 30 Tage Inaktivität, 90 Tage absolut; Sessions einsehbar/beendbar), -013 (frische Anmeldung für die Liste `REAUTH_REQUIRED_ENDPOINTS`), -030/031 (versionierte Einwilligungen, Widerruf Probenspeicherung startet `profile.purge_samples`), -040 (ZIP mit account.json, Proben als JSON + InkML, Bibliotheken, Dokumente, Arbeitsblatt-Metadaten, Audit-Auszug), -041 (Karenzzeit 7 Tage, Abbruch per `DELETE /account/deletion`, Purge-Job stündlich), -050 (täglicher Aufräum-Job `cleanup.retention`), -065 (Audit-Log für Login, Einladungen, Einwilligungen, Export, Löschung, Admin-Aktionen).
- **Offen/nicht umgesetzt:** Rücknahme der Löschung per Link in der Mail (REQ-ACC-041, nur per Anmeldung); ~~Erinnerung/Löschung inaktiver Konten nach 12 Monaten; Crypto-Shredding (REQ-ACC-063);~~ (umgesetzt am 2026-11-28, siehe unten); Passkey auf echtem Gerät und Browser ungetestet; InkML nur gegen die Grundstruktur geprüft, nicht gegen das W3C-XSD.
- **Hinweis (überholt, siehe Abschnitt Admin-Bereich):** Nutzungsbedingungen/Datenschutz bestätigt inzwischen jede Person selbst.

## Umsetzungsstand Crypto-Shredding, inaktive Konten, Aufräumen (Backend, 2026-11-28)
Grundlage: [ADR-0017](../architecture/decisions/ADR-0017-crypto-shredding-aufbewahrung.md). Migration `0005_crypto_shredding` (additiv).
- **REQ-ACC-063 (Crypto-Shredding), umgesetzt im Backend:**
  - Modul `apps/api/src/crypto/index.ts`: Master-Key `DATA_MASTER_KEY` (Pflicht, 32 Byte base64), DEK pro Konto in `account_keys` (lazy, race-sicher per `ON CONFLICT DO NOTHING` und erneutes Lesen), Cache im Prozess (10 min), Format `0x01‖IV12‖CT‖Tag16` (AES-256-GCM), AAD `sample_cells:<id>`, `glyph_variants:<id>`, `obj:<storageKey>`, `dek:<accountId>`.
  - Neue Zeilen in `sample_cells` und `glyph_variants` schreiben nur `strokes_enc` (`strokes` = null). Gelesen wird `strokes_enc`, mit Fallback auf Klartext für noch nicht migrierte Zeilen.
  - Exporte und Datenexporte liegen verschlüsselt in MinIO (AAD `obj:<storageKey>`). Der Download entschlüsselt im Speicher (kein Streaming mehr). Die Validierung nach ADR-0006 läuft vor dem Verschlüsseln. Alte Klartext-Objekte bleiben lesbar (erkannt am fehlenden Version-Byte).
  - Der Konto-Purge löscht zuerst `account_keys`, trägt das Konto in `shredded_accounts` ein und löscht dann wie bisher. Für geshredderte Konten legt das Modul keinen neuen Schlüssel an.
  - `bun run crypto:migrate` (`apps/api/scripts/crypto-migrate.ts`) verschlüsselt Bestand idempotent und batchweise und beendet sich mit Exit 1 bei Fehlern oder übrigem Klartext.
  - `/readyz` meldet `checks.plaintextRows` (Zahl der Zeilen mit Klartext-Strichen) als Warnung, ohne den Status zu ändern.
  - **Grenzen:** Der DEK-Cache im API-Prozess kann nach einer Löschung bis zu 10 Minuten weiter entschlüsseln (nur im laufenden Prozess). Die alte Spalte `strokes` bleibt bis zu einer Folgemigration bestehen. Der Backup-Teil (Schlüsselbund, Restore) liegt in `infra/`.
- **Inaktive Konten (§6), umgesetzt:** `user.last_active_at` (Backfill: jüngste Session, sonst `created_at`) und `user.inactivity_notice_at`. Aktivität: bei jeder neuen Session (better-auth-Hook) und höchstens 1× pro Tag bei authentifizierten Anfragen (Middleware). Der tägliche pg-boss-Job `account.inactivity` (04:23, eigener Job, weil er Mail und Kontolöschung braucht) schickt nach 365 Tagen die Erinnerung, setzt sie bei Aktivität zurück und wertet 30 Tage danach pro Konto aus: fälliges Mitglied entfernt (Nutzer gelöscht), alle fällig = ganzes Konto über `purgeAccount` mit Shredding, fälliger Owner bleibt, solange jemand aktiv ist. `ADMIN_EMAILS` sind ausgenommen (auch bei der Konto-Auswertung gelten sie als aktiv). Audit: `inactivity.notice_sent`, `inactivity.member_removed`, `inactivity.account_deleted`, `inactivity.user_deleted` ohne Inhalte. Konstanten `INACTIVITY_NOTICE_DAYS`, `INACTIVITY_GRACE_DAYS`, im Test überschreibbar. Schlägt die Mail fehl, wird nichts vermerkt und am nächsten Tag erneut versucht. Der Worker braucht dafür `SMTP_*`, `ADMIN_EMAILS`, `APP_ORIGIN`.
- **Aufräumen (REQ-ACC-050), umgesetzt:** `cleanup.retention` löscht zusätzlich abgelaufene `verification`-Zeilen, abgelaufene oder benutzte Einmal-Codes, abgelaufene Sessions und Einladungen, deren Annahme oder Ablauf über 30 Tage zurückliegt (widerrufene sind schon gelöscht). Rückgabe mit Zahlen je Kategorie (`verifications`, `loginCodes`, `sessions`, `invitations`, `dataExports`, `auditRows`).
- **Ungetestet:** echter Lauf gegen MinIO und SMTP (Tests nutzen Memory-Storage und eine Mail-Attrappe), Migration auf der echten DB `gng`.

## Umsetzungsstand Arbeitsblätter (Backend, 2026-11-28)
- **REQ-ACC-003:** Mitglieder dürfen Arbeitsblätter hochladen, ansehen, Felder bearbeiten, entzerren und löschen (`requireMember`, alle Abfragen über `inAccount`, fremde Blätter ergeben 404). Der Owner hat dieselben Rechte.
- **REQ-ACC-040:** Das Datenexport-ZIP enthält die Arbeitsblatt-Originale **entschlüsselt** (`worksheets/<id>/original.<ext>`, bei Fotos `original-<n>.<ext>`) und `worksheet.json`. Das Dokument-JSON enthält `fieldOptions`.
- **REQ-ACC-041/063:** Der Purge entfernt alle Objekte unter `worksheets/<accountId>/`. Wegen des Crypto-Shreddings sind sie danach auch in Backups unlesbar. `crypto:migrate` verschlüsselt verbliebene Klartext-Objekte unter `worksheets/` mit.

## Umsetzungsstand Mailversand und Betriebsprüfung (Backend, 2026-11-28)
- **REQ-ACC-014 (SMTP für echte Anbieter):** `SMTP_USER`/`SMTP_PASSWORD` (Login nur, wenn beide gesetzt), `SMTP_SECURE` (implizites TLS, Port 465), STARTTLS automatisch, wenn der Server es anbietet, `SMTP_REQUIRE_TLS` (ohne TLS kein Versand), `SMTP_IGNORE_TLS` (nur Dev), Timeouts 10/10/30 s. `SMTP_FROM` darf einen Anzeigenamen enthalten (`Eigenhand <noreply@example.org>`). API und Worker teilen `smtp-env.ts` und `mailer.ts`. Versandfehler werden ohne Empfänger und Inhalt geloggt (`mail send failed`, nur Host, Port, Fehlercode) und weitergereicht. **Ungetestet:** echter SMTP-Anbieter.
- **Start-Prüfung (`config-check.ts`):** Mit `NODE_ENV=production` verweigern API und Worker den Start bei Dev-/Fehlwerten von `BETTER_AUTH_SECRET`, `DATA_MASTER_KEY`, `S3_SECRET_KEY`, nicht-https `API_ORIGIN`/`APP_ORIGIN`, nicht passender `PASSKEY_RP_ID`, `OPEN_SIGNUP=true`, `RATE_LIMIT_ENABLED=false`, fehlendem `SMTP_HOST` (nur wo Mail gebraucht wird: nicht beim Sandbox-Worker ohne `account.inactivity`) und `SMTP_IGNORE_TLS=true`. Warnung bei leerer `ADMIN_EMAILS` und leerem `METRICS_TOKEN`.

## Umsetzungsstand ADR-0022: ein Nutzer, ein Konto (Backend, 2026-11-29)

Entscheidung und Begründung: [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md).

- **Gestrichen:** REQ-ACC-003 (Rollen), -004 (Mitglieder-Einladung; die Admin-Einladung für neue Nutzer bleibt), -005 (mehrere Konten). **Angepasst:** REQ-ACC-001, -002, -007, -013, -040, -041 (siehe Tabellen oben).
- **Backend:** `requireOwner`, `ctx.role` und alle Rollenprüfungen sind entfernt; `requireMember`/`requireMemberLoose` prüfen nur noch Anmeldung, Konto und Rechtstexte. `/me` ohne `role`, `/account` ohne Name, Inhaber, Mitglieder und Einladungen, `Quota` ohne `members`. Entfernt: `/account/members…`, `/account/invitations…`, `/admin/accounts…` (antworten 404). Datenexport, Löschung (`confirmEmail`) und Einwilligungen macht jede Person für ihr Konto.
- **Einladungen:** nur Admin, immer `kind = account`. Die Annahme (Auto-Annahme beim ersten Login oder `POST /invitations/:token/accept`) legt genau ein eigenes Konto an; wer schon ein Konto hat, bekommt `invitation.already_member` (409).
- **Inaktivität (ADR-0017 §3):** Ist eine Person nach der Frist fällig, werden ihr Konto samt Nutzer gelöscht (Audit `inactivity.account_deleted`). „Mitglied entfernen“ (`inactivity.member_removed`) und „Owner bleibt“ entfallen.
- **Datenexport:** `account.json` enthält `user` (Name, E-Mail), `account` (ohne Kontonamen) und `consents`, keine Mitglieder.
- **Tests:** Mandantentrennung (REQ-ACC-024) in `phase4.test.ts` und `integration.test.ts`; Unique-Index, Admin-Löschung pro Nutzer, Löschung mit `confirmEmail` und die Einladungsannahme ohne Mitglieder-Zweig in `admin.test.ts` und `phase4.test.ts`.
- **Mittelfristig:** `accounts` ganz entfernen (alles an `user_id`), siehe ADR-0022 und Roadmap.

## Einladung annehmen ohne Anmeldung (2026-11-29, [ADR-0024](../architecture/decisions/ADR-0024-einladung-ohne-anmeldung.md))
- **REQ-ACC-007 (Einladungen, ergänzt):** Der Link `/invitation/<token>` führt zu einem Formular statt zur Anmeldung. `POST /api/auth/invitation/register` legt Nutzer, Konto (ADR-0022), Einwilligungen `terms` und `privacy` (aktuelle Versionen, REQ-ACC-030; Bestätigung 18+ ist Pflichtfeld, REQ-ACC-001), eine normale Session an und verbraucht die Einladung (Audit `invitation.accepted` mit `via: "form"`, `consent.granted`). Danach legt die Seite per `passkey.addPasskey` einen Passkey an.
- **Adresse:** Bei Einladungen mit Adresse muss sie übereinstimmen (`invitation.email_mismatch`), `emailVerified` = true. Bei Links ohne Adresse bestätigt ein 6-stelliger Code per Mail die Adresse (`POST /api/auth/invitation/email-code`, 10 Minuten, 5 Versuche, Audit `invitation.email_code_sent`); danach ist `emailVerified` = true. Hat die Adresse schon einen Zugang: `invitation.already_member` (409).
- Magic Link und Einmal-Code bleiben als Anmeldewege; `POST /invitations/:token/accept` bleibt für den Magic-Link-Weg.
- **Tests:** `apps/api/test/invitation-register.test.ts`.

## MCP-Server (2026-12-28, [ADR-0026](../architecture/decisions/ADR-0026-mcp-server.md))
- Verbindet eine Person einen KI-Assistenten, erhält dessen Anbieter Titel und Texte ihrer Dokumente und die Namen ihrer Profile, aber keine Handschriftproben. Die Datenschutzinfo nennt das. Sie hat deshalb Version `2`, und alle Personen bestätigen sie beim nächsten Aufruf erneut (REQ-ACC-030).
- **Trennen:** in den Einstellungen oder durch Abmelden im Assistenten. Der Löschantrag (REQ-ACC-041), Sperren und „überall abmelden“ durch den Admin trennen sofort und verwerfen auch offene Freigabecodes.
- **Aufbewahrung:** `cleanup.retention` löscht abgelaufene Tokens (Zugriff 1 h, Refresh 90 Tage) und Verbindungen ohne gültiges Token.
- **Audit:** `mcp.connected`, `mcp.disconnected` (Name des Assistenten und Recht, keine Inhalte).
