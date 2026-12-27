# Spec 08 – Datenmodell

> **Status:** Entwurf · **Stand:** 2026-11-29 (Migration 0009: Code-Spalten an `invitations`, [ADR-0024](../architecture/decisions/ADR-0024-einladung-ohne-anmeldung.md); zuvor Migration 0008: ein Nutzer, ein Konto, [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md); zuvor Migration 0007: `session.via_login_code`) · **Verwandt:** [ADR-0003](../architecture/decisions/ADR-0003-postgres-docker-minio.md) · [ADR-0007](../architecture/decisions/ADR-0007-inkdocument-mm.md) · [ADR-0008](../architecture/decisions/ADR-0008-isomorphe-engine-seed.md) · [02 Handschriftproben](02-handschriftproben.md) · [04 Render-Engine](04-render-engine.md) · [07 API](07-api.md) · [09 Konten & Datenschutz](09-konten-und-datenschutz.md)

## 1. Grundsätze

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-DAT-001 | Als Datenbank dient PostgreSQL ≥ 16. Das Schema wird mit **Drizzle ORM** in `apps/api/src/db/schema.ts` definiert, Migrationen erzeugt `drizzle-kit`. Sie liegen versioniert im Repository. Die Datenbank wird nie per Hand geändert. | MUSS | 1 |
| REQ-DAT-002 | Primärschlüssel sind `uuid` (UUIDv7, in der App erzeugt). Zeitstempel sind `timestamptz` in UTC. Jede Tabelle hat `created_at`, veränderliche Tabellen zusätzlich `updated_at`. | MUSS | 1 |
| REQ-DAT-003 | **Alle Längen in Millimetern** (`double precision` bzw. JSON-`number`), Ursprung oben links auf der Seite, y wächst nach unten. Umgerechnet wird nur an den Rändern: beim Export (Spec 06) und bei der Bildschirmanzeige. | MUSS | 0 |
| REQ-DAT-004 | Große Binärdaten (Arbeitsblätter, Seitenraster, Exporte) liegen in **MinIO** und werden über `Bun.s3` angesprochen. Die Datenbank speichert nur `storage_key`, `size`, `sha256` und `mime`. | MUSS | 1 |
| REQ-DAT-005 | Strichdaten (Proben, Glyphen) liegen als `jsonb`. Für umfangreiche Daten ist später ein kompaktes Binärformat möglich (Phase 5). | MUSS | 1 |
| REQ-DAT-006 | Jede fachliche Tabelle trägt `account_id`, auch wenn sie es über Relationen ableiten könnte. Das macht Mandantenfilter und Löschungen einfach. | MUSS | 1 |
| REQ-DAT-007 | Gelöscht wird hart. Eine Ausnahme ist `accounts.deletion_requested_at` für die Karenzzeit (siehe 09). Fremdschlüssel innerhalb eines Kontos verwenden `ON DELETE CASCADE`. | MUSS | 1 |

## 2. Tabellen

Die Tabellen `user`, `session`, `account` (OAuth-Konten), `verification` und `passkey` gehören **better-auth**. Sie werden unverändert übernommen und hier nicht wiederholt. Die fachliche Tabelle für Mandanten heißt `accounts` und ist von der better-auth-Tabelle `account` zu unterscheiden. In Drizzle heißen sie `authAccount` und `tenantAccount`.

### 2.1 Mandanten (ein Nutzer, ein Konto)

Seit [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md) gehört zu jedem Nutzer genau ein Konto; es ist ein interner Datencontainer. Mittelfristig soll `accounts` wegfallen.

**accounts** – das Konto eines Nutzers
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| name | text | intern („Konto von …“), nicht mehr in Vertrag und UI |
| owner_user_id | text FK → user.id | Kontoinhaber |
| locale | text | `de-DE` |
| quota_profiles | int | Standard 10 |
| quota_storage_bytes | bigint | Standard 2 GB |
| deletion_requested_at | timestamptz null | Karenzzeit läuft |
| created_at / updated_at | timestamptz | |

