# Spec 10 – Nichtfunktionale Anforderungen

> **Status:** Entwurf · **Stand:** 2026-12-30 · **Verwandt:** [Architektur](../architecture/overview.md) · [ADR-0001](../architecture/decisions/ADR-0001-bun-typescript.md) · [ADR-0003](../architecture/decisions/ADR-0003-postgres-docker-minio.md) · [ADR-0008](../architecture/decisions/ADR-0008-isomorphe-engine-seed.md) · [Recherche 03 – Erfassung im Browser](../research/03-erfassung-im-browser.md) · [01 UX/UI](01-ux-ui.md) · [04 Render-Engine](04-render-engine.md) · [06 Export](06-export.md) · [07 API](07-api.md) · [09 Konten & Datenschutz](09-konten-und-datenschutz.md)

## 1. Plattform- und Browser-Unterstützung

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-NFR-001 | **Primärziel ist iPadOS Safari ≥ 18.2** mit Apple Pencil (1., 2. Generation, USB-C, Pro). Ab dieser Version gibt es Coalesced und Predicted Pointer Events (Recherche 03). Ältere Versionen funktionieren eingeschränkt: Erfassung ohne Coalesced Events, mit Hinweis. | MUSS | 1 |
| REQ-NFR-002 | Sekundär werden die jeweils letzten zwei Versionen von Safari (macOS), Chrome, Edge und Firefox auf dem Desktop unterstützt: Editor, Export und Verwaltung. Probenerfassung am Desktop nur mit Grafiktablett (`pointerType "pen"`). | MUSS | 1 |
| REQ-NFR-003 | Smartphones (iOS und Android) bekommen eine lesbare Ansicht für Dokumentliste und Export-Download. Die volle Bearbeitung ist dort nicht vorgesehen. | SOLL | 4 |
| REQ-NFR-004 | Die App ist eine installierbare **PWA** (Manifest, Icons, Splash). Ein Offline-Betrieb ist nicht vorgesehen. Die Vorschau läuft aber ohne Server-Roundtrip (isomorphe Engine). | SOLL | 1 |
| REQ-NFR-005 | Die UI ist vollständig auf Deutsch und Englisch nutzbar, umschaltbar vor und nach der Anmeldung. Texte liegen in typisierten i18n-Dateien, fehlende Übersetzungen scheitern im Typecheck ([ADR-0027](../architecture/decisions/ADR-0027-zweisprachigkeit.md)). ~~Englisch kommt später (KANN, Phase 5).~~ | MUSS | 1 |

## 2. Performance-Budgets

Referenz-Hardware:
- **Client:** iPad (10. Gen., A14) mit Safari
- **Server:** 4 vCPU, 8 GB RAM (z. B. Hetzner CPX31), kein GPU

| ID | Messgröße | Budget | Prio | Phase |
|---|---|---|---|---|
| REQ-NFR-010 | Vorschau neu rendern nach Tastendruck, eine A4-Seite mit ca. 1500 Strichen (Engine plus Zeichnen) | **< 100 ms** (p95), Eingabe nie blockiert (Engine im Web Worker) | MUSS | 1 |
| REQ-NFR-011 | Export `.goodnotes` (inkl. Validierung), 10 Seiten | **< 5 s** (p95) im Worker | MUSS | 1 |
| REQ-NFR-012 | Export PDF-Fallback, 10 Seiten | < 5 s (p95) | MUSS | 1 |
| REQ-NFR-013 | Strich-Latenz im Recorder (Pencil bis Pixel) | < 25 ms gefühlt; Predicted Events nur für die Anzeige | MUSS | 1 |
| REQ-NFR-014 | Arbeitsblatt-Analyse, eine Seite (PDF-Vektor oder Foto 12 MP) | < 4 s (p95) | SOLL | 3 |
| REQ-NFR-015 | API-Antwortzeit für CRUD-Endpunkte | < 150 ms (p95) serverseitig | MUSS | 1 |
| REQ-NFR-016 | Initiales JS-Bundle (gzip) | < 300 KB, Editor und Recorder nachgeladen per Code-Splitting | SOLL | 1 |
| REQ-NFR-017 | Largest Contentful Paint auf dem iPad über WLAN | < 2,0 s | SOLL | 4 |
| REQ-NFR-018 | Glyphenbibliothek laden (komprimiert) | < 1,5 MB pro Profil, danach gecacht über ETag | SOLL | 1 |

## 3. Sicherheit

