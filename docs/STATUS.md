# Projektstatus

> **Stand:** 2026-11-27 · Diese Datei wird bei jedem nennenswerten Fortschritt aktualisiert (neueste Einträge oben im Verlauf). **Neue Sitzung? Zuerst diese Datei, dann [Hypervisor-Runbook](process/hypervisor-runbook.md).**

## Aktuell
- **Phase 1 – Kern: abgeschlossen** (2026-11-27). Der iPad-Test des Inhabers ist bestanden: „alles funktioniert und ist verständlich“.
  - Geprüft wurden Login per Magic Link, Onboarding, Recorder mit dem No-Name-Stift, Editor mit Live-Vorschau, Export und Import in GoodNotes.
  - Committet auf `main` (`3bfc4a9`).
- **Phase 0 – Spike: abgeschlossen** ([ADR-0010](architecture/decisions/ADR-0010-phase0-go-nativer-export.md)).
- **In Arbeit (seit 2026-11-27): Phase 2 (Mathe) und Phase 4 (Multi-User & Betrieb) parallel**, dazu die offenen Punkte aus Phase 1. Der Inhaber ist abwesend, der Hypervisor arbeitet autonom.
  - Git: Basis-Branch `phase-2-4/base` (Wave 0: Abhängigkeiten + Verträge), davon die Worktrees `..\gng-wt\phase-2` (Branch `phase-2/math`) und `..\gng-wt\phase-4` (Branch `phase-4/ops`).
  - Commits nur unsigniert auf diesen Branches. Kein Merge in `main` und kein Push ohne Freigabe des Inhabers.
  - Track 4 nutzt die eigene Datenbank `gng_p4`, Track 2 die Datenbank `gng`. ADR-Nummern: Track 2 → 0011–0013, Track 4 → 0014–0019.
  - Den weiteren Verlauf beider Tracks pflegt der Hypervisor im Worktree `phase-4` in dieser Datei.
- **Danach:** Phase 3 (Arbeitsblätter).
- **Arbeitsweise:** Agenten-Hierarchie mit Hypervisor, Team Leads und Workern. Alles Nötige steht im [Hypervisor-Runbook](process/hypervisor-runbook.md).
- **Absprachen mit dem Inhaber:**
  - Commits nur am Phasen-Gate nach Rückfrage.
  - iPad-Test pro Phase.
  - Betrieb nur lokal per Docker, kein Server.

## Was es gibt (Stand Phase 1)
| Bereich | Stand |
|---|---|
| `packages/ink-core` | Schemas, Einheiten, Seeded RNG |
| `packages/markup` | `parse()`: Absätze, Überschriften, Unterstreichen, Listen, Aufgabennummern. `$…$` wird noch als TeX-Text gesetzt |
| `packages/handwriting-engine` (`ENGINE_VERSION` 0.1.0) | `TEMPLATE_SETS`, `normalizeSample`, `buildLibrary`, `computeCoverage`, `createDemoLibrary`, `layout()` → `{doc, warnings, overflow}`; 1.500 Zeichen/A4 in 7–18 ms (Desktop) |
| `packages/paper` | Lineaturen L1–L4, Erwachsene, Karo 5 mm, gepunktet, A4/A5, `paperGeometry()` |
| `packages/goodnotes` | Reader/Writer/Validator, Adapter `inkDocumentToGoodnotes`, Kill-Switch, Writer-Profil `gn7-schema24` (eingefroren) |
| `packages/pdf-export` | `renderInkPdf` (Fallback), `strokeOutlineMm` (gleiche Optik wie die Vorschau) |
| `packages/api-contract` | zod-Schemas aller Endpunkte, `endpoints`-Tabelle, `parseCellKey` |
| `apps/api` + `apps/worker` | Hono, better-auth (Magic Link), Drizzle/Postgres, pg-boss-Jobs (`glyphs.build`, Export), MinIO, Mandantentrennung `inAccount()` |
| `apps/web` | React/Vite/Tailwind/shadcn: Shell, Login, Onboarding, Profile, Recorder, Editor mit Live-Vorschau, Export-Dialog (Teilen/Download) |
| `infra/` | Compose (postgres, minio, mailpit, migrate, api, worker, web, caddy), Dockerfiles, `infra/README.md` (LAN, Zertifikat, APP_ORIGIN) |
| Tests | `bun run check` grün. `bun run e2e:flow` grün auf Chromium + WebKit/iPad (ein bekannter Flake im WebKit-Download-Fallback) |