**account_members**
| Spalte | Typ | Hinweis |
|---|---|---|
| account_id | uuid FK | PK (account_id, user_id) |
| user_id | text FK → user.id | **unique** (`account_members_user_id_uq`, Migration 0008): ein Nutzer, ein Konto |
| role | text enum `owner \| member` | immer `owner`, wird nicht mehr ausgewertet |
| created_at | timestamptz | |

**invitations** (seit [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md) nur Admin-Einladungen für neue Nutzer, `kind = account`, `account_id` null)
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| account_id | uuid FK | |
| email | citext | |
| token_hash | text | SHA-256 des Tokens, das Token selbst wird nie gespeichert |
| role | text | `member` (Altlast, ungenutzt) |
| expires_at | timestamptz | 7 Tage |
| accepted_at | timestamptz null | |
| email_code_hash | text null | HMAC-SHA256 des 6-stelligen Bestätigungscodes (ADR-0024), nie der Klartext |
| email_code_email | text null | Adresse (lower-case), für die der Code gilt |
| email_code_expires_at | timestamptz null | 10 Minuten |
| email_code_attempts | integer | Fehlversuche, Standard 0; ab 5 ist der Code verbraucht |

Index: `(account_id)`, unique `(token_hash)`.

**consents**
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| account_id | uuid FK | |
| profile_id | uuid FK null | Einwilligung pro Profil (z. B. Probenspeicherung für ein Kind) |
| kind | text enum `terms \| privacy \| handwriting_storage \| research_use` | `research_use` erst in Phase 5 |
| version | text | Version des Einwilligungstextes |
| granted | boolean | |
| granted_by_user_id | text FK | |
| created_at | timestamptz | Nur anhängen, Widerruf = neuer Datensatz mit `granted=false` |

Index: `(account_id, kind, created_at desc)`.

### 2.2 Profile, Proben, Glyphen

**profiles** – eine Handschrift (z. B. ein Kind)
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| account_id | uuid FK | |
| display_name | text | max. 60 Zeichen |
| grade_level | smallint null | 1–13, steuert die Standard-Lineatur |
| default_paper | jsonb | `PaperSpec` |
| render_params | jsonb | `{ neatness: 0..1, sizeScale, slantDeg, spacingScale, fatigue: 0..1 }` |
| active_library_id | uuid FK null → glyph_libraries.id | |
| created_at / updated_at | timestamptz | |

Index: `(account_id)`.

**sample_sessions**
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| account_id, profile_id | uuid FK | |
| template_key | text | z. B. `basis-v1`, `mathe-v1`, `verbindungen-v1`, `kontrollsaetze-v1` |
| template_version | int | |
| status | text enum `open \| completed \| abandoned` | |
| device_info | jsonb | User-Agent, gemessene Abtastrate, Druck verfügbar? |
| created_at / completed_at | timestamptz | |

**sample_cells** – ein beschriebenes Feld der Vorlage
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| session_id | uuid FK | unique `(session_id, cell_key)` |
| account_id | uuid FK | |
| cell_key | text | z. B. `char:ä#2`, `pair:sch#1`, `sentence:3` |
| label | text | Soll-Zeichen bzw. Soll-Text |
| guide | jsonb | Feldgeometrie in mm (Grundlinie, x-Höhe, Box) |
| strokes | jsonb | `Stroke[]` (Rohdaten, siehe §3) |
| quality | jsonb | Ergebnis der Qualitätsprüfung (Spec 02) |
| updated_at | timestamptz | |

