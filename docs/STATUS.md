# Projektstatus

> **Stand:** 2026-11-27 · Diese Datei wird bei jedem nennenswerten Fortschritt aktualisiert (neueste Einträge oben im Verlauf). **Neue Sitzung? Zuerst diese Datei, dann [Hypervisor-Runbook](process/hypervisor-runbook.md).**

## Aktuell
- **Phase 2 (Mathe) und Phase 4 (Multi-User & Betrieb): umgesetzt und in `main` gemergt** (2026-11-27, Merge `9519297`, alle Commits signiert).
  - Beide liefen parallel in eigenen Worktrees, mit Wave 0 (Abhängigkeiten und Verträge) davor.
  - Auf `main` ist `bun run check` grün: 717 Tests, ein bekannter Flake (siehe unten).
  - E2E auf `main` grün (Chromium und WebKit/iPad): Smoke und Mathe, Ablauf Phase 1, Ablauf Phase 4 (Einladung, Mitglied, Datenexport, Löschung), Passkey (nur Chromium mit virtuellem Authenticator), Header, Rate Limit.
  - **Der iPad-Test des Inhabers steht aus.** Danach gelten die Phasen als abgeschlossen.
  - **ADR-0011, ADR-0014 und ADR-0015** hat der Hypervisor in der Abwesenheit des Inhabers getroffen. Sie stehen auf „Vorgeschlagen“ und warten auf die Freigabe.
- **Phase 1 – Kern: abgeschlossen** (`3bfc4a9`, iPad-Test bestanden). **Phase 0 – Spike: abgeschlossen** ([ADR-0010](architecture/decisions/ADR-0010-phase0-go-nativer-export.md)).
- **Nächstes:**
  - iPad-Test für Phase 2 und 4,
  - Entscheidung über die Papierfarben (REQ-PAP-004),
  - Durchsicht der Datenschutzinfo (`/privacy`, Entwurf),
  - danach Phase 3 (Arbeitsblätter).
- **Worktrees** `..\gng-wt\phase-2` und `…\phase-4` sowie die Branches `phase-2-4/base`, `phase-2/math` und `phase-4/ops` bestehen noch. Sie werden nach dem iPad-Test aufgeräumt. Die Test-DB `gng_p4` (Bucket `gng-p4`) kann dann ebenfalls weg.
- **Arbeitsweise:** Agenten-Hierarchie mit Hypervisor, Team Leads und Workern, auch parallel in Worktrees. Alles Nötige steht im [Hypervisor-Runbook](process/hypervisor-runbook.md).
- **Absprachen mit dem Inhaber:**
  - Commits nur am Phasen-Gate nach Rückfrage. In Abwesenheit nur unsignierte Commits auf Phasen-Branches, die vor dem Merge signiert neu geschrieben werden.
  - iPad-Test pro Phase.
  - Betrieb nur lokal per Docker, kein Server.

## Was es gibt (Stand Phase 2 + 4)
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

## Offene Punkte
- **Braucht den Inhaber:**
  - iPad-Test von Phase 2 und 4: Mathe mit dem Stift aufnehmen, Formeln und schriftliches Rechnen exportieren, Passkey mit Face ID oder Touch ID, Einladung, Datenexport, Löschung.
  - ADRs 0011, 0014 und 0015 freigeben.
  - Datenschutzinfo lesen.
  - Papierfarben entscheiden.
  - Mailpit-LAN-Freigabe entscheiden (bleibt bis dahin aus).
- **Noch nicht auf dem Gerät geprüft (aus Phase 1):** mehrere Seiten in einer Datei, ein Arbeitsblatt-Anhang mit vielen Seiten, eigenes Thumbnail. Sync (iCloud/Goodnotes Cloud) ist ungetestet (ADR-0010).
- **Papier:** Die Lineatur-Maße und A5-Ränder sind [U] und an echten Heften nachzumessen. Die PDFs von L1–L3 sind nicht visuell geprüft.
- **Mathe:**
  - REQ-RMP-023 (parametrische Skizzen, SOLL) ist offen.
  - Die Profil-Metriken sind nur mit synthetischen Daten getestet.
  - Ob die Hervorhebungsschicht bei Zoom und langen Texten sauber sitzt, muss das iPad zeigen.
  - Ein eigener Parameter `wordSpacingScale` in der Engine wäre sauberer: Die Vorschau nutzt die x-Höhe der Bibliothek, die Engine die der Zeile.
- **Konten und Betrieb:**
  - Die Löschung lässt sich noch nicht per Mail-Link zurücknehmen.
  - Inaktive Konten werden noch nicht nach 12 Monaten gelöscht, Crypto-Shredding (REQ-ACC-063) fehlt.
  - Die Upload-Rate-Regel kommt erst mit Phase 3.
  - Randfall: Eine Mitglieder-Einladung in ein volles Konto kann bei `OPEN_SIGNUP=false` ein eigenes Konto anlegen.
  - Alarme für 5xx-Rate, Queue-Wartezeit und Zertifikat fehlen, ebenso ein Offsite-Backup (Kopie von Hand).
  - Kein externer Pentest und kein 4-Wochen-Test mit Familien (Exit-Kriterien Phase 4).
  - `exportWarnings` mit `pageIndex` werden noch nicht gespeichert.
- **Erste `infra:up`** nach dem Image-Pinning erstellt postgres, minio und mailpit neu. Die Volumes bleiben erhalten.
- **Tests:** `apps/web/.../autosave.test.ts` („debounce fasst schnelle Änderungen zusammen“) ist unter Last ein Flake, etwa 1 von 5 vollen Läufen. Der Test ist unverändert seit Phase 1, sein Timing ist zu knapp (40 ms).
- **DB `gng`:** Sie hat die Migration `0002` aus Track 4 schon vor dem Merge bekommen (additiv, Daten geprüft, Hash identisch). Siehe Runbook-Fallstrick.

## Nächste Phasen (Roadmap `specs/11-roadmap.md`)
| Phase | Inhalt | Beteiligte Leads |
|---|---|---|
| **3 Arbeitsblätter** | PDF-/Foto-Import, Entzerrung per 4 Punkte, Feldvorschläge (pdfjs-Vektoren, opencv-js), Feld-Editor, Text pro Feld, Layout in Feld-Boxen (Feld-ID an `overflow`), Export auf das Original-Blatt; bisher lehnt die API Arbeitsblatt-Dokumente mit 422 ab | Documents (`packages/worksheet`), Backend (Upload-/Analyse-Jobs), Frontend (Arbeitsblatt-Modus), Engine (Feldlayout) |

## Verlauf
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