## Offene Punkte aus Phase 1 (klein, bei Gelegenheit)
- **Recorder/Profil:**
  - Profil-Metriken aus den Kontrollsätzen fehlen (Wortabstand, Drift, Tempo). `meanStrokeWidthMm` ist konstant 0,5.
  - Die Stil-Vorschau mit Beispielsatz im Profil fehlt.
  - Händigkeit fehlt (kein API-Feld).
- **Papier:**
  - Lineatur-Maße und A5-Ränder sind [U] und müssen an echten Heften nachgemessen werden.
  - Die Farben aus REQ-PAP-004 sind vorbereitet, aber nicht aktiv.
  - Die PDFs von L1–L3 sind nicht visuell geprüft.
- **iPad-Test noch offen** (neue Eingabekombinationen, Struktur unverändert): mehrere Seiten in einer Datei, Arbeitsblatt-Anhang mit vielen Seiten, eigenes Thumbnail.
- **Export:**
  - Warnungen und Überlauf landen nur als Zähler im Job-Output (kein Feld im Export-Datensatz).
  - Exporte rendern den aktuellen Dokumentstand, keinen Revisions-Snapshot.
- **Bundle:** Das Web-Bundle ist ca. 1,1 MB groß, weil `@gng/paper` pdf-lib mitzieht. Geometrie und PDF sollten getrennt werden.
- **Tests:** Der WebKit-Download-Fallback im E2E ist ein Flake (`apiRequestContext.get` Timeout).
- **Dev-Umgebung:**
  - Mailpit-UI ist nur auf `127.0.0.1:8025`. Den Magic Link öffnet der Inhaber auf dem iPad, indem er ihn manuell vom PC aufs iPad bringt.
  - Die Freigabe von Mailpit fürs LAN hat die Rechteprüfung abgelehnt und braucht die ausdrückliche Zustimmung des Inhabers.
- Sync (iCloud/Goodnotes Cloud) ist ungetestet (ADR-0010).
- Bitnami-MinIO-Image ist nicht auf eine Version gepinnt. Die CI ist nie gelaufen.

## Nächste Phasen (Roadmap `specs/11-roadmap.md`)
| Phase | Inhalt | Beteiligte Leads |
|---|---|---|
| **2 Mathe** | Mathe-Notation (`3/4`, `2^3`, `sqrt()`), `$LaTeX$` über mathjax-full mit Glyphen aus den Proben, schriftliches Rechnen (```` ```rechnen ````), Vorlagen-Sets „mathe“/„griechisch“ im Recorder, Editor-Hilfe | Engine (Hauptlast), Frontend |
| **3 Arbeitsblätter** | PDF-/Foto-Import, Entzerrung per 4 Punkte, Feldvorschläge (pdfjs-Vektoren, opencv-js), Feld-Editor, Text pro Feld, Layout in Feld-Boxen (Feld-ID an `overflow`), Export auf das Original-Blatt; bisher lehnt die API Arbeitsblatt-Dokumente mit 422 ab | Documents (`packages/worksheet`), Backend (Upload-/Analyse-Jobs), Frontend (Arbeitsblatt-Modus), Engine (Feldlayout) |
| **4 Multi-User & Betrieb** | Konten nur per Einladung (ADR-0009), Rollen owner/member, Passkeys, versionierte Einwilligungen, Datenexport (InkML) und Kontolöschung, Aufbewahrungsjobs, Rate Limits/Kontingente, Security-Header/CSP, Backups + Restore-Test, Monitoring, Datenschutzinfo für Eingeladene | Backend (Hauptlast), Frontend (Einstellungen/Mitglieder), Platform (Backups, Härtung) |

## Verlauf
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