**glyph_libraries** – unveränderliche, versionierte Bibliothek pro Profil
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| account_id, profile_id | uuid FK | unique `(profile_id, version)` |
| version | int | fortlaufend 1, 2, 3 … |
| engine_version | text | Version von `handwriting-engine`, mit der normalisiert wurde |
| source_session_ids | uuid[] | Herkunft |
| metrics | jsonb | `GlyphMetrics` (x-Höhe, Ober- und Unterlänge, mittlere Neigung, Strichbreite) |
| content_hash | text | Hash über alle Varianten, zugleich der ETag |
| created_at | timestamptz | |

**glyphs**
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| library_id | uuid FK | unique `(library_id, key)` |
| account_id | uuid FK | |
| key | text | Zeichen (`a`, `ä`, `ß`, `+`, `√`) oder Verbindung (`sch`, `en`) |
| kind | text enum `char \| ligature \| math_symbol` | |

**glyph_variants**
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| glyph_id | uuid FK | |
| account_id | uuid FK | |
| source_cell_id | uuid FK null → sample_cells.id | Rückverfolgbarkeit, bei Probenlöschung `SET NULL` |
| strokes | jsonb | normalisiert (Grundlinie y=0, x-Höhe = 1 Einheit, Neigung entfernt) |
| advance | double precision | Vorschub in x-Höhen-Einheiten |
| entry / exit | jsonb null | Anschlusspunkte für Verbindungen |
| bbox | jsonb | |
| enabled | boolean | Nutzer kann misslungene Varianten deaktivieren |

Indizes: `(glyph_id) WHERE enabled`, `(account_id)`.

**Versionierung der Glyphenbibliothek (REQ-DAT-020, MUSS, Phase 1):**
- Eine Bibliothek ist nach dem Bau **unveränderlich**. Jede neue Probe, jede Nachnormalisierung und jede neue `engine_version` erzeugt eine neue Version.
- Ausnahme ist das Flag `enabled` an Varianten. Seine Änderung aktualisiert `content_hash` und damit den ETag.
- `profiles.active_library_id` zeigt auf die aktive Version.
- Dokumente speichern die `library_id`, mit der sie zuletzt gerendert wurden. So bleibt ein exportiertes Dokument mit derselben Bibliothek und demselben Seed reproduzierbar.
- Alte Versionen ohne Referenz werden nach 90 Tagen aufgeräumt, die letzten 3 Versionen bleiben immer.

### 2.3 Dokumente, Seiten, Arbeitsblätter

**documents**
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| account_id, profile_id | uuid FK | |
| title | text | |
| source | text | Markup-Quelltext (Spec 03) |
| field_texts | jsonb | `{ [fieldId]: string }` für den Arbeitsblatt-Modus |
| field_options | jsonb | `{ [fieldId]: { xHeightMm } }`, Standard `{}` (Migration 0006) |
| seed | int | deterministische Variation |
| pen | jsonb | `PenSpec` (`color` hex, `width` `fine \| medium \| bold`) |
| library_id | uuid FK null | zuletzt verwendete Bibliotheksversion |
| revision | int | Optimistic Locking |
| created_at / updated_at | timestamptz | |

Index: `(account_id, profile_id, updated_at desc)`.

**pages**
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| document_id | uuid FK | |
| account_id | uuid FK | |
| position | int | unique `(document_id, position)` deferrable |
| format | jsonb | `{ size: "A4" \| "A5", orientation: "portrait" \| "landscape", widthMm, heightMm }` |
| background | jsonb | `{ kind: "paper", paper: PaperSpec }` oder `{ kind: "worksheet", worksheetId, pageIndex }` |

**worksheets**
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| account_id | uuid FK | |
| original_name | text | |
| mime | text | |
| storage_key | text | Original in MinIO |
| normalized_pdf_key | text null | entzerrtes oder normalisiertes PDF |
| sha256 | text | |
| size_bytes | bigint | |
| page_count | int | |
| pages_meta | jsonb | pro Seite `{ widthMm, heightMm, rasterKey, hasVectorLines, snap?, isPhoto?, photoKey?, suggestedCorners?, rectified? }` (intern: `rasterKey`, `photoKey`, `rectified`) |
| analysis_status | text enum `pending \| running \| done \| failed` | |
| analysis_error | text null | kurze deutsche Meldung bei `failed` (Migration 0006) |
| created_at | timestamptz | |

