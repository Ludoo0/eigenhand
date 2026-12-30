# Architektur – Überblick

> **Status:** Beschlossen (Entwurf für Phase 0/1) · **Stand:** 2026-11-26 · **Verwandt:** [ADRs](decisions/), [Specs](../specs/), [Roadmap](../specs/11-roadmap.md)

## 1. Ziel in einem Satz
Getippten oder eingefügten Text, inkl. Mathe, auf leeren, linierten oder karierten Seiten oder auf importierten Arbeitsblättern in die **eigene Handschrift** des Nutzers umsetzen und als **`.goodnotes`-Datei mit nativen, editierbaren Strichen** ausliefern. Multi-User, self-hosted, ohne KI ([ADR-0004](decisions/ADR-0004-keine-ki.md)).

## 2. Leitprinzipien
1. **Ein Zwischenformat:** `InkDocument` mit Seiten, Hintergrund und Strichen, alle Maße in **Millimetern** ([ADR-0007](decisions/ADR-0007-inkdocument-mm.md)). Eingabe, Engine und Exporter sind darüber entkoppelt.
2. **Isomorphe Engine mit Seed:** Dieselbe TS-Engine rendert die Live-Vorschau im Browser und den Export im Worker. Bei gleichem Seed ist das Ergebnis identisch ([ADR-0008](decisions/ADR-0008-isomorphe-engine-seed.md)).
3. **Echte Striche statt ML:** eine Glyphenbibliothek pro Profil aus live geschriebenen Proben ([ADR-0005](decisions/ADR-0005-glyphen-bibliothek.md)).
4. **Nativer Export mit Netz:** Der `.goodnotes`-Writer wird vor der Auslieferung validiert, bei Problemen gibt es automatisch ein PDF ([ADR-0006](decisions/ADR-0006-goodnotes-export-pdf-fallback.md)).
5. **Datensparsam:** Handschriftdaten verlassen den eigenen Server nie. Es gibt keine Drittanbieter-APIs ([Spec 09](../specs/09-konten-und-datenschutz.md)).

## 3. Systemkontext

```
            iPad (Safari/PWA) · Desktop-Browser
                         │  HTTPS
                ┌────────▼─────────┐
                │ Caddy (TLS, statisch apps/web, Reverse Proxy /api) │
                └────────┬─────────┘
          ┌──────────────┼───────────────┐
   ┌──────▼──────┐  ┌────▼─────┐   ┌─────▼──────┐
   │ apps/api    │  │ Postgres │   │ RustFS (S3)│
   │ Bun + Hono  │◄─►│ + pg-boss│◄─►│ PDFs, Bilder,│
   └──────┬──────┘  └────▲─────┘   │ Exporte    │
          │ Jobs          │         └─────▲──────┘
   ┌──────▼──────────────┴───────────────┘
   │ apps/worker (Bun): Export, Arbeitsblatt-Analyse, Thumbnails, Löschjobs
   └──────────────────────────────────────
```

Alles läuft per **Docker Compose** auf einem EU-Server ([ADR-0003](decisions/ADR-0003-postgres-docker-minio.md)).

## 4. Monorepo (Bun Workspaces)

```
eigenhand/
├─ apps/
│  ├─ web/        React 19 + Vite + TS · Tailwind CSS v4 + shadcn/ui · TanStack Router + Query · Zustand (Editor-State)
│  ├─ api/        Bun + Hono · Drizzle ORM · better-auth (Passkey, Magic Link) · zod · OpenAPI aus zod
│  └─ worker/     Bun · pg-boss · nutzt packages/* für Export und Analyse
├─ packages/
│  ├─ ink-core/            Typen + zod-Schemas (InkDocument, Page, Stroke, Point, Glyph), Geometrie (mm, Affine), Seeded PRNG
│  ├─ markup/              Parser: Text → Block-AST (Absatz, Überschrift, Liste, Aufgabe, Mathe inline/Block, schriftl. Rechnen)
│  ├─ handwriting-engine/  Layout (Zeilen, Raster, Felder), Glyph-Auswahl, Variation, Verbindungen, Mathe-Layout (mathjax-full)
│  ├─ paper/               Papiervorlagen als Geometrie (für die Engine) + PDF (pdf-lib, für den Hintergrund)
│  ├─ goodnotes/           .goodnotes-Writer + unabhängiger Reader/Validator (fflate, @bufbuild/protobuf, LZ4/bv41)
│  ├─ pdf-export/          PDF-Fallback: Striche als Vektorpfade (perfect-freehand-Umrisse) auf Hintergrund
│  ├─ worksheet/           PDF-Vektoranalyse (pdfjs-dist), Raster-Analyse (opencv-js), Entzerrung → Feldvorschläge
│  ├─ api-contract/        Geteilte zod-Schemas für Requests/Responses (web ↔ api), typed client (hono/client)
│  └─ config/              tsconfig-, Biome-Basis
├─ infra/                  docker-compose.yml, Caddyfile, Backup-Skripte
├─ fixtures/goodnotes/     Golden Files (echte Exporte) + erwartete Ausgaben
└─ docs/
```

**Abhängigkeitsregeln:**
- `ink-core` ist die Basis ohne Abhängigkeiten.
- `markup` und `paper` hängen nur von `ink-core` ab.
- `handwriting-engine` hängt von `ink-core`, `markup` (AST-Typen) und `paper` (Linienlagen über `paperGeometry`) ab (geändert in Wave 0, 2026-11-27).
- `goodnotes`, `pdf-export` und `worksheet` hängen von `ink-core` und `paper` ab.
- Die Apps hängen von den Paketen ab, nie umgekehrt. Ausnahme: `apps/worker` importiert das Drizzle-Schema aus `apps/api` (`@gng/api/schema`).
- Alle Pakete außer `worksheet`, dem Server-Teil von `goodnotes` und `pdf-export` sind **browser-tauglich**: kein `node:`-Import, keine Bun-APIs.