Zielniveau: **OWASP ASVS 4.0, Level 2**, soweit für die Funktionen relevant.

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-NFR-020 | **Authentifizierung und Session** laut [09](09-konten-und-datenschutz.md) §2. Auth-Endpunkte sind rate-limitiert (07 §7). | MUSS | 4 |
| REQ-NFR-021 | **Autorisierung:** Mandantenfilter in allen Repository-Funktionen, zentral in einer Hilfsfunktion `scoped(accountId)`. Jede Route ist durch einen Negativtest auf Fremdzugriff abgedeckt (AK-API-1). | MUSS | 1 |
| REQ-NFR-022 | **Upload-Sandboxing:**<br>– Uploads gehen zuerst in ein Quarantäne-Präfix in MinIO.<br>– Den Typ prüfen Magic Bytes.<br>– **Geparst werden PDFs und Bilder nur im Worker**, nie in der API, in einem eigenen Container ohne Netzwerkzugang außer zu Postgres und MinIO, mit CPU-/RAM-Limits (cgroups), Timeout 60 s pro Seite und ohne Root.<br>– Eingebettetes JavaScript, Formulare und Anhänge in PDFs werden ignoriert und beim Normalisieren entfernt. | MUSS | 3 |
| REQ-NFR-023 | **Content Security Policy:** `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'` (nur falls für Tailwind-Laufzeitstile nötig, sonst ohne), `img-src 'self' blob: data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`. Es gibt keine externen Quellen (Fonts selbst gehostet). | MUSS | 4 |
| REQ-NFR-024 | Weitere Header: `Strict-Transport-Security` (1 Jahr, includeSubDomains), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy` (Kamera nur für Arbeitsblattfotos auf `self`, sonst alles aus), `Cross-Origin-Opener-Policy: same-origin`. | MUSS | 4 |
| REQ-NFR-025 | CSRF-Schutz: `SameSite=Lax`, Origin-Prüfung und Pflicht-Header bei zustandsändernden Requests (07 §2). | MUSS | 4 |
| REQ-NFR-026 | Secrets kommen nur über Umgebungsvariablen oder Docker Secrets, nie ins Repository. Bei jedem CI-Lauf prüft gitleaks auf Secrets. | MUSS | 1 |
| REQ-NFR-027 | Abhängigkeiten: `bun.lock` wird committed. Ein wöchentlicher Audit (`bun audit` oder OSV-Scanner) läuft, Renovate oder Dependabot halten Abhängigkeiten aktuell. Neue Abhängigkeiten werden vorher geprüft (Lizenz, Pflege). | MUSS | 1 |
| REQ-NFR-028 | Container-Images: Basis `oven/bun:<version>-slim` bzw. distroless, mit Non-Root-User und Read-only-Root-Dateisystem, wo möglich. Ein Image-Scan (Trivy) läuft in CI. | SOLL | 4 |
| REQ-NFR-029 | Erzeugte Dateien (`.goodnotes`, PDF) enthalten keine personenbezogenen Metadaten außer dem vom Nutzer gewählten Titel. | MUSS | 1 |

## 4. Verfügbarkeit, Betrieb, Backups

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-NFR-030 | Betrieb über **Docker Compose** auf einem EU-Server:<br>– Caddy (TLS, statisches Frontend, Reverse Proxy)<br>– `api`, `worker`, `postgres`, `minio`<br>Ein `docker compose up` startet eine vollständige Umgebung (auch lokal). | MUSS | 1 (lokal), 4 (Prod) |
| REQ-NFR-031 | Verfügbarkeitsziel **99,5 %** pro Monat, ohne angekündigte Wartungsfenster. Es gibt kein Hochverfügbarkeits-Setup in Phase 4. | SOLL | 4 |
| REQ-NFR-032 | **Backups:**<br>– Postgres täglich (`pg_dump` oder WAL-Archivierung, Ziel RPO ≤ 24 h, mit WAL ≤ 15 min)<br>– MinIO täglich inkrementell<br>Beides verschlüsselt (restic) an einen zweiten EU-Standort, 30 Tage aufbewahrt. | MUSS | 4 |
| REQ-NFR-033 | **Restore-Test** monatlich, automatisiert in eine Staging-Umgebung, mit Prüfung von Zeilenzahlen und Stichproben. Ziel RTO ≤ 4 h. | MUSS | 4 |
| REQ-NFR-034 | Datenbankmigrationen laufen beim Deploy vor dem Start der neuen API-Version. Sie sind rückwärtskompatibel (expand/contract), sodass ein Rollback des Containers möglich ist. | MUSS | 4 |
| REQ-NFR-035 | Fällt der Worker aus, bleibt der Editor bedienbar. Exporte werden in die Queue gestellt, und die UI zeigt „Export dauert länger als üblich“. | SOLL | 4 |
| REQ-NFR-036 | Die Queue wiederholt fehlgeschlagene Jobs (pg-boss `retryLimit` 3, exponentielles Backoff). Gehen Jobs endgültig in eine Dead-Letter-Queue, gibt es einen Alert. | MUSS | 1 |

## 5. Observability

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-NFR-040 | Strukturierte JSON-Logs (z. B. `pino`) mit `requestId`, `accountId` (gehasht), `jobId`, Dauer und Ergebnis. **Keine** Strichdaten, kein Dokumenttext, keine E-Mail-Adressen in den Logs. | MUSS | 1 |
| REQ-NFR-041 | Metriken (Prometheus-Format, `/metrics` nur intern): Request-Latenz pro Route, Job-Dauer und -Fehler pro Typ, **Export-Fallback-Rate** nach Grund, Queue-Länge, Speicher pro Konto. | MUSS | 4 |
| REQ-NFR-042 | Alerts: Fallback-Rate > 5 % über 1 h (Hinweis auf einen Formatbruch nach einem GoodNotes-Update), 5xx-Rate > 1 %, Queue-Wartezeit > 2 min, Backup fehlgeschlagen, Zertifikat läuft ab. | MUSS | 4 |
| REQ-NFR-043 | Client-Fehler (JS-Exceptions) werden an einen eigenen Endpunkt gemeldet, ohne Inhalte. Selbst gehostet, kein externes Sentry o. Ä. ohne AV-Vertrag in der EU. | SOLL | 4 |

## 6. Teststrategie

| ID | Ebene | Werkzeug | Inhalt | Prio | Phase |
|---|---|---|---|---|---|
| REQ-NFR-050 | Unit | `bun test` | `ink-core` (Geometrie, Umrechnung mm ↔ GoodNotes-Einheiten, Seeded RNG), `markup` (Parser-Fälle aus Spec 03), `handwriting-engine` (Layout, Zeilenumbruch, Variation deterministisch), `paper`, `worksheet` (Erkennung auf Fixture-Bildern) | MUSS | 1 |
| REQ-NFR-051 | Golden Files | `bun test` | `.goodnotes`-Strukturvergleich gegen echte Exporte, byte-identische Snapshots bei festem Seed (Spec 06 §5) | MUSS | 1 |
| REQ-NFR-052 | Integration | `bun test` + Test-Postgres + MinIO (Docker) | API-Routen, Mandantentrennung, Jobs Ende-zu-Ende ohne Browser | MUSS | 1 |
| REQ-NFR-053 | E2E | **Playwright** | Kernabläufe: Registrierung (Magic Link per Test-Mailbox), Profil anlegen, Proben schreiben (synthetische Pen-Events), Text eingeben, Export herunterladen; Projekte für **WebKit mit iPad-Viewport** (`devices['iPad (gen 7)']` bzw. aktuelles iPad-Profil) und Desktop-Chromium | MUSS | 1 |
| REQ-NFR-054 | Visuelle Regression | Playwright `toHaveScreenshot` | Vorschau-Seiten mit festem Seed und fester Test-Glyphenbibliothek, wichtige UI-Screens in Light und Dark; Toleranz 0,1 % Pixel | SOLL | 1 |
| REQ-NFR-055 | Gerätetests | manuell, Checkliste | Echtes iPad: Pencil-Erfassung (Abtastrate, Druck, Palm Rejection), Import in GoodNotes (Spec 06 REQ-EXP-073); vor jedem Release und nach jedem GoodNotes-Update | MUSS | 0 |
| REQ-NFR-056 | Performance | `bun test` Benchmarks + Playwright Tracing | Budgets aus §2 als Tests, bei Überschreitung schlägt CI fehl (Engine- und Export-Benchmarks auf der CI-Maschine relativ zur Baseline) | SOLL | 1 |
| REQ-NFR-057 | Barrierefreiheit | `@axe-core/playwright` | Keine Verstöße „serious“ oder „critical“ auf den Hauptscreens (Ziel WCAG 2.2 AA, siehe Spec 01) | SOLL | 4 |

Testdaten: Eine **synthetische Test-Handschrift** (selbst geschriebene Entwickler-Proben mit dokumentierter Einwilligung oder prozedural erzeugte Glyphen) liegt in `packages/handwriting-engine/fixtures/`. Echte Nutzerproben landen nie in Tests.

## 7. CI/CD und Codequalität

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-NFR-060 | CI (z. B. GitHub Actions) bei jedem Push und PR:<br>`bun install --frozen-lockfile` → Typecheck (`tsc --noEmit`, alle Workspaces) → Lint/Format (Biome) → Unit und Golden → Integration (Service-Container) → Build → Playwright → gitleaks und Audit | MUSS | 1 |
| REQ-NFR-061 | TypeScript `strict`, `noUncheckedIndexedAccess`. Kein `any` ohne begründeten Kommentar. | MUSS | 1 |
| REQ-NFR-062 | Versionierte Docker-Images pro Commit auf `main`. Deploy auf Staging automatisch, auf Produktion manuell freigegeben. | SOLL | 4 |
| REQ-NFR-063 | Testabdeckung (Zeilen) ≥ 80 % für `ink-core`, `markup`, `handwriting-engine` und `goodnotes`. Die Apps haben keine harte Grenze. | SOLL | 1 |
| REQ-NFR-064 | Konventionelle Commit-Messages, Changelog pro Release. Neue Architekturentscheidungen bekommen ein ADR in `docs/architecture/decisions/`. | SOLL | 1 |

## 8. Wartbarkeit und Erweiterbarkeit

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-NFR-070 | Die Handschrift-Engine kommt hinter die Schnittstelle `render(blocks, layoutTarget, library, params, seed) → Stroke[]`. Eine spätere ML-Engine (Phase 5) muss sich ohne Änderungen an Export und UI einsetzen lassen. | MUSS | 1 |
| REQ-NFR-071 | Export-Formate kommen hinter die Schnittstelle `Exporter { format; write(doc: InkDocument, assets): Promise<Uint8Array> }`. | MUSS | 1 |
| REQ-NFR-072 | Pakete in `packages/*` hängen nicht von `apps/*` ab. `ink-core` hat keine Laufzeitabhängigkeiten außer zod. `handwriting-engine` und `markup` laufen ohne DOM und ohne Node-/Bun-APIs (isomorph, ADR-0008). | MUSS | 1 |

## 9. Akzeptanzkriterien

1. **AK-NFR-1:** In der CI-Pipeline (REQ-NFR-060) laufen alle Stufen grün durch, und ein absichtlich eingebauter Typfehler bricht den Build ab.
2. **AK-NFR-2:** Der Engine-Benchmark (1500 Striche pro Seite) bleibt auf der Referenz-CI-Maschine unter dem Budget, das aus REQ-NFR-010 abgeleitet ist. Auf dem echten iPad bestätigt ein Playwright-Trace oder eine manuelle Messung die Grenze von < 100 ms.
3. **AK-NFR-3:** Der Export-Benchmark mit 10 Seiten bleibt unter 5 s.
4. **AK-NFR-4:** Ein Upload einer präparierten PDF (JavaScript, unendliche Objektverweise, Zip-Bombe im Stream) bringt weder API noch Worker zum Absturz. Der Job endet mit `failed` und verständlichem Fehler, der Worker bleibt erreichbar.
5. **AK-NFR-5:** `securityheaders.com`-gleichwertige Prüfung (lokal mit Skript) ergibt alle Header aus REQ-NFR-023/024. Die CSP meldet in E2E-Tests keine Verstöße.
6. **AK-NFR-6:** Ein Restore-Test aus dem Backup der Vornacht stellt Staging in ≤ 4 h vollständig wieder her.
7. **AK-NFR-7:** In einem Log-Export eines vollständigen E2E-Laufs findet ein Grep weder Testtext aus Dokumenten noch E-Mail-Adressen.
8. **AK-NFR-8:** Die Playwright-Suite läuft auf WebKit mit iPad-Viewport und auf Chromium mit Desktop-Viewport grün.

## 10. Offene Fragen

- Lässt sich Pencil-Eingabe in Playwright/WebKit realistisch genug simulieren (Pointer-Events mit `pointerType: "pen"` und Druck)? Sonst bleibt die Erfassung ein manueller Gerätetest.
- Läuft die Engine-Vorschau im Web Worker mit OffscreenCanvas, oder zeichnet der Haupt-Thread SVG? Hängt von Messungen in Phase 1 ab.
- Self-hosted Error-Tracking (z. B. GlitchTip) oder nur eigener Endpunkt?
- Wird ein Staging-Server dauerhaft betrieben, oder reicht eine Compose-Umgebung, die bei Bedarf startet?

## 11. Umsetzungsstand Betrieb (Phase 4, lokal per Docker)

> **Stand:** 2026-11-27. Betrieb nur lokal per Docker (Absprache mit dem Inhaber), kein EU-Server. REQ-NFR-030/032 gelten daher mit Abweichung (siehe unten).

| ID | Stand |
|---|---|
| REQ-NFR-023/024 | Umgesetzt in `infra/Caddyfile` für das Frontend (CSP, HSTS, nosniff, Referrer-Policy, Permissions-Policy, COOP/CORP, X-Frame-Options). Die API setzt eigene Header (`apps/api/src/security.ts`). HSTS lokal `max-age=60` (`GNG_HSTS`), damit `localhost` nicht dauerhaft auf HTTPS festgenagelt wird. |
| REQ-NFR-028 | Images per Digest gepinnt (postgres, MinIO, Mailpit, Caddy, bun, nginx); Compose-Härtung der App-Container (read-only, cap_drop ALL, no-new-privileges). Trivy-Scan: offen. |
| REQ-NFR-030 | Lokal: `docker compose` mit Healthchecks für api, worker, web, caddy. Prod-Server entfällt. |
| REQ-NFR-032 | `bun run backup`: pg_dump + MinIO-Spiegel, AES-256-GCM (`BACKUP_PASSPHRASE`), Aufbewahrung `BACKUP_RETENTION_DAYS`. Abweichung: kein restic, kein zweiter Standort; Zielverzeichnis `BACKUP_DIR` (Kopie auf externes Medium manuell). Zeitplan: `infra/schedule.ps1`. |
| REQ-NFR-033 | `bun run restore:test`: Wegwerf-DB und -Bucket, Hash-, Zeilen- und Objektvergleich. Manuell statt monatlich automatisch (Aufgabenplanung möglich). |
| REQ-NFR-041/042 | `/metrics` (Token) vorhanden, über Caddy gesperrt. `bun run monitor` prüft Health, Fallback-Rate im Zeitfenster, Docker-Health, Backup-Alter und schreibt `logs/monitor.log`. Alerts für 5xx-Rate, Queue-Wartezeit, Zertifikat: offen. |
| CI | `.github/workflows/ci.yml`: check, Compose-/Caddy-Validierung, actionlint, E2E-Smoke, wöchentlicher `bun audit`. Nie auf GitHub gelaufen. |

### Betriebsnachträge Backend (2026-11-28)
| ID | Stand |
|---|---|
| REQ-NFR-030 | Migrationen im Container ohne drizzle-kit: `bun apps/api/scripts/migrate.ts` (Journal kompatibel zu `drizzle-kit migrate`, idempotent). `/healthz` = Prozess lebt (Liveness), `/readyz` = Datenbank und Speicher erreichbar, sonst 503 (Readiness). |
| REQ-API-040 | Client-IP für Rate Limits: `TRUST_PROXY_HOPS` (Standard 1) wählt den Eintrag von rechts in `X-Forwarded-For`; ein vom Client mitgeschicktes Präfix ist wirkungslos. Traefik → Caddy → API: 2. |

### Mails (2026-11-29)
Systemmails (Einladung, Bestätigungscode, Anmelde-Link, Löschung beantragt, Inaktivitätshinweis) werden in `apps/api/src/mail/render.ts` gerendert und als `multipart/alternative` (Text + HTML) verschickt. Der Text-Teil sagt dasselbe in Klartext (Links ausgeschrieben, Code als 6 Ziffern am Stück).
- **Aufbau:** Tabellen-Layout (max. 600 px), Inline-Styles, System-Schriftstack (Manrope/Inter nur vorangestellt, nie geladen), „bulletproof“-Button, versteckter Preheader, `lang="de"`. Reines TS, keine Template-Engine.
- **Dunkler Modus:** `color-scheme`-Meta und `<style>`-Block mit `prefers-color-scheme: dark` sowie `[data-ogsc]`/`[data-ogsb]` (Outlook.com); Tinte `#8EA2FF`, Hintergründe `#0C0C0E`/`#16161A`. Clients, die Farben selbst invertieren, dürfen abweichen.
- **Keine externen Bilder, kein Tracking.** Das „e“-Zeichen hängt als CID-Anhang an (`cid:eigenhand-mark`, `cid:eigenhand-mark-dark`, PNG 68×68, als Base64-Konstante in `mail/mark-png.ts`, damit Worker und API ohne Dateipfade auskommen); im dunklen Modus wird die helle Variante aus- und die dunkle eingeblendet.
- **Sicherheit:** Alle eingesetzten Werte werden HTML-escaped; URLs nur `http(s)://` oder `/`-relativ, sonst wird der Versand mit Fehler abgebrochen.