**worksheet_fields**
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| worksheet_id | uuid FK | |
| account_id | uuid FK | |
| page_index | int | |
| kind | text enum `line \| box \| gap \| grid_area \| free` | |
| rect | jsonb | `{ x, y, w, h }` in mm |
| line_pitch_mm | double precision null | erkannter Zeilenabstand |
| source | text enum `detected \| manual` | |
| status | text enum `suggested \| confirmed \| rejected` | |
| confidence | real null | bei `detected` |
| order_index | int | Lesereihenfolge |

Index: `(worksheet_id, page_index, order_index)`.

**Abbildung der Erkennung (Spec 05 §5):** `FieldSuggestion.kind` `line` → `line` (Unterstrich-Folge < 60 mm im Fließtext → `gap`), `box` → `box`, `area` → `grid_area` (mit erkanntem Raster) oder `free`; `source vector|raster` → `detected`. Siehe Tabelle in Spec 05 §5.

**Vertrag/DB-Konsistenz (Phase 3, Wave 0):** `PageMeta.rasterKey` ist intern und erscheint nicht im API (`WorksheetPageMeta` = `widthMm`, `heightMm`, `hasVectorLines`, optional `snap`). `snap` (Einrastkandidaten in mm) liegt additiv in `pages_meta` (jsonb, keine Migration). Neu am Dokument (additive Migration, **Backend**): `documents.field_options jsonb not null default '{}'` (`{ [fieldId]: { xHeightMm } }`). `usedByDocuments` im Worksheet wird per Abfrage über `pages.background->>'worksheetId'` berechnet.

### 2.4 Exporte, Jobs, Audit

**exports**
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| account_id, document_id | uuid FK | |
| requested_format | text enum `goodnotes \| pdf` | |
| format | text null | tatsächlich erzeugtes Format |
| fallback_reason | text null | z. B. `validation_failed:missing_attachment_event`, `export_disabled` |
| writer_profile | text null | z. B. `gn7-schema24` |
| library_id | uuid FK | |
| seed | int | |
| storage_key | text null | |
| size_bytes | bigint null | |
| status | text enum `queued \| running \| ready \| failed \| expired` | |
| job_id | uuid null | pg-boss-Job |
| expires_at | timestamptz | 7 Tage (Spec 06) |
| created_at | timestamptz | |

Index: `(account_id, created_at desc)`, `(expires_at) WHERE status='ready'`.

**Jobs:** **pg-boss** verwaltet sein eigenes Schema `pgboss` (unverändert). Die API liefert `Job`-Objekte (Spec 07) aus `pgboss.job` plus der Zuordnungstabelle **job_refs** (`job_id uuid PK, account_id uuid, kind text, subject_type text, subject_id uuid`), damit Mandanten nur ihre eigenen Jobs sehen.

**audit_log**
| Spalte | Typ | Hinweis |
|---|---|---|
| id | bigserial PK | |
| account_id | uuid null | |
| actor_user_id | text null | |
| action | text | z. B. `profile.delete`, `consent.revoke`, `account.export`, `member.invite` |
| subject_type / subject_id | text / uuid null | |
| meta | jsonb | **keine** Strich- oder Inhaltsdaten |
| ip_hash | text null | gesalzener Hash |
| created_at | timestamptz | |

Index: `(account_id, created_at desc)`. Aufbewahrung siehe 09.

### 2.5 Relationen (Überblick)

```
accounts 1─n account_members n─1 user
accounts 1─n profiles 1─n sample_sessions 1─n sample_cells
profiles 1─n glyph_libraries 1─n glyphs 1─n glyph_variants ─(0..1)→ sample_cells
profiles 1─n documents 1─n pages ─(0..1)→ worksheets 1─n worksheet_fields
documents 1─n exports
accounts 1─n consents | invitations | audit_log | job_refs
```

