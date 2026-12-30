# Projektstatus

> **Stand:** 2026-12-30 · Diese Datei wird bei jedem nennenswerten Fortschritt aktualisiert (neueste Einträge oben im Verlauf). **Neue Sitzung? Zuerst diese Datei, dann [Hypervisor-Runbook](process/hypervisor-runbook.md).**

## Aktuell
- **Umgesetzt und in Betrieb (2026-12-30, PR #26, Release v0.4.1): Englische Startseite unter `/en` und Datenschutzseite unter `/en/privacy`** ([ADR-0027, Ergänzung](architecture/decisions/ADR-0027-zweisprachigkeit.md)). Nur sichtbar bei `DEMO_MODE=showcase`. Getestet: Unit-Tests, Dev-Server und Produktions-Stack lokal (mit und ohne Kontakt/Impressum, `off`) auf Chromium und WebKit, nach dem Deploy dieselbe Stack-Suite gegen die laufende Instanz und Lighthouse mobil. Web- und Gateway-Image immer gemeinsam aktualisieren. Ungetestet: echtes iPad.
- **Umgesetzt und in Betrieb (2026-12-30, Release v0.4.0): Englische Oberfläche ([ADR-0027](architecture/decisions/ADR-0027-zweisprachigkeit.md)).** Deutsch bleibt vollwertige zweite Sprache.
  - Englisch und deutsch: die ganze App samt Admin, `/connect` und Datenschutzseite, Mails, Datenexport, MCP-Texte. Vor der Anmeldung gilt die eigene Auswahl, sonst der Browser, danach `accounts.locale`. Bestehende Konten bleiben deutsch, keine Migration.
  - Englisch: `README.md` (deutsch in `README.de.md`), `process/deploy.md`, `SECURITY.md`, `.env.production.example`, Meldungen von Compose, Startprüfung und Backup-Skripten. Die alte MinIO-Umstellung steht jetzt in [umstieg-minio-rustfs.md](process/umstieg-minio-rustfs.md).
  - Getestet: `check`-Teile grün (874 + 441 Tests, Wegwerf-DB). Komplette E2E-Suite auf Deutsch grün (Chromium und WebKit). `e2e:english` grün: Einladung bis Export in iPad-/Desktop- und Handybreite, jede Ansicht nach deutschen Resten abgesucht. Produktions-Stack nach der englischen Anleitung lokal aufgesetzt: Erstanmeldung, Sandbox, Backup, `restore:test`, Monitor.
  - In Produktion geprüft: Dienste gesund, Anmelde- und Datenschutzseite auf Deutsch und Englisch, MCP-Endpunkt, Logs ohne Fehler.
  - **Ungetestet:** echtes iPad, Darstellung in echten Mailprogrammen, in Produktion alles hinter der Anmeldung und der Mailversand auf Englisch.
  - **Braucht den Inhaber:** den englischen Datenschutztext prüfen (die deutsche Fassung bleibt maßgeblich, Version weiter „2“).
  - Bewusst noch deutsch: `CONTRIBUTING.md`, `infra/README.md`, `.env.example`, `s3-copy`.
- **Umgesetzt und in Betrieb (2026-12-28, Release v0.3.0): MCP-Server ([ADR-0026](architecture/decisions/ADR-0026-mcp-server.md)).** KI-Assistenten wie Claude Code melden sich per OAuth an (`/connect`), lesen Dokumente und legen Texte an oder ändern sie. Code in `apps/api/src/mcp/` und `apps/api/src/oauth/`, Karte „KI-Assistenten (MCP)“ in den Einstellungen, Migration `0010` (additiv).
  - Datenschutzinfo jetzt Version 2: Nach dem Deploy bestätigen alle Personen sie einmal neu.
  - Beim Deploy auch das Gateway-Image neu bauen: `Caddyfile.prod` ist eingebacken und leitet jetzt `/mcp` und `/.well-known/oauth-*` weiter.
  - Getestet: API-Tests samt OAuth-Angriffsfällen, E2E `e2e:mcp` auf Chromium und WebKit, Anmeldung mit echtem Claude Code gegen eine lokale Instanz. In Produktion hinter dem Reverse Proxy: verbinden, Dokumente lesen und anlegen mit Claude Code.
  - **Ungetestet:** claude.ai und andere Assistenten, Freigabeseite auf einem echten iPad.
- **In Arbeit (2026-11-29): Demo-Modus mit Landingpage ([ADR-0025](architecture/decisions/ADR-0025-demo-modus-landingpage.md), beschlossen).** `DEMO_MODE=showcase`: vorgerenderte, SEO-optimierte Landingpage unter `/` für Besucher ohne Anmeldung, Live-Demo im Browser mit der synthetischen Demo-Schrift, Download nur PDF, Kontakt und Impressum per Umgebungsvariable (fehlen sie, entfällt der Teil). Design: Artifact „Eigenhand – Landingpage mit Demo“. Umgesetzt: PDF entsteht im Browser (kein Server-Endpunkt nötig, Spike bestanden), Landingpage vorgerendert (`apps/web/dist/landing.html`, Platzhalter nach ADR), Befüllung per Caddy-`templates` im Gateway (`landing.tpl.html`, Werte escaped, nur `https:`/`mailto:`, ungültiges `DEMO_MODE` → Gateway startet nicht), `/` ohne Session → Landingpage, robots/sitemap/`X-Robots-Tag` je Modus. Gate: `check` 1248 grün (Wegwerf-DB), `e2e:landing` 15/15, Stack-Test 20/20 (mit/ohne Kontakt+Impressum), `off` 12 grün, `e2e:flow`/`e2e:admin` grün, Lighthouse mobil 100/100/100/100 (localhost, HTTP). Nachgezogen: `GET /api/v1/public/config` (Impressum/Kontakt/Modus zur Laufzeit für die SPA), `/privacy` vorgerendert über das Gateway (eigener Titel, canonical, OG), Seitentitel für alle App-Routen. Gate danach: `check` 1269 grün, Stack-Test 28/28 (mit und ohne Kontakt/Impressum), `off` 18 grün, `e2e:landing` 15, Lighthouse mobil für `/` und `/privacy` je 100/100/100/100. Offen: Zeilenlinien der Beispielblätter sitzen nicht exakt auf der Grundlinie (Engine). Befund beim Ansehen: Formeln in der Demo erschienen als TeX-Rohtext (`frac{1}{1}`), weil die Mathe-Unterstützung nicht nachgeladen wurde; behoben (Demo lädt MathJax nur bei Formeln), geprüft per Screenshot für Brüche, `*`, `sqrt`, `√`, `root`, `^`, `_`. Deutsche Schreibweisen (`wurzel`, `hoch`) kennt die Notation nicht (ganze App, offen als Idee). Committet und gepusht nach Freigabe des Inhabers.
- **In Arbeit (2026-11-29): Ein Nutzer, ein Konto ([ADR-0022](architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md)).** Mitglieder, Rollen, Owner-Einladungen und der Admin-Tab „Konten“ fallen weg; `accounts` bleibt intern als 1:1-Datencontainer. Admin-Einladungen bleiben. Umgesetzt: Vertrag (Platform), API + Migration `0008` (Unique-Index `account_members_user_id_uq`, Mitglieds-Einladungen gelöscht; Backend), UI ohne Mitglieder/Rollen, Admin-Tab „Konten“ in „Nutzer“ aufgegangen, Löschbestätigung per E-Mail (Frontend), E2E angepasst (Platform). Datenschutzinfo: zwei Sätze angepasst, vom Inhaber freigegeben. Gate: `bun run check` gegen Wegwerf-DB grün (1198), E2E gegen Wegwerf-DB grün (`e2e` 40, `e2e:flow` 2, `e2e:phase4` 5, `e2e:admin` 12, `e2e:worksheet`+`layout` 10; Chromium + WebKit). Migration `0008` auf `gng` angewendet. iPad-Test: Einstellungen, Löschung und Admin geprüft. Befund beim Annehmen einer Einladung: Nach dem Magic Link steht „Der Link ist abgelaufen“. Lokal liegt das an `API_ORIGIN=https://<lokale-domain>` (Session-Cookie landet auf der Domain, Rückleitung auf die LAN-IP ohne Cookie); in Produktion tritt es laut Inhaber auch auf, Ursache dort ungeklärt [U] (Kandidaten: Link-Vorabruf durch den Mail-Dienst, Wechsel Homescreen-App/Safari). Gelöst wird es für Einladungen durch ADR-0024. Commit nach Freigabe des Inhabers.
- **Mails im Eigenhand-Design (2026-11-29, iPad/Mail-App-Sicht steht aus).** Entwurf als Design-Artifact, umgesetzt in `apps/api/src/mail/` (`render.ts`, Tabellen-Layout, Dark Mode per `prefers-color-scheme`/`[data-ogsc]`, Logo als CID-PNG hell/dunkel aus Base64-Konstanten, keine externen Bilder, alle Werte escaped, nur `http(s)`-/relative URLs). `SendMail(to, subject, text, html?)`; Text-Teil bleibt. Umgestellt: Magic Link (mit Hinweis „auf dem Gerät öffnen, auf dem du dich anmelden willst“), Einladung, Bestätigungscode, Löschung (eigene/Admin), Inaktivität (Datum jetzt „29. Dezember 2026“). Gate: `check` 1228 grün, E2E invitation/phase1/admin/phase4 26 grün (Wegwerf-DBs). Ungetestet: Darstellung in Apple Mail/iOS, Gmail, Outlook. Commit lokal, unsigniert.
- **Umgesetzt (2026-11-29), iPad-Test steht aus: Einladung ohne Anmeldung (ADR-0024).** Plugin `invitation-register-plugin.ts` (`/api/auth/invitation/email-code`, `/register`), Migration `0009` (Code-Spalten an `invitations`, auf `gng` angewendet), Formular `/invitations/<token>` mit zweitem Schritt „Passkey anlegen“ (eigene Nutzergeste für Safari), `toProblem` versteht jetzt auch better-auth-Fehler `{code,message}`. Gate: `check` 1220 grün (Wegwerf-DB), E2E 70 grün/4 übersprungen (Wegwerf-DB, neu `e2e:invitation`). Ungetestet: Fallback ohne Passkey-Unterstützung, Wiederholen nach Passkey-Fehler, Rate-Limits und `email_mismatch` im Browser; Passkey auf echtem iPad. Offen: `emailVerified` ist bei Einladungen mit Adresse immer true (Versand per Mail nicht gespeichert). Commit lokal, unsigniert (Inhaber abwesend), Push zusammen mit ADR-0022 nach Freigabe.
- Ursprünglicher Plan: Einladungslink öffnet ein Formular: E-Mail (bei Links ohne Adresse selbst eingeben und per Code bestätigen, der an diese Adresse geht), Name, Einwilligungen, 18+, dann Passkey anlegen. Umsetzung als eigener Endpunkt, der Nutzer, Konto, Einwilligungen und Session anlegt, danach der normale Passkey-Dialog (Weg 1). Magic Link bleibt Ausweichweg.
- **RustFS statt MinIO umgesetzt (2026-11-29, ADR-0023).** Lokal umgestellt (Generalprobe mit Dev-Daten: Backup, `s3:copy` 23/23 Objekte, `restore:test` neu und mit altem `minio.tar`-Backup bestanden). Konsole: `http://127.0.0.1:9001/rustfs/console/`. Altes Volume `gng_miniodata` bleibt bis zur Freigabe des Inhabers. Gate: `check` 1229 grün, E2E 70 grün gegen RustFS, Produktions-Stack und Migrationsprobe lokal grün. **Produktion migriert** (Inhaber, 2026-11-29, nach `deploy.md`). Offen: altes Volume `<projekt>_miniodata` erst nach Bestätigung löschen (Schritt 9).
- Vorher geplant: RustFS statt MinIO ([ADR-0023](architecture/decisions/ADR-0023-rustfs-statt-minio.md)).** Grund: eingefrorenes MinIO-Image ohne Updates und ohne Web-Konsole. Produktion nutzt das mitgelieferte MinIO, braucht also eine Objekt-Migration (Anleitung in `deploy.md`, Ausführung durch den Inhaber).
- **Gesamtstand (2026-11-29):** Phasen 0–4 abgeschlossen, Produktionsbetrieb gebaut ([ADR-0020](architecture/decisions/ADR-0020-produktion-docker-dokploy.md)). Der Inhaber hat Eigenhand per Dokploy deployt, es läuft. Repo `Ludoo0/eigenhand` auf GitHub, für die Veröffentlichung vorbereitet ([ADR-0019](architecture/decisions/ADR-0019-veroeffentlichung-repo.md): alle Bedingungen erfüllt, `SECURITY.md`).
- **Phase 2 (Mathe) und Phase 4 (Multi-User & Betrieb): abgeschlossen.** Gemergt am 2026-11-27 (`6feac83`). Der iPad-Test ist bestanden, die drei Befunde aus Phase 4 sind behoben (`d5d1986`, siehe Verlauf 9).
  - Dazu kommen Admin-Bereich, geschlossene Registrierung und Einmal-Code ([ADR-0016](architecture/decisions/ADR-0016-admin-bereich-geschlossene-registrierung.md), beschlossen).
  - `bun run check` ist laut letztem Lauf grün (734 Tests, ein bekannter Flake, siehe unten).
- **Phase 0 und Phase 1: abgeschlossen** (`b61a162`, [ADR-0010](architecture/decisions/ADR-0010-phase0-go-nativer-export.md)).
- **Entschieden am 2026-11-28:**
  - ADR-0011, ADR-0014 und ADR-0015 sind beschlossen.
  - Mailpit bleibt auf 127.0.0.1. Auf dem iPad läuft die Anmeldung per Passkey oder Einmal-Code.
  - Die Datenschutzinfo (`/privacy`) ist freigegeben. Der Entwurfs-Hinweis ist entfernt.
- **Schrift & Layout pro Dokument: abgeschlossen** (2026-11-28, Commit `2e8fddc`, gemergt in `main`, iPad-Test bestanden).
  - Inhalt:
    - Layout-Panel im Editor (REQ-UX-015/016). Im Querformat liegt es über der Textspalte, die Vorschau behält ihre Größe (Befund aus dem iPad-Test).
    - gemeinsame Misch-Funktion `resolveLayoutOptions()` für Vorschau und Export (REQ-ENG-013/014, enthält `wordSpacingScale`),
    - Zeilenraster pro Papier (REQ-PAP-006),
    - Markdown-Aufräumer (REQ-MKP-005),
    - Migration `0004` (additiv: `documents.layout jsonb`), auf `gng` angewendet.
  - Tests: `bun run check` 905 Tests, `e2e`, `E2E_FLOW` (35 Tests auf Chromium und WebKit/iPad) und `e2e:ratelimit` grün.
  - Die 4 roten E2E-Tests aus dem nächtlichen Gate-Lauf ließen sich nicht reproduzieren. Wahrscheinlich lag es an der Last durch 8 parallele Worker und einem abgestürzten Dev-Server. [U]
- **ADR-0017 umgesetzt und auf `gng` aktiv (2026-11-28):**
  - **Crypto-Shredding:**
    - `apps/api/src/crypto/`: AES-256-GCM, ein Datenschlüssel pro Konto in `account_keys`, gelöschte Konten in `shredded_accounts`.
    - Proben und Glyphen liegen in `strokes_enc`, Exporte und Datenexporte verschlüsselt in MinIO.
    - Bestandsdaten verschlüsselt `bun run crypto:migrate`. `/readyz` meldet `checks.plaintextRows`.
  - **Inaktive Konten:** neuer Job `account.inactivity` (täglich 04:23), Regeln nach ADR-0017 §3.
  - **Aufräumen:** `cleanup.retention` löscht abgelaufene Magic Links, Einmal-Codes und Sessions sowie alte Einladungen.
  - **Backup:** `keys.json.enc` getrennt vom DB-Dump. Jeder Lauf entfernt die Schlüssel gelöschter Konten auch aus älteren Backups. Der Restore-Test prüft Schlüsselzahl und Stichprobe.
  - **Gate auf `gng`:**
    - Backup, danach Migration `0005` und `crypto:migrate`: alle Bestandsdaten verschlüsselt, 0 Klartextzeilen.
    - Alle Zeilen lassen sich wieder entschlüsseln.
    - Neues Backup mit Schlüsselbund, Restore-Test bestanden.
    - `bun run check` gegen eine Wegwerf-DB: 946 Tests grün.
  - **Achtung:** DB-Tests aus `bun run check` laufen gegen die DB aus der `.env` und löschen dort Testkonten. Immer eine Wegwerf-DB verwenden.
  - **Tests:**
    - gegen eine frisch migrierte Wegwerf-DB: 946 Tests, typecheck und lint grün
    - E2E (Smoke, Abläufe Phase 1 und 4, Admin, Layout, Rate Limit) grün auf Chromium und WebKit, gegen `gng_e2e17`
    - Den WebKit-Test zur Einwilligung in `phase4-flow` hat Platform repariert: Der Test wartete nicht auf den POST, der Fehler lag am Test.
  - **Ungetestet:** Erinnerungsmail über einen echten SMTP-Lauf im Worker-Container. Getestet ist der Versand nur mit einer Mail-Attrappe.
  - **Abweichungen:**
    - Verschlüsselte Downloads werden im Speicher entschlüsselt, nicht gestreamt.
    - Der Cache für Datenschlüssel hält 10 min, ein laufender Prozess kann ein gelöschtes Konto so lange noch lesen.
    - Arbeitsblatt-Objekte (`worksheets/`) sind nicht verschlüsselt.
  - **Neu aufgefallen:** Die E2E-API nutzt den MinIO-Bucket aus der `.env`, also `gng`. Die E2E-Objekte landen damit im Dev-Bucket. Es fehlt ein `E2E_S3_BUCKET`.
- **Phase 3 (Arbeitsblätter): abgeschlossen** (2026-11-28). iPad-Test bestanden, signierter Commit `8a47dac` (fasst die unsignierten Zwischenstände und die UX-Überarbeitung zusammen, gleicher Tree), Merge `6b8a2b1` in `main`.
  - **Entscheidungen:**
    - [ADR-0018](architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md): Analyse im Worker, Sandbox-Container `worksheet-worker`, HEIC wandelt der Browser um, alle Arbeitsblatt-Objekte sind verschlüsselt.
    - `distributeFieldTexts` ist kanonisch in `@gng/markup`.
  - **Umfang:**
    - Upload (PDF und Fotos, 413/415/HEIC, 30 pro Stunde, Kontingent), Quarantäne, Normalisierung
    - Jobs `worksheet.analyze`/`rectify` mit abbrechbaren Threads (60 s je Seite)
    - Feldvorschläge: Vektor- und Rasterpfad, `free` auch digital
    - Seitenbilder als WebP 512/1024/2048
    - Felder-CRUD, Neu-Analyse, Löschen eines genutzten Blatts ergibt 409
    - Arbeitsblatt-Dokumente mit Zusatzseiten, `fieldTexts`/`fieldOptions`
    - Export auf das Original (Anhang einmal, `pageRange`), PDF-Fallback
    - Engine 0.3.0 (Grundlinie auf der Feldunterkante, x-Höhe je Feld, strukturierter Overflow, kleiner schreiben, Feld vergrößern, Text verteilen)
    - UI: Import mit Kamera, 4-Punkt-Entzerrung mit Lupe, Feld-Editor mit Undo/Redo und Snap, Text-Sheet mit Live-Vorschau und Überlauf rot, Verteilen
    - **UX-Überarbeitung nach Rückmeldung des Inhabers:** Modi „Ausfüllen“ (Tipp öffnet Text, Vorheriges/Nächstes, Enter springt weiter, Fortschritt) und „Felder anpassen“; „Bestätigen“ entfernt (Bearbeiten setzt intern `confirmed`, damit „Felder neu erkennen“ es nicht verwirft); Kopfzeile mit „⋯“-Menü; Erstbesuch-Hinweis; Entzerren mit Format „Automatisch“ und „Weitere Optionen“; Upload startet bei einer Datei sofort. Specs 01 §5.5 und 05 §6 nachgezogen. Typecheck, Lint, 172 Web-Tests, E2E `worksheet.spec` 24/24 und `worksheet-flow`/Phase 1/Layout/Smoke 14/14 grün; iPad-Test bestanden.
    - Haupt-Chunk 665 kB (vorher 749 kB)
    - Migration `0006` (additiv), auf `gng`
  - **Tests:**
    - `bun run check` gegen eine Wegwerf-DB: 1148 Tests grün
    - E2E gemockt: `worksheet.spec` 6/6
    - E2E echt (`worksheet-flow`): grün auf Chromium und WebKit/iPad, ebenso Regression Phase 1/4, Admin, Layout und Rate Limit
    - `phase4-flow` auf WebKit einmal rot, beim Wiederholen grün (bekannter Flake bei der Einladungsannahme)
  - **Messung** (Treffer = Typ gleich und IoU ≥ 0,5):

    | Gruppe | Treffer | p95 je Seite unter Linux |
    |---|---|---|
    | echte Blätter (9, CC BY-SA) | 106/107 | 0,38 s |
    | synthetisch digital | 72/72 | |
    | synthetisch Scan | 72/72 | 0,9 s |
    | synthetisch Foto | 72/72 | 1,85 s |

    - FP 0,21 je Seite. RSS etwa 1 GB, `worksheet-worker` ist auf 2 GB begrenzt.
    - Die Werte sind optimistisch: Die Ground-Truth stammt vom selben Team, echte Scans und Fotos fehlen.
  - **Ungetestet:**
    - echte Fotos, Kamera und HEIC in Safari
    - Pencil und Gesten im Feld-Editor
    - Docker-Stack mit `worksheet-worker`
    - `pageRange` gegen einen echten GoodNotes-Export [U]
  - **Bekannte Lücken:**
    - Zeichenrahmen ohne Aufzählung als `free` werden nicht erkannt.
    - Ein Sudoku-Gitter wird `grid_area` statt einzelner Zellen.
    - Die Reihenfolge der Felder lässt sich nur über Knöpfe ändern, nicht per Drag.
- **Auftrag 2026-11-28:**
  - inaktive Konten löschen: pro Person, Erinnerung nach 12 Monaten, Löschung nach weiteren 30 Tagen, Personen aus `ADMIN_EMAILS` ausgenommen,
  - abgelaufene Magic Links, Einmal-Codes, Sessions und alte Einladungen regelmäßig löschen,
  - Crypto-Shredding (REQ-ACC-063) mit einem getrennten Schlüsselbund, der nicht im DB-Dump liegt. Das Backup entfernt die Schlüssel gelöschter Konten auch aus älteren Backups.
  - danach Phase 3 (Arbeitsblätter).
  - Noch offen: Papierfarben (REQ-PAP-004). Zum Vergleich gibt es je ein PDF mit Phase-0- und mit Spec-Farben. Sie werden nur lokal erzeugt, nicht im Repo.
- **Arbeitsweise:** Agenten-Hierarchie mit Hypervisor, Team Leads und Workern, auch parallel in Worktrees. Alles Nötige steht im [Hypervisor-Runbook](process/hypervisor-runbook.md).
- **Absprachen mit dem Inhaber:**
  - Commits nur am Phasen-Gate nach Rückfrage. In Abwesenheit nur unsignierte Commits auf Phasen-Branches, die vor dem Merge signiert neu geschrieben werden.
  - iPad-Test pro Phase.
  - Betrieb nur lokal per Docker, kein Server.

## Was es gibt (Stand Phase 2 + 4; Phase 3 und Betrieb in den letzten Zeilen)
| Bereich | Stand |
|---|---|
| `packages/ink-core` | Schemas (u. a. `ProfileMetrics` in `GlyphLibrary.metrics.profile`), Einheiten, Seeded RNG |
| `packages/markup` | `parse()` inklusive Mathe: Alltagsnotation, `$…$`/`$$…$$`, ```` ```rechnen ````, konservative Kontextregeln, `\`-Escapes. `findMathRegions`, `simpleToTex`, `validateTex` |
| `packages/handwriting-engine` (`ENGINE_VERSION` 0.2.0) | Phase 1 plus Sets `mathe` (v2) und `griechisch` (optional für die Abdeckung). Mathe-Layout mit `mathjax-full` 3.2.1 als Box-Setzer ([ADR-0011](architecture/decisions/ADR-0011-mathjax-als-box-setzer.md)), `loadMathSupport()` lazy, schriftliches Rechnen im Karo, `computeProfileMetrics`/`profileMetricsToParams` |
| `packages/paper` | Phase 1 plus Subpaths `@gng/paper/geometry` (ohne pdf-lib) und `@gng/paper/pdf`, Spec-Farben `PAPER_COLORS_SPEC` vorbereitet, Standard weiter Phase-0-Farben |
| `packages/goodnotes` | Reader/Writer/Validator, Adapter, Kill-Switch, Writer-Profil `gn7-schema24` (eingefroren) |
| `packages/pdf-export` | `renderInkPdf` (Fallback), Subpath `@gng/pdf-export/outline` (ohne pdf-lib) |
| `packages/api-contract` | Verträge Phase 1 + 2 + 4 (Sessions, Mitglieder, Einladungen, Einwilligungen, Datenexport, Löschung, Admin, Händigkeit, Export-Warnungen, `limits.ts`) |
| `apps/api` + `apps/worker` | Phase 1 plus Passkeys, Sessions, frische Authentifizierung, Rollen, Einladungen, Admin, Einwilligungen, Datenexport mit InkML, Kontolöschung mit Karenzzeit, Purge-Jobs, Rate Limits, Kontingente, Security-Header/CSP, `/healthz`, `/readyz`, `/metrics` ([ADR-0014](architecture/decisions/ADR-0014-konten-sicherheit-phase4.md)). Export lädt Mathe vor `layout()`, Profil-Metriken beim `glyphs.build`. Migration `0002` (additiv) |
| `apps/web` | Phase 1 plus Mathe-Hilfe, Snippets, Hervorhebung, Stil-Vorschau, Proben-Sets-Karte, Einstellungen (Passkeys, Sessions, Mitglieder, Einwilligungen, Daten, Admin, Kontingente), `/consent`, `/invitations/$token`, `/privacy` (Entwurf), Händigkeit, Smartphone-Navigation. Haupt-Chunk 749 kB ohne pdf-lib, MathJax-Chunk 1,6 MB lazy |
| `infra/` | Images per Digest gepinnt, gehärtete App-Container, Healthchecks, Caddy-Header/CSP. `bun run backup`, `restore`, `restore:test`, `monitor` ([ADR-0015](architecture/decisions/ADR-0015-lokaler-betrieb-backup-monitoring.md)). CI aktualisiert (nie auf GitHub gelaufen) |
| Tests | `bun run check` grün. `e2e`, `e2e:flow`, `e2e:phase4`, `e2e:ratelimit` grün auf Chromium und WebKit/iPad. Mathe-E2E auch gegen den Produktions-Build (`vite preview`) |
| Phase 3 Arbeitsblätter | `packages/worksheet` (Normalisierung, Rasterung, Entzerrung, Feldvorschläge), Engine 0.3.0 (Feldlayout), Upload/Analyse im Sandbox-Worker, Arbeitsblatt-Modus „Ausfüllen“/„Felder anpassen“, Export auf das Original ([ADR-0018](architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md)) |
| Produktion | `docker-compose.prod.yml` (+ `standalone`, `external-s3`), Caddy-Gateway, Backup-Container, GHCR-Images, SMTP mit TLS, Start-Prüfung, [Deploy-Anleitung](process/deploy.md) ([ADR-0020](architecture/decisions/ADR-0020-produktion-docker-dokploy.md)) |
| Tests (2026-11-28) | `bun run check` 1189 grün; E2E inkl. Arbeitsblatt-Flows grün auf Chromium und WebKit/iPad; CI auf GitHub grün |

## Offene Punkte
- **Englisch (ADR-0027):** Optional: `CONTRIBUTING.md` und `infra/README.md`. Buchstaben wie `é` und `ñ` lassen sich nicht aufnehmen, US Letter gibt es nicht.
- **Handybreite:** Die Profilseite ist bei 390 px in beiden Sprachen etwa 160 px zu breit.
- **Dokumentliste:** Beim Anlegen setzt die Datenbank die Uhrzeit, beim Ändern die API. Gehen die Uhren auseinander, kann die Reihenfolge fast gleichzeitiger Änderungen kippen (einmal im Test `mcp.test.ts` gesehen).
- **Braucht den Inhaber:**
  - Papierfarben entscheiden (REQ-PAP-004).
  - Im laufenden Betrieb bestätigen: Anmelde-Mail über den echten SMTP-Anbieter, Log „sandbox isolation verified“ im `worksheet-worker`, Backup + `restore:test` im Container.
- **Ungetestet im Betrieb:** Let's Encrypt per Caddy (Weg A), externer S3, Backup-Upload zu einem S3-Ziel, Remote-Retention.
- **Noch nicht auf dem Gerät geprüft:**
  - Aus Phase 1: mehrere Seiten in einer Datei, Arbeitsblatt-Anhang mit vielen Seiten, eigenes Thumbnail, Sync (iCloud/Goodnotes Cloud, ADR-0010).
  - Aus Phase 3: echte Kamera-Fotos, HEIC aus der Mediathek, Pencil und Gesten im Feld-Editor, `pageRange` gegen einen echten Goodnotes-Export [U].
- **Papier:** Lineatur-Maße und A5-Ränder sind [U] und an echten Heften nachzumessen. Die PDFs von L1–L3 sind nicht visuell geprüft.
- **Arbeitsblätter:** Zeichenrahmen ohne Aufzählung werden nicht als `free` erkannt; ein Sudoku-Gitter wird `grid_area` statt einzelner Zellen; Feldreihenfolge nur per Knopf, nicht per Drag.
- **Mathe:** REQ-RMP-023 (parametrische Skizzen, SOLL) offen. Profil-Metriken nur mit synthetischen Daten getestet. Hervorhebung bei Zoom und langen Texten auf dem iPad prüfen.
- **Konten und Betrieb:**
  - Die Kontolöschung lässt sich nicht per Mail-Link zurücknehmen.
  - Randfall: Eine Mitglieder-Einladung in ein volles Konto kann bei `OPEN_SIGNUP=false` ein eigenes Konto anlegen.
  - Alarme für 5xx-Rate, Queue-Wartezeit und Zertifikatsablauf fehlen (heute: Healthchecks und `monitor`).
  - Kein externer Pentest und kein 4-Wochen-Test mit Familien (Exit-Kriterien Phase 4).
  - ~~Das MinIO-Image `bitnamilegacy/minio` ist eingefroren (keine Sicherheitsupdates); mittelfristig ersetzen.~~ Erledigt durch RustFS (ADR-0023).
- **Export-UI:** Ein zweiter Klick auf „Export starten“ direkt nach einem fertigen Export liefert kurz 409 `export.not_ready` (UI zeigt noch den alten Status; gefunden bei der RustFS-Probe).
- **Specs 06–11** nennen noch MinIO (historisch/fachlich), bei Gelegenheit auf „S3 (RustFS)“ angleichen.
- **Tests:** `apps/web/.../autosave.test.ts` („debounce fasst schnelle Änderungen zusammen“) ist unter Last ein Flake (Timing 40 ms zu knapp).
- **Erledigt seit Phase 4** (früher hier offen): inaktive Konten und Crypto-Shredding (ADR-0017), Upload-Rate-Regel und `exportWarnings` mit `pageIndex`/`fieldId` (Phase 3), Offsite-Backup (Backup-Container mit S3-Upload, ADR-0020).

## Nächste Phasen (Roadmap `specs/11-roadmap.md`)
**Mittelfristig vorgemerkt (REQ-RMP-056):** Konten ganz entfernen, alles läuft über den Nutzer (`user_id`), siehe [ADR-0022](architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md) „Mittelfristiges Ziel“. Bis dahin neuen Code nicht weiter am Konto ausrichten.

Phasen 0–4 sind abgeschlossen. Phase 5 (Ausblick) ist nicht festgelegt, Kandidaten nur nach eigener Entscheidung mit ADR: weitere Stifttypen, Vorlagen und Stapel-Export, Mitgliedschaft in mehreren Konten.

## Verlauf
- **2026-12-30:** Englische Oberfläche und englische Anleitungen umgesetzt (ADR-0027, Etappe 1, PR #25) und deployt. **Release v0.4.0** (signierter Tag). Danach englische Startseite `/en` und Datenschutzseite `/en/privacy` (Etappe 2, PR #26), deployt, **Release v0.4.1**.
- **2026-12-28:** MCP-Server mit OAuth umgesetzt (ADR-0026, PR #19), vom Inhaber deployt. **Release v0.3.0** (signierter Tag).
- **2026-11-29:**
  - **Release v0.2.0** (signierter Tag auf `e0979c5`, GitHub-Release mit Hinweis auf die RustFS-Migration). Inhaber hat die Produktion nach `deploy.md` vollständig migriert; Befund dabei: `s3-copy` meldete leere Zugangsdaten/fehlenden Einmal-Container nur unklar. Nachgebessert: `s3-copy` prüft Erreichbarkeit und nennt die scheiternde Seite mit Hinweis, `deploy.md` hat einen geprüften Schritt 0 (Zugangsdaten laden) und Prüfungen/Fehlerhilfe in Schritt 3 und 5.
  - Einmal-Code-Login: „Session is not fresh“ beim Anlegen eines Passkeys behoben ([ADR-0021](architecture/decisions/ADR-0021-code-login-passkey-wiederherstellung.md)). Code-Sessions tragen `session.via_login_code` (Migration `0007`, additiv, auf `gng` angewendet). Für better-auth sind sie 10 Minuten frisch (Passkey anlegen), für die App nie (`freshUntil` = null); `/unlink-account` gesperrt. Deutscher Hinweis bei `SESSION_NOT_FRESH` im Passkey-Bereich. `bun run check` grün (1199 Tests). Ungetestet: der Ablauf auf dem iPad (Code einlösen → Passkey anlegen) und das Registrieren im echten Browser (Test prüft nur, dass `generate-register-options` 200 liefert).
  - Branding eingebaut: Zeichen (handgeschriebenes „e“ auf der Heftlinie), Wortmarke in Manrope, Farben Tinte `#2443C9` / Graphit / Papier. `assets/brand/` (SVG-Quellen, Wortmarke als Pfade, PNGs), `bun run brand:render`, Favicon, App-Icons, Manifest, Logo in Seitenleiste und Login. README neu (Header-Bild hell/dunkel), `CONTRIBUTING.md`, GitHub-Beschreibung und Topics. Ungetestet: Homescreen-Icon und Favicon auf dem iPad. Social Preview muss von Hand in den Repo-Settings hochgeladen werden (`assets/brand/og-light.png`).
  - Deploy per Dokploy durch den Inhaber, läuft.
  - Repo für die Veröffentlichung vorbereitet: `SECURITY.md`, README (Betrieb, Projektstatus), Image-Workflow nur für Pushes im eigenen Repo, STATUS aufgeräumt. Scan der gesamten Historie (25 Commits) ohne Befund.
- **2026-11-28:**
  - Produktionsbetrieb ([ADR-0020](architecture/decisions/ADR-0020-produktion-docker-dokploy.md), [Deployment](process/deploy.md)): `docker-compose.prod.yml` (Dokploy) + `docker-compose.standalone.yml` (eigener Server, Let's Encrypt) + optional `docker-compose.external-s3.yml`; Caddy-Gateway; Backup-Container (lokal + optional S3, Remote-Shredding); Images bauen oder aus GHCR (`images.yml`); SMTP mit Auth/TLS; Start-Prüfung in Produktion; fälschungssichere Client-IP (`TRUST_PROXY_HOPS`); Sandbox-Selbsttest (`SANDBOX_REQUIRE_ISOLATION`). Getestet: kompletter Stack lokal inkl. E2E (Chromium + WebKit), Sandbox ohne Netz und Gegentest, Backup/Restore-Test, `check` 1189 grün. Ungetestet: Dokploy, ACME, echter SMTP, externer S3, `images.yml` auf GitHub.
  - Projekt in **Eigenhand** umbenannt (ADR-0019 Punkt 2): GitHub-Repo `eigenhand` (privat), App-Titel, Passkey-Name, Mails, Datenexport, PDF-Producer. Interne Kürzel `@gng/*`, DB `gng` und der lokale Ordner bleiben.
  - [ADR-0019](architecture/decisions/ADR-0019-veroeffentlichung-repo.md): AGB- und Markenrisiko bewertet. Repo privat auf GitHub; vor einer Veröffentlichung neutral umbenennen.
  - Repo für GitHub vorbereitet: README, `LICENSE` (MIT, „Ludo“), `NOTICE`; LAN-IP und lokale Pfade in der gesamten Historie durch Platzhalter ersetzt, alle Commits neu signiert (Commit-IDs in der Doku auf die neuen Hashes umgestellt; ältere Doku-Stände in der Historie nennen noch die alten).
  - Phase 3 abgeschlossen: iPad-Test bestanden, signiert (`8a47dac`) und nach `main` gemergt (`6b8a2b1`). Branch `phase-3/worksheets` gelöscht.
  - Arbeitsblatt-UX überarbeitet (Frontend-Lead): zwei Modi, Ausfüllen zuerst, ohne „Bestätigen“.
  - Phase 3 umgesetzt (Platform, Documents, Engine, Backend, Frontend). Gate-Check und E2E grün, Migration 0006 auf `gng`. Der iPad-Test steht aus.
  - ADR-0017 auf `gng` aktiviert (Backup, `0005`, `crypto:migrate`, Restore-Test).
  - ADR-0017 durch die Backend- und Platform-Leads umgesetzt. Hypervisor-Review von Krypto-Modul und Inaktivitätslogik ohne Befund.
  - „Schrift & Layout“ fertiggestellt: Befund aus dem iPad-Test behoben, Commit `2e8fddc`, Merge nach `main`.
  - Aufgeräumt: Worktrees und Branches von Phase 2 und 4 entfernt.
  - Den Abschnitt „Aktuell“ auf den Stand nach dem iPad-Test gebracht.
  - Den Worktree `feature/document-layout` gefunden. Der Inhaber will ihn fertigstellen. Check und alle E2E-Suites liefen dort grün.
  - ADR-0011, ADR-0014 und ADR-0015 beschlossen. Mailpit bleibt lokal.
  - Backup von `gng`, danach Migration `0004` auf `gng`. Dev-Server aus dem Layout-Worktree für den iPad-Test gestartet.
- **2026-11-27 (9):**
  - iPad-Test des Inhabers: Phase 2 komplett ok, Phase 4 ok bis auf drei Befunde.
  - Befunde behoben:
    - Kontrollsätze: Leiste mit Nummern statt Satztext, Abdeckung zählt Sätze, neue Session wird mit gespeicherten Feldern vorbelegt.
    - Einladungsannahme ist idempotent.
    - Mitglieder sehen keine Owner-Karten und keine „Keine Berechtigung“-Fehler mehr.
  - Auf Wunsch des Inhabers ([ADR-0016](architecture/decisions/ADR-0016-admin-bereich-geschlossene-registrierung.md)):
    - geschlossene Registrierung,
    - Admin-Bereich `/admin` mit Konten, Nutzern und Einladungslinks,
    - Einmal-Code zum Anmelden,
    - Rechtstexte bestätigt jede Person selbst.
  - Migration `0003` (additiv) ist auf `gng` angewendet. `bun run check` ist grün (734 Tests). `e2e:admin`, `e2e:flow` und `e2e:phase4` sind grün gegen eine Wegwerf-DB.
  - Lokaler Test über einen Reverse Proxy mit eigener Domain. In der `.env` müssen dafür `APP_ORIGIN`, `API_ORIGIN` und `PASSKEY_RP_ID` auf diese Domain zeigen und `ADMIN_EMAILS` gesetzt sein. Passkeys funktionieren nicht über eine IP-Adresse.
- **2026-11-27 (8):**
  - Phase 2 und Phase 4 parallel umgesetzt, dazu die offenen Punkte aus Phase 1. Der Inhaber war abwesend, der Hypervisor hat autonom gearbeitet.
  - Wave 0 auf `phase-2-4/base`. Danach Track 2 (Engine-, App-2- und Integrations-Lead) im Worktree `phase-2` und Track 4 (Backend-, Frontend-4- und Platform-4-Lead) im Worktree `phase-4`.
  - Unterwegs gefunden und behoben:
    - Link in der Einladungsmail falsch (`/invite` statt `/invitations`),
    - CSP-`font-src` ohne `data:`,
    - geteilter Rate-Limit-Bucket ohne Client-IP,
    - MathJax im Vite-Dev-Server (`require`),
    - Escape-Absturz durch `\f`,
    - pdf-lib im Web-Bundle,
    - Stilregler „Wortabstand“ ohne Wirkung.
  - Commits nach der Rückkehr des Inhabers signiert neu geschrieben (Trees identisch). Merge in `main` mit signierten Merge-Commits. Der Doku-Konflikt in Spec 01 ist gelöst, beide Abschnitte bleiben erhalten.
  - Check und alle E2E-Suites auf `main` grün. Der iPad-Test steht aus.
- **2026-11-27 (7):**
  - Phase 1 umgesetzt (Wave 0 + 5 Leads).
  - Integration: Contract-Korrekturen (CellKey am letzten `:`), ZIP-Datum-Klemme, APP_ORIGIN mehrfach.
  - E2E grün, **iPad-Test bestanden**.
  - Handover-Doku (Runbook) geschrieben.
- **2026-11-27 (6):**
  - ADR-0010 beschlossen.
  - Phase 1–4 per Agenten-Hierarchie beauftragt.
  - Wave 0 gestartet.
- **2026-11-27 (5):**
  - iPad-Test bestanden.
  - ADR-0010 (Go) vorgeschlagen.
  - Papier randlos und am Blatt ausgerichtet, `paperGeometry()` ergänzt, 26 Tests.
- **2026-11-27 (4):**
  - Lasso2 analysiert: Verschieben = Versatz in Feld 6, Geometrie bleibt.
  - Notes-ID = UUID + 1 mit Übertrag.
  - Reader, Writer, Validator, Papier-PDFs und Tests gebaut. Spike-Dateien erzeugt.
- **2026-11-27 (3):**
  - Pencil-Messung ausgewertet: ~250 Hz mit Coalescing, kein Druck, Neigung vorhanden, `pointerup`-Zeitstempel nicht monoton. Spec 02 angepasst: REQ-SMP-021/022 neu, REQ-SMP-007 gestrichen.
  - Golden Files dekodiert, Recherche 01 §8b ergänzt.
- **2026-11-27 (2):** Phase 0 gestartet: Grundgerüst (Bun-Workspace, `ink-core`, Biome, TS strict) und Pencil-Lab gebaut. Git initialisiert, kein Commit.
- **2026-11-27:**
  - Betrieb nur im engeren Kreis, Repo eventuell Open Source (MIT) → [ADR-0009](architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md).
  - Spec 09 und Roadmap angepasst (Konten nur per Einladung, keine formale DSFA).
  - `CLAUDE.md` und `STATUS.md` angelegt.
- **2026-11-26:**
  - Recherche (Format, Synthese, Erfassung, Arbeitsblätter, Datenschutz).
  - Entscheidung gegen KI ([ADR-0004](architecture/decisions/ADR-0004-keine-ki.md)).
  - Stack beschlossen: Bun/TS, React+Vite, Postgres/Docker. Specs 00–11, Architektur, ADR-0001–0008.