## 5. Datenfluss

### 5.1 Proben erfassen
```
Recorder (web) ─ Rohpunkte mm ─► POST /sample-sessions/:id/items ─► Postgres (samples)
                                         └─► Normalisierung (api, synchron) ─► glyph_variants (Bibliothek vN)
```
Normalisierung: Grundlinie und x-Höhe aus den Vorlagenlinien, Neigung schätzen, Ein- und Austrittspunkte bestimmen ([Spec 02](../specs/02-handschriftproben.md)).

### 5.2 Text → Vorschau → Export
```
Texteingabe ─► markup.parse() ─► BlockAST
          ─► handwriting-engine.layout(BlockAST, Ziel: Papierraster | Feld-Boxen, GlyphLibrary, Params, seed)
          ─► InkDocument  ── SVG-Vorschau im Browser (live, < 100 ms/Seite)
Export ─► POST /documents/:id/exports ─► pg-boss Job ─► worker:
          Engine erneut (gleicher Seed, gleiche Bibliotheksversion) ─► goodnotes.write() ─► goodnotes.validate()
          ├─ ok   ─► S3 ─► Download-URL (.goodnotes)
          └─ Fehler ─► pdf-export ─► S3 ─► Download-URL (.pdf) + Hinweis
```
Der Server rendert neu, statt dem Client-InkDocument zu vertrauen. Das verhindert manipulierte Eingaben und hält eine einzige Wahrheit. Determinismus garantieren Seed, Engine-Version und Bibliotheksversion.

### 5.3 Arbeitsblatt
```
Upload PDF/Foto ─► S3 ─► worker: (Foto: EXIF, Entzerrung mit Nutzer-Ecken) ─► Seiten-PDF
                          ─► worksheet.suggestFields() ─► fields (vorgeschlagen)
Editor: Felder bestätigen/ändern, Text pro Feld ─► Engine layoutet in Feld-Boxen ─► Export wie 5.2
```

## 6. Querschnittsthemen
| Thema | Lösung |
|---|---|
| Auth | better-auth, Sessions als httpOnly-Cookie, Passkeys und Magic Link ([Spec 09](../specs/09-konten-und-datenschutz.md)) |
| Mandantentrennung | Jede Query wird über `account_id` gescoped (Drizzle-Helper), Tests dafür |
| API-Vertrag | zod-Schemas in `api-contract`, Hono-RPC-Client im Web, OpenAPI generiert ([Spec 07](../specs/07-api.md)) |
| Jobs | pg-boss (Postgres-basiert, kein Redis), Retries, Idempotenz-Keys |
| Dateien | S3 (RustFS) über `Bun.s3`, kurzlebige presigned URLs |
| Versionierung | `engine_version` (semver) und `library_version` am Dokument → reproduzierbare Exporte |
| Observability | strukturierte JSON-Logs (pino-kompatibel), `/healthz`, Metriken optional (Prometheus) |
| Tests | `bun test` (Unit, Golden Files), Playwright (E2E, iPad-Viewport), visuelle Regression der Engine-SVGs ([Spec 10](../specs/10-nichtfunktional.md)) |
| Code-Qualität | Biome (Lint/Format), `tsc --noEmit` strict, CI über GitHub Actions |

## 7. Entscheidungen (ADRs)
| ADR | Titel |
|---|---|
| [0001](decisions/ADR-0001-bun-typescript.md) | Bun + TypeScript, getrennte Frontend- und Backend-Apps im Monorepo |
| [0002](decisions/ADR-0002-react-vite-shadcn.md) | React + Vite + Tailwind + shadcn/ui |
| [0003](decisions/ADR-0003-postgres-docker-minio.md) | Postgres, Docker Compose, MinIO |
| [0004](decisions/ADR-0004-keine-ki.md) | Keine KI-Anbindung |
| [0005](decisions/ADR-0005-glyphen-bibliothek.md) | Glyphen-Bibliothek statt ML-Synthese |
| [0006](decisions/ADR-0006-goodnotes-export-pdf-fallback.md) | Nativer `.goodnotes`-Export mit PDF-Fallback |
| [0007](decisions/ADR-0007-inkdocument-mm.md) | InkDocument in mm als Zwischenformat |
| [0008](decisions/ADR-0008-isomorphe-engine-seed.md) | Isomorphe Engine mit deterministischem Seed |
| [0009](decisions/ADR-0009-betrieb-engerer-kreis-open-source.md) | Betrieb im engeren Kreis, Repository ggf. Open Source |
| [0010](decisions/ADR-0010-phase0-go-nativer-export.md) | Phase 0: Go für nativen `.goodnotes`-Export |
| [0026](decisions/ADR-0026-mcp-server.md) | Eigenhand hat einen MCP-Server |
| [0027](decisions/ADR-0027-zweisprachigkeit.md) | Oberfläche auf Deutsch und Englisch |

## 8. Größte Risiken
1. **`.goodnotes`-Import auf dem iPad** ist unbewiesen → Phase 0 Spike ([Recherche 01](../research/01-goodnotes-dateiformat.md)).
2. **Apple-LZ4-Framing in TS** → im Spike, Fallback unkomprimierte `bv4-`-Blöcke.
3. **Natürlichkeit der Schreibschrift-Übergänge** → Bigramme, Parameter-Tuning, später ML (Phase 5).
4. **pdf.js/OpenCV unter Bun** → Analyse alternativ im Browser.