## 3. Austauschformate (`packages/ink-core`)

Alle Typen werden **mit zod definiert** und per `z.infer` zu TS-Typen. Dieselben Schemas validieren API-Eingaben, Datenbankinhalte (beim Lesen in Tests) und Worker-Eingaben.

```ts
// packages/ink-core/src/schema.ts
import { z } from "zod";

/** Ein Abtastpunkt. x/y in mm relativ zum Bezugssystem (Seite bzw. Probenfeld). */
export const Point = z.object({
  x: z.number(),                                   // mm
  y: z.number(),                                   // mm, nach unten wachsend
  t: z.number().nonnegative(),                     // ms seit Strichbeginn
  p: z.number().min(0).max(1).optional(),          // Druck (PointerEvent.pressure)
  tiltX: z.number().min(-90).max(90).optional(),   // Grad
  tiltY: z.number().min(-90).max(90).optional(),
});
export type Point = z.infer<typeof Point>;

export const Stroke = z.object({
  id: z.string().uuid().optional(),
  points: z.array(Point).min(1).max(5000),
  /** Nominale Breite in mm (Export: eine Breite pro Strich, Spec 06). */
  widthMm: z.number().positive().max(5).optional(),
  color: z.string().regex(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i).optional(),
});
export type Stroke = z.infer<typeof Stroke>;

export const PaperSpec = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("blank") }),
  z.object({ kind: z.literal("ruled"), lineatur: z.enum(["L1", "L2", "L3", "L4", "adult"]), marginMm: z.number().default(0) }), // 0 = keine Randlinie
  z.object({ kind: z.literal("squared"), cellMm: z.number().default(5), marginMm: z.number().default(0) }), // 0 = randlos wie GoodNotes
  z.object({ kind: z.literal("dotted"), pitchMm: z.number().default(5) }),
]);

export const PageBackground = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("paper"), paper: PaperSpec }),
  z.object({ kind: z.literal("worksheet"), worksheetId: z.string().uuid(), pageIndex: z.number().int().nonnegative() }),
]);

export const Page = z.object({
  id: z.string().uuid(),
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  background: PageBackground,
  strokes: z.array(Stroke),
});

/** Zwischenformat zwischen Engine und Export (ADR-0007). */
export const InkDocument = z.object({
  formatVersion: z.literal(1),
  id: z.string().uuid(),
  title: z.string(),
  pages: z.array(Page).min(1).max(200),
  pen: z.object({ color: z.string(), widthMm: z.number() }),
  provenance: z.object({
    engineVersion: z.string(),
    libraryId: z.string().uuid(),
    seed: z.number().int(),
    generatedAt: z.string().datetime(),
  }),
});
export type InkDocument = z.infer<typeof InkDocument>;

/** Glyphen: normalisiert, Einheit = x-Höhe, Grundlinie y = 0, y nach unten. */
export const GlyphVariant = z.object({
  id: z.string().uuid(),
  strokes: z.array(Stroke),
  advance: z.number().positive(),
  entry: z.object({ x: z.number(), y: z.number() }).nullable(),
  exit: z.object({ x: z.number(), y: z.number() }).nullable(),
  bbox: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
});

export const Glyph = z.object({
  key: z.string().min(1).max(8),
  kind: z.enum(["char", "ligature", "math_symbol"]),
  variants: z.array(GlyphVariant).min(1),
});

export const GlyphLibrary = z.object({
  id: z.string().uuid(),
  profileId: z.string().uuid(),
  version: z.number().int().positive(),
  engineVersion: z.string(),
  contentHash: z.string(),
  metrics: z.object({
    xHeightMm: z.number(), ascenderRatio: z.number(), descenderRatio: z.number(),
    meanSlantDeg: z.number(), meanStrokeWidthMm: z.number(),
  }),
  glyphs: z.array(Glyph),
});
```

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-DAT-030 | `InkDocument.formatVersion` wird bei inkompatiblen Änderungen erhöht. Der Worker lehnt unbekannte Versionen mit klarer Meldung ab. | MUSS | 1 |
| REQ-DAT-031 | Zahlen in Strichdaten werden beim Speichern auf **0,01 mm** bzw. **1 ms** gerundet, um Speicher zu sparen. | SOLL | 1 |
| REQ-DAT-032 | Zum Export für Betroffene (Art. 20) werden Proben zusätzlich als **InkML** ausgegeben (Spec 09). | SOLL | 4 |

## 4. Akzeptanzkriterien

1. **AK-DAT-1:** `drizzle-kit generate` erzeugt aus dem Schema Migrationen. `drizzle-kit migrate` läuft auf leerer Postgres-16-Datenbank fehlerfrei durch (CI).
2. **AK-DAT-2:** Für jedes zod-Schema in `ink-core` gibt es Roundtrip-Tests: gültige Beispiele werden akzeptiert, definierte ungültige abgelehnt.
3. **AK-DAT-3:** Wird ein Konto gelöscht, bleibt in keiner fachlichen Tabelle eine Zeile mit dessen `account_id`. In MinIO bleibt kein Objekt unter dem Präfix des Kontos (Integrationstest).
4. **AK-DAT-4:** Neue Proben erzeugen eine neue `glyph_libraries`-Version. Ein bestehendes Dokument mit alter `library_id` und gleichem Seed rendert danach identisch wie vorher.
5. **AK-DAT-5:** Abfragen der Dokumentliste (25 Einträge) nutzen den Index `(account_id, profile_id, updated_at desc)`. `EXPLAIN` zeigt keinen Seq Scan bei 100 000 Dokumenten.
6. **AK-DAT-6:** Eine Probensitzung mit allen Basis-Feldern (ca. 400 Felder) braucht ≤ 5 MB in `sample_cells`.

## 5. Offene Fragen

- Strichdaten langfristig als `jsonb` oder als kompaktes Binärformat (`bytea`, Delta- und Varint-kodiert)? Entscheidung nach Messung in Phase 1.
- Sollen Glyphenvarianten mit `account_id` verschlüsselt auf Anwendungsebene gespeichert werden (zusätzlich zur Verschlüsselung at rest)? Siehe 09.
- Gemeinsames Bearbeiten durch zwei Elternteile: Reicht Optimistic Locking, oder braucht es später CRDT bzw. Merging?
- Brauchen wir `pages` als eigene Tabelle, oder reicht ein `jsonb` im Dokument? Die eigene Tabelle erleichtert Arbeitsblatt-Bezüge und Sortierung.

## Abweichungen Umsetzung Phase 1 (2026-11-27)

- `documents` hat kein `engine_version`/`library_version`; beides ergibt sich aus `library_id` (Bibliothek trägt `version` und `engine_version`). `exports.writer_profile` enthält `engine:<v>;gn-schema:<n>`.
- Kein `theme`-Feld für Nutzer (`/me` liefert `system`).
- `glyph_libraries.content_hash` ist der Basis-Hash; der wirksame Hash (ETag) berücksichtigt deaktivierte Varianten (SHA-256 über Basis-Hash und sortierte IDs).
- `pages (document_id, position)` ist nicht deferrable; Umsortieren erfolgt zweistufig (negative Zwischenwerte).
- Mandantentrennung: jede Abfrage nutzt `inAccount()` (`apps/api/src/scope.ts`), Tests in `apps/api/test`.

## Umsetzungsstand Wave 0 (Phase 2/4)

Der Vertrag (`packages/api-contract`) erwartet für die Tracks folgende Schema-Erweiterungen (noch nicht migriert): `profiles.handedness` (text null, `left|right`), `exports.warnings` (jsonb, Default `[]`), `exports.overflow` (bool), `exports.document_revision` (int null), `invitations.kind` (`member|account`), `accounts.disabled_at` (timestamptz null), `accounts.quota_documents`/`quota_members` falls konfigurierbar. Sessions und Passkeys liegen in den better-auth-Tabellen (`session`, `passkey`).

## Umsetzungsstand und Abweichungen Phase 4 (2026-11-27)

Migration `apps/api/drizzle/0002_tense_annihilus.sql` (nur additiv):
- `profiles.handedness` (`left`/`right`, null).
- `accounts.disabled_at` (Admin-Sperre).
- `invitations.kind` (`member`/`account`), `invitations.invited_by_user_id`, `invitations.account_id` jetzt nullable (Konto-Einladungen).
- `exports.warnings` (jsonb), `exports.overflow`, `exports.document_revision`, `exports.snapshot` (jsonb: Titel, Quelltext, Stift, Render-Parameter, Seiten).
- neue Tabelle `data_exports` (Status, `storage_key`, `download_expires_at`, `delete_at`), Mandantenfilter über `account_id`, CASCADE.
Einwilligungen bleiben in `consents`; Versionen stehen im Code (`services/consents.ts`).

## Umsetzungsstand Admin-Bereich (2026-11-27)

Migration `apps/api/drizzle/0003_admin_area.sql` (nur additiv):
- `user.disabled_at` (Admin-Sperre einer Person; Sitzungserstellung wird abgelehnt).
- `invitations.email_locked` (Default `true`; `false` = Einmal-Link ohne feste Adresse, `email` ist leer, bis sich die erste Person bindet) und `invitations.created_at`.
- neue Tabelle `login_codes` (`user_id` mit CASCADE, `code_hash` = HMAC-SHA256 mit Server-Geheimnis, `expires_at`, `used_at`, `created_by_user_id`).
Audit-Einträge zu Nutzern tragen die Nutzer-ID in `meta.userId` (`subject_id` ist eine UUID, Nutzer-IDs sind Strings).

## Umsetzungsstand Schrift & Layout (Wave 0)

Geplant: `documents.layout` (jsonb, not null, Default `'{}'`) hält `DocumentLayout` (siehe Spec 07); Migration nur additiv, Altzeilen entsprechen „alles aus dem Profil“. Der Export-Snapshot (`exports.snapshot`) soll das Layout mitführen, damit Exporte reproduzierbar bleiben (nicht Teil des API-Vertrags).

### Umsetzung Backend (Schrift & Layout)

Migration `apps/api/drizzle/0004_lean_la_nuit.sql` (rein additiv): `documents.layout jsonb not null default '{}'`. Gespeichert wird `{}` (leer) oder das validierte `DocumentLayout`; die Ausgabe füllt fehlende Gruppen per Zod-Default. `ExportSnapshot.layout?` (optional) trägt das Layout zum Export-Zeitpunkt; Alt-Snapshots ohne Feld gelten als leeres Layout.

## Umsetzungsstand Verschlüsselung und Inaktivität (Migration 0005, 2026-11-28)
Siehe [ADR-0017](../architecture/decisions/ADR-0017-crypto-shredding-aufbewahrung.md).
- **Neue Tabellen:** `account_keys` (`account_id` uuid PK, FK auf `accounts` ON DELETE CASCADE, `wrapped_dek` bytea, `kek_id` text Standard `k1`, `created_at`) und `shredded_accounts` (`account_id` uuid PK ohne FK, `shredded_at`).
- **`sample_cells`, `glyph_variants`:** neue Spalte `strokes_enc` bytea (Chiffrat, Format `0x01‖IV‖CT‖Tag`). `strokes` ist nullable und bei neuen Zeilen null; Zeilen mit Klartext werden von `crypto:migrate` umgestellt. Die Zeilen oben in §2 (`strokes jsonb`) gelten nur noch für Altbestand.
- **`user`:** `last_active_at` timestamptz (Standard now(), Backfill aus der jüngsten Session), `inactivity_notice_at` timestamptz null.

## Umsetzungsstand Phase 3 (Backend, 2026-11-28)
Migration `0006_young_wilson_fisk` (additiv, auf Wegwerf-DB erzeugt):
- `documents.field_options jsonb not null default '{}'`
- `worksheets.analysis_error text`
- `exports.field_overflows jsonb not null default '[]'`
- Index `pages_worksheet_idx` auf `(background->>'worksheetId')`

`ExportSnapshot` kennt zusätzlich `fieldTexts`, `fieldOptions` und `fields`. Die Objekte unter `worksheets/<accountId>/<worksheetId>/` liegen verschlüsselt (ADR-0017/0018, AAD `obj:<key>`). Der Speicher-Zähler (`storageUsed`) enthält die Originalgrößen der Arbeitsblätter.

## Migration 0007 (2026-11-29)
`0007_yielding_whistler` (additiv): `session.via_login_code boolean not null default false`. Markiert Sitzungen aus einem Einmal-Code; sie sind für die App nie frisch ([ADR-0021](../architecture/decisions/ADR-0021-code-login-passkey-wiederherstellung.md)). In better-auth als `session.additionalFields.viaLoginCode` (`input: false`) eingetragen.

## Migration 0008 (2026-11-29)
`0008_first_nightmare` ([ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md)), auf Wegwerf-DB angewendet:
```sql
DELETE FROM "invitations" WHERE "kind" = 'member';
DROP INDEX "account_members_user_id_idx";
ALTER TABLE "invitations" ALTER COLUMN "kind" SET DEFAULT 'account';
CREATE UNIQUE INDEX "account_members_user_id_uq" ON "account_members" USING btree ("user_id");
```
- Mitglieds-Einladungen werden gelöscht. Mehrfach-Mitgliedschaften gibt es in den Daten nicht (vorab bereinigt); gäbe es sie, würde der Unique-Index scheitern.
- Spalten bleiben bestehen (`account_members.role`, `invitations.kind/role/account_id`); sie fallen erst mit dem mittelfristigen Wegfall von `accounts` (ADR-0022).
- Verschlüsselung (`dek:<accountId>`), Speicherpfade, Shredding und Backup sind unverändert, nichts wird umgeschlüsselt.

## Migration 0009 (2026-11-29)
`0009_unknown_serpent_society` ([ADR-0024](../architecture/decisions/ADR-0024-einladung-ohne-anmeldung.md)), additiv, auf Wegwerf-DB angewendet:
```sql
ALTER TABLE "invitations" ADD COLUMN "email_code_hash" text;
ALTER TABLE "invitations" ADD COLUMN "email_code_email" text;
ALTER TABLE "invitations" ADD COLUMN "email_code_expires_at" timestamp with time zone;
ALTER TABLE "invitations" ADD COLUMN "email_code_attempts" integer DEFAULT 0 NOT NULL;
```
- Die Spalten gehören zur Code-Bestätigung bei Einladungslinks ohne feste Adresse; nach erfolgreicher Annahme werden sie geleert.

## Migration 0010 (2026-12-28)
`0010_mcp_connections` ([ADR-0026](../architecture/decisions/ADR-0026-mcp-server.md)), additiv, auf Wegwerf-DB angewendet:
- `mcp_connections`: verbundener Assistent je Nutzer (`client_hash`, `client_name`, `scope`, `last_used_at`), eindeutig je `(user_id, client_hash)`, Kaskade mit `user`.
- `mcp_tokens`: nur SHA-256-Hashes (`token_hash` als Schlüssel, `kind` = `access` oder `refresh`, `expires_at`, `used_at`), Kaskade mit der Verbindung.
