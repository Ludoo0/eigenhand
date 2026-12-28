# Spec 07 – API

> **Status:** Entwurf · **Stand:** 2026-11-29 (öffentliche Konfiguration `/api/v1/public/config`, ADR-0025; Einladung ohne Anmeldung: `/api/auth/invitation/*`, [ADR-0024](../architecture/decisions/ADR-0024-einladung-ohne-anmeldung.md); ein Nutzer, ein Konto: keine Mitglieder-, Rollen- und Konten-Endpunkte, [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md); zuvor Arbeitsblätter, Phase 3) · **Verwandt:** [Architektur](../architecture/overview.md) · [ADR-0001](../architecture/decisions/ADR-0001-bun-typescript.md) · [08 Datenmodell](08-datenmodell.md) · [09 Konten & Datenschutz](09-konten-und-datenschutz.md) · [06 Export](06-export.md) · [10 Nichtfunktional](10-nichtfunktional.md)

## 1. Grundsätze

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-API-001 | Die REST-API läuft in `apps/api` (Bun + **Hono**) unter dem Präfix `/api/v1`. JSON ist UTF-8, Feldnamen sind `camelCase`. | MUSS | 1 |
| REQ-API-002 | Jede Ein- und Ausgabe ist mit **zod** beschrieben. Die Schemas liegen in `packages/ink-core` (Fachobjekte) bzw. `apps/api/src/schemas` (Request/Response) und werden mit `apps/web` geteilt. Validiert wird über `@hono/zod-validator`. | MUSS | 1 |
| REQ-API-003 | Aus den zod-Schemas wird eine OpenAPI-3.1-Beschreibung erzeugt und unter `/api/v1/openapi.json` ausgeliefert (nur Dev und Staging oder hinter Login). | SOLL | 1 |
| REQ-API-004 | Der Web-Client nutzt einen typisierten Client: Hono RPC (`hc`) oder einen aus OpenAPI generierten. Handgeschriebene `fetch`-Aufrufe mit `any` gibt es nicht. | SOLL | 1 |
| REQ-API-005 | Langlaufende Arbeit (Export, Arbeitsblatt-Analyse, Konto-Export, Löschung) wird **immer** als Job über pg-boss erledigt. Die API antwortet dann mit `202 Accepted` und einem `Job`-Objekt. | MUSS | 1 |
| REQ-API-006 | Ressourcen gehören immer genau einem Konto (`accountId`). Jeder Handler prüft die Zugehörigkeit serverseitig. IDs fremder Ressourcen ergeben `404` und nicht `403`, damit man nicht herausfinden kann, welche Ressourcen existieren. | MUSS | 1 |
| REQ-API-007 | IDs sind UUIDv7 (zeitlich sortierbar), als String übertragen. | MUSS | 1 |

## 2. Authentifizierung

- **better-auth** ist unter `/api/auth/*` eingehängt. Es übernimmt Passkeys (WebAuthn), Magic Links und Sessions.
- Die Session liegt in einem Cookie: `HttpOnly`, `Secure`, `SameSite=Lax`, Präfix `__Host-`.
- Gegen CSRF müssen zustandsändernde Requests den Header `X-Requested-With: gng` tragen, und der `Origin` wird geprüft.
- Details stehen in [09](09-konten-und-datenschutz.md).

Legende in der Spalte „Auth“:
- **–** öffentlich
- **S** Session nötig
- **U** angemeldeter Nutzer mit eigenem Konto (`AuthLevel` `user`; früher M und O, seit [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md) gibt es keine Rollen mehr)
- **A** Instanz-Admin (`ADMIN_EMAILS`)

## 3. Endpunkte

### 3.1 Auth und Konto

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| POST | `/api/auth/sign-in/magic-link` | Magic Link anfordern (better-auth) | – |
| GET | `/api/auth/magic-link/verify` | Magic Link einlösen | – |
| POST | `/api/auth/passkey/*` | Passkey registrieren und anmelden (better-auth) | –/S |
| POST | `/api/auth/sign-out` | Abmelden | S |
| GET | `/api/v1/me` | Aktueller Nutzer, Konto, Einwilligungsstatus (ohne Rolle) | S |
| PATCH | `/api/v1/me` | Anzeigename, Sprache, Theme | S |
| GET | `/api/v1/account` | Kontodaten und Kontingente (ohne Mitglieder) | U |
| POST | `/api/v1/invitations/:token/accept` | Einladung annehmen (legt das eigene Konto an, Antwort `{ ok: true }`) | S |
| GET | `/api/v1/account/consents` | Einwilligungen ansehen | U |
| POST | `/api/v1/account/consents` | Einwilligung erteilen oder widerrufen | U |
| POST | `/api/v1/account/data-export` | Datenexport (Art. 20) als Job starten | U |
| POST | `/api/v1/account/deletion` | Kontolöschung beantragen (Bestätigung `confirmEmail` = eigene E-Mail, siehe 09) | U |
| DELETE | `/api/v1/account/deletion` | Löschantrag innerhalb der Karenzzeit zurückziehen | U |

### 3.2 Profile (Handschriften)

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| GET | `/api/v1/profiles` | Profile des Kontos | U |
| POST | `/api/v1/profiles` | Profil anlegen (Name, Klassenstufe, Standard-Papier) | U |
| GET | `/api/v1/profiles/:id` | Profil mit Abdeckung und aktiver Glyphenbibliothek | U |
| PATCH | `/api/v1/profiles/:id` | Name und Render-Parameter (Ordentlichkeit, Größe, Neigung) | U |
| DELETE | `/api/v1/profiles/:id` | Profil samt Proben, Glyphen und Dokumenten löschen | U |

### 3.3 Proben und Glyphen

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| GET | `/api/v1/sample-templates` | Verfügbare Vorlagen-Sets (Basis, Mathe, Verbindungen, Kontrollsätze) | S |
| POST | `/api/v1/profiles/:id/sample-sessions` | Erfassungssitzung für ein Vorlagen-Set starten | U |
| GET | `/api/v1/sample-sessions/:id` | Sitzung mit Feldern und Status | U |
| PUT | `/api/v1/sample-sessions/:id/cells/:cellKey` | Striche eines Feldes speichern oder ersetzen (idempotent) | U |
| DELETE | `/api/v1/sample-sessions/:id/cells/:cellKey` | Feld leeren | U |
| POST | `/api/v1/sample-sessions/:id/complete` | Sitzung abschließen, startet Normalisierung und Bibliotheksbau (Job) | U |
| GET | `/api/v1/profiles/:id/glyph-library` | Aktive Bibliothek (für die Vorschau im Browser, gecacht über ETag) | U |
| GET | `/api/v1/profiles/:id/glyph-library/versions` | Versionen der Bibliothek | U |
| POST | `/api/v1/profiles/:id/glyph-library/versions/:v/activate` | Ältere Version aktivieren | U |
| PATCH | `/api/v1/glyph-variants/:id` | Variante deaktivieren oder wieder aktivieren | U |
| GET | `/api/v1/profiles/:id/coverage` | Abdeckung: welche Zeichen fehlen oder zu wenige Varianten haben | U |

### 3.4 Dokumente und Seiten

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| GET | `/api/v1/documents?profileId=&cursor=&limit=` | Dokumentliste | U |
| POST | `/api/v1/documents` | Dokument anlegen (Profil, Titel, Papier oder Arbeitsblatt) | U |
| GET | `/api/v1/documents/:id` | Dokument mit Seiten und Quelltext | U |
| PATCH | `/api/v1/documents/:id` | Titel, Quelltext, Seed, Stiftfarbe und -stärke (Optimistic Locking über `revision`) | U |
| DELETE | `/api/v1/documents/:id` | Löschen | U |
| POST | `/api/v1/documents/:id/duplicate` | Kopie anlegen | U |
| POST | `/api/v1/documents/:id/pages` | Seite hinzufügen (Papier oder Arbeitsblattseite) | U |
| PATCH | `/api/v1/documents/:id/pages/:pageId` | Papiertyp, Reihenfolge, Format | U |
| DELETE | `/api/v1/documents/:id/pages/:pageId` | Seite entfernen | U |

### 3.5 Arbeitsblätter und Felder

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| GET | `/api/v1/worksheets` | Eigene Arbeitsblätter (Cursor-Liste, Auswahl beim Anlegen eines Dokuments) | U |
| POST | `/api/v1/worksheets` | Upload (multipart: PDF oder Bild), Ergebnis ist ein Analyse-Job | U |
| GET | `/api/v1/worksheets/:id` | Metadaten, Seiten, Analyse-Status | U |
| GET | `/api/v1/worksheets/:id/pages/:n/image?w=` | Gerasterte Seitenvorschau (WebP) | U |
| POST | `/api/v1/worksheets/:id/rectify` | Foto entzerren (4 Eckpunkte), Ergebnis ist ein Job | U |
| GET | `/api/v1/worksheets/:id/fields` | Felder (Vorschläge und bestätigte) | U |
| POST | `/api/v1/worksheets/:id/fields` | Feld manuell anlegen | U |
| PATCH | `/api/v1/worksheets/:id/fields/:fieldId` | Feld verschieben, Größe ändern, Typ, Reihenfolge, Status | U |
| DELETE | `/api/v1/worksheets/:id/fields/:fieldId` | Feld löschen | U |
| DELETE | `/api/v1/worksheets/:id` | Arbeitsblatt löschen | U |

Der Text pro Feld gehört zum Dokument (`documents.source.fields[fieldId]`) und wird über `PATCH /documents/:id` geschrieben.

### 3.6 Exporte und Jobs

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| POST | `/api/v1/documents/:id/exports` | Export starten (`format: "goodnotes" \| "pdf"`) | U |
| GET | `/api/v1/exports/:id` | Status, Format, Fallback-Grund | U |
| GET | `/api/v1/exports/:id/file` | Datei herunterladen (siehe [06](06-export.md) REQ-EXP-081) | U |
| GET | `/api/v1/jobs/:id` | Job-Status (`queued`, `running`, `succeeded`, `failed`), Fortschritt, Ergebnis-Referenz | U |
| GET | `/api/v1/jobs/:id/events` | Server-Sent Events für den Fortschritt (Alternative zum Polling) | U |

### 3.7 Betrieb

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| GET | `/api/v1/public/config` | Öffentliche Konfiguration `{ demoMode, imprintUrl, contactUrl, contactLabel }` (ohne Anmeldung, `Cache-Control: public, max-age=300`; Env `DEMO_MODE`, `LEGAL_IMPRINT_URL`, `LANDING_CONTACT_URL`, `LANDING_CONTACT_LABEL`; URLs nur `https:`/`mailto:`, sonst `null`; [ADR-0025](../architecture/decisions/ADR-0025-demo-modus-landingpage.md)) | – |
| GET | `/healthz` | Liveness | – |
| GET | `/readyz` | Readiness (Datenbank und MinIO erreichbar; `checks.plaintextRows` = Zeilen mit unverschlüsselten Strichen, nur Warnung) | – (nur intern über Caddy) |
| GET | `/metrics` | Prometheus-Metriken | intern |

## 4. Schema-Beispiele (zod)

```ts
// apps/api/src/schemas/documents.ts
import { z } from "zod";
import { PaperSpec, PenSpec } from "@gng/ink-core";

export const CreateDocumentBody = z.object({
  profileId: z.string().uuid(),
  title: z.string().trim().max(120).default(""),
  background: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("paper"), paper: PaperSpec }),
    z.object({ kind: z.literal("worksheet"), worksheetId: z.string().uuid() }),
  ]),
  pen: PenSpec.default({ color: "#1f2a44", width: "medium" }),
});

export const PatchDocumentBody = z.object({
  revision: z.number().int().nonnegative(),          // Optimistic Locking
  title: z.string().trim().max(120).optional(),
  source: z.string().max(50_000).optional(),          // Markup-Quelltext, siehe Spec 03
  fieldTexts: z.record(z.string().uuid(), z.string().max(5_000)).optional(),
  seed: z.number().int().min(0).max(2 ** 31 - 1).optional(),
  pen: PenSpec.optional(),
});

export const CellStrokesBody = z.object({
  strokes: z.array(StrokeSchema).max(200),            // StrokeSchema aus ink-core (Spec 08)
  device: z.object({ pointerType: z.literal("pen"), userAgent: z.string().max(300) }),
});

export const Job = z.object({
  id: z.string().uuid(),
  kind: z.enum(["export", "worksheet.analyze", "worksheet.rectify", "glyphs.build", "account.export", "account.delete"]),
  status: z.enum(["queued", "running", "succeeded", "failed"]),
  progress: z.number().min(0).max(1).nullable(),
  resultRef: z.object({ type: z.string(), id: z.string().uuid() }).nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
```

## 5. Fehlerformat

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-API-020 | Fehler kommen als **RFC 9457 Problem Details** (`application/problem+json`). | MUSS | 1 |
| REQ-API-021 | Pflichtfelder sind `type` (URI `https://gng.invalid/problems/<code>`), `title`, `status` und `code` (stabiler, maschinenlesbarer Code, z. B. `document.revision_conflict`). Optional kommen `detail`, `instance` (Request-ID) und `errors` (zod-Feldfehler als `[{ path, message }]`) hinzu. | MUSS | 1 |
| REQ-API-022 | Fehlermeldungen enthalten keine Stacktraces, SQL oder internen Pfade. Jede Antwort trägt den Header `X-Request-Id`. | MUSS | 1 |

```json
{
  "type": "https://gng.invalid/problems/document.revision_conflict",
  "title": "Das Dokument wurde inzwischen geändert.",
  "status": 409,
  "code": "document.revision_conflict",
  "detail": "Erwartete Revision 12, aktuell 13.",
  "instance": "req_01JF…"
}
```

Standard-Statuscodes:

| Status | Bedeutung |
|---|---|
| 400 | Validierung fehlgeschlagen |
| 401 | Nicht angemeldet |
| 403 | Nicht erlaubt (z. B. Admin-Endpunkt als normaler Nutzer) |
| 404 | Nicht gefunden oder fremd |
| 409 | Revisionskonflikt |
| 413 | Upload zu groß |
| 415 | Falscher Dateityp |
| 422 | Fachlich unmöglich, z. B. Export ohne Glyphen |
| 429 | Rate Limit |
| 503 | Wartung, Export gesperrt |

## 6. Pagination, Caching, Nebenläufigkeit

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-API-030 | Listen arbeiten mit **Cursor-Pagination**: `?cursor=<opaque>&limit=<1..100, Standard 25>`. Die Antwort sieht so aus: `{ items: [...], nextCursor: string \| null }`. Sortiert wird standardmäßig nach `updatedAt desc, id desc`. | MUSS | 1 |
| REQ-API-031 | Die Glyphenbibliothek wird mit `ETag` (Versions-Hash) und `Cache-Control: private, max-age=0, must-revalidate` ausgeliefert. Die Vorschau lädt sie nur bei Änderung neu. | MUSS | 1 |
| REQ-API-032 | Dokumente haben ein Feld `revision`. Ein `PATCH` mit veralteter Revision ergibt `409`. | MUSS | 1 |
| REQ-API-033 | `PUT` für Probenfelder ist idempotent. Die Erfassung kann nach einem Verbindungsabbruch gefahrlos wiederholt werden. | MUSS | 1 |
| REQ-API-034 | `POST` zum Anlegen von Exporten akzeptiert einen `Idempotency-Key`-Header (24 h gültig). | SOLL | 4 |

## 7. Rate Limits und Upload-Grenzen

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-API-040 | Rate Limits gelten pro Konto und zusätzlich pro IP für nicht angemeldete Endpunkte (Speicher: Postgres oder In-Memory pro Instanz). Bei Überschreitung kommt `429` mit `Retry-After`. Startwerte:<br>– Magic Link anfordern: 5 pro Stunde je E-Mail, 20 pro Stunde je IP<br>– Exporte: 60 pro Stunde je Konto<br>– Arbeitsblatt-Uploads: 30 pro Stunde je Konto<br>– allgemeine API: 600 pro Minute je Session | MUSS | 4 |
| REQ-API-041 | Uploads für Arbeitsblätter:<br>– PDF ≤ **25 MB**, höchstens **20 Seiten**<br>– Bilder (JPEG, PNG, HEIC, WebP) ≤ **15 MB**, höchstens 40 Megapixel<br>Der Typ wird über Magic Bytes geprüft, nicht über die Endung.<br>Konstanten: `UPLOAD_LIMITS` (`limits.ts`); Fotos: bis zu 20 je Upload (Formularfeld `file` mehrfach), Body gesamt ≤ 100 MB.<br>Fehler: `413 upload.too_large`, `415 upload.unsupported_type`, `415 upload.heic_unsupported` (HEIC/HEIF per Magic Bytes `ftypheic/heix/mif1/hevc`: der Browser wandelt vorher in JPEG um), `422 upload.too_many_pages` / `upload.too_many_files` (mehr als 20 Fotos oder PDF und Bild gemischt) / `upload.too_many_pixels` / `upload.unreadable`. Entzerren eines PDFs: `422 worksheet.not_photo`. Löschen eines verwendeten Arbeitsblatts: `409 worksheet.in_use`. | MUSS | 3 |
| REQ-API-042 | Request-Body für JSON höchstens 2 MB, Strich-PUT pro Feld höchstens 512 KB. | MUSS | 1 |
| REQ-API-043 | Kontingente pro Konto (konfigurierbar): Profile ≤ 10, Dokumente ≤ 2000, Speicher ≤ 2 GB. Werden sie überschritten, kommt `422` mit Code `quota.exceeded`. | SOLL | 4 |

## 8. Akzeptanzkriterien

1. **AK-API-1:** Für jeden Endpunkt der Tabellen in §3 gibt es einen Integrationstest (`bun test` gegen eine Test-Postgres). Er prüft: Erfolgsfall, fehlende Session (401) und Zugriff auf eine fremde Ressource (404).
2. **AK-API-2:** Jede Fehlerantwort ist gültiges `application/problem+json` mit `code` und `X-Request-Id` (Contract-Test).
3. **AK-API-3:** Ein `PATCH /documents/:id` mit veralteter `revision` ergibt `409 document.revision_conflict`.
4. **AK-API-4:** Ein Upload einer 30-MB-PDF ergibt `413`. Eine umbenannte `.exe` als `.pdf` ergibt `415`.
5. **AK-API-5:** Der 6. Magic-Link-Request für dieselbe E-Mail innerhalb einer Stunde ergibt `429` mit `Retry-After`.
6. **AK-API-6:** `POST /documents/:id/exports` antwortet in < 200 ms mit `202` und einem Job. Der Job-Status geht über `running` bis `succeeded`, und `GET /exports/:id/file` liefert die Datei.
7. **AK-API-7:** Die OpenAPI-Datei wird ohne Fehler erzeugt und deckt alle `/api/v1`-Routen ab.

## 9. Offene Fragen

- Hono RPC oder ein aus OpenAPI generierter Client? Hono RPC ist im Bun-Monorepo einfacher, OpenAPI ist offener für spätere Drittclients.
- Reicht Polling plus SSE für Job-Fortschritt, oder wird später WebSocket gebraucht (z. B. für gemeinsames Bearbeiten)?
- Rate-Limit-Speicher: Postgres reicht für eine Instanz. Bei horizontaler Skalierung neu bewerten.
- Brauchen Kinderprofile einen eigenen eingeschränkten Gerätezugang (PIN) für die Probenerfassung auf dem iPad des Kindes? (siehe [09](09-konten-und-datenschutz.md))

## 10. Umsetzungsstand Phase 1 (Backend, 2026-11-27)

- Umgesetzt unter `/api/v1`: `/me`, `/account`, Einwilligungen, Einladungen (Kern), Profile, Vorlagen, Probensitzungen/Zellen, Glyphenbibliothek (ETag, Versionen, Aktivieren, Varianten), Abdeckung, Dokumente (Revision/409, Seiten, Duplizieren), Exporte (Job + Download-Stream), Jobs (Status, SSE per Polling), `/healthz`, `/readyz` (DB + MinIO, 503 bei Ausfall). Arbeitsblätter, `/metrics` und Rate Limits folgten in Phase 3/4 (siehe unten).
- Fehler als Problem+JSON mit `X-Request-Id`. Zusätzliche Codes (nicht im Vertrag): `session.not_open` (409), `session.empty` (422), `export.not_ready` (409), `export.expired` (410), `document.last_page` (422), `invitation.already_member` (409).
- Download: Stream über die API (kein Presigned-Redirect), `Content-Disposition: attachment`, `application/octet-stream` bzw. `application/pdf`.
- Zellschlüssel: `<fieldKey>:<n>` (z. B. `basis.a:0`).
- `PUT` einer Zelle akzeptiert höchstens 512 KB; Rohstriche werden unverändert gespeichert, Druck optional (REQ-SMP-021/022), `device_info.pressureAvailable` wird abgeleitet.
- Der Server nutzt beim Export immer die **aktive** Bibliothek des Profils zum Anfragezeitpunkt (wird in `exports.library_id` und `documents.library_id` festgehalten).

## 11. Umsetzungsstand Wave 0 (Phase 2/4, Verträge)

Vertrag in `packages/api-contract` (Schemas, `endpoints`-Tabelle, `paths`, Tests `test/wave0.test.ts`); Implementierung folgt in den Tracks. Konventionelle Entscheidungen, wo die Spec schweigt:

- **Neue Endpunkte (Phase 4):** `GET/DELETE /me/sessions`, `DELETE /me/sessions/:id` (alle anderen bzw. eine Session beenden), `GET /account/members`, `PATCH /account/members/:userId` (Rolle; `owner` überträgt die Inhaberschaft), `GET /account/invitations`, `GET /account/consents/current` (aktuelle Versionen + Status), `GET /account/data-export` (Status), `GET /account/data-export/file` (ZIP inkl. InkML), `GET /account/deletion` (Status), Instanz-Admin: `GET /admin/accounts`, `POST /admin/invitations` (Einladung für neues Konto, `Invitation.kind = "account"`), `POST /admin/accounts/:id/{disable,enable}`. `POST /account/data-export` liefert jetzt `{ dataExport, job }`. Passkeys bleiben bei better-auth (`/api/auth/passkey/*`, nicht gespiegelt).
- **Fehlercodes:** `auth.reauth_required` (403, frische Authentifizierung ≤ 10 min; Liste `REAUTH_REQUIRED_ENDPOINTS`, `Me.freshUntil` zeigt das Fenster), `consent.required` (422, `requiredConsents`), `account.disabled` (403), `data_export.in_progress` (409), `account.deletion_pending` (409). `quota.exceeded` trägt `quota { resource, used, limit }`, `rate_limited` (429) `retryAfterSeconds` (= `Retry-After`). `Quota.members` ist optional bis zur Umsetzung.
- **Konstanten:** `QUOTA_DEFAULTS`, `ACCOUNT_LIMITS`, `RATE_LIMITS` (`limits.ts`), Werte aus REQ-API-040/043 und Spec 09.
- **Profil:** `handedness: "left" | "right" | null` (Default `null`) an `Profile`, `CreateProfileBody`, `PatchProfileBody`.
- **Vorlagen-Sets:** `SAMPLE_SET_KEYS` = `basis, verbindungen, saetze, mathe, griechisch` (identisch zu `TemplateSetKey` der Engine); `SampleTemplate` um optionale `required`/`phase` erweitert.
- **Export:** `warnings[]` (`ExportWarning { code, message, pageIndex }`), `overflow`, `documentRevision` (Stand des Dokuments beim Export; zusammen mit `libraryId` und `seed` reproduzierbar). Alle mit Defaults, Alt-Datensätze bleiben gültig.
- **Jobarten:** `account.purge_expired`, `profile.purge_samples` ergänzt (Karenzzeit-Löschung, Widerruf `handwriting_storage`).
- **Offen:** Rücknahme der Löschung per Link in der Bestätigungsmail (REQ-ACC-041) ist als Endpunkt noch nicht spezifiziert; bis dahin nur `DELETE /account/deletion`.

## 12. Umsetzungsstand und Abweichungen Phase 4 (Backend, 2026-11-27)

- **Umgesetzt:** alle Wave-0-Endpunkte (Sessions, Mitglieder, Einladungen, Consents/current, Datenexport, Löschung, Admin), Passkeys über `@better-auth/passkey` (`/api/auth/passkey/*`: `generate-register-options`, `verify-registration`, `generate-authenticate-options`, `verify-authentication`, `list-user-passkeys`, `update-passkey`, `delete-passkey`), `/healthz`, `/readyz`, `/metrics` (Prometheus-Text, `Authorization: Bearer METRICS_TOKEN`, ohne Token 404; Kennzahl `gng_export_fallback_ratio`).
- **Rate Limits:** In-Memory je Instanz (`apps/api/src/ratelimit.ts`): Magic Link 5/h je E-Mail und 20/h je IP (Route `/api/auth/sign-in/magic-link`), Exporte 60/h je Konto, allgemein 600/min je Session-Cookie. 429 `rate_limited` mit `Retry-After` und `retryAfterSeconds`. better-auth begrenzt die übrigen Auth-Routen selbst. Die Regel `uploadsPerAccount` (30 pro Stunde je Konto) gilt seit Phase 3 für `POST /worksheets`.
- **Kontingente:** Profile (Spalte `quota_profiles`), Dokumente (`QUOTA_DEFAULTS.documents` = 2000, vorher 500), Speicher (Exporte + Datenexporte, geprüft beim Export), Mitglieder (inkl. offener Einladungen, max. 4). `quota.exceeded` trägt `quota { resource, used, limit }`.
- **Body-Limit:** JSON ≤ 2 MB (hono `bodyLimit` für `application/json`); andere Medientypen prüfen die Routen selbst.
- **Security-Header:** Hono `secure-headers` mit API-CSP (`default-src 'none'`); `WEB_CSP` (apps/api/src/security.ts) ist die Vorlage für Caddy.
- **Abweichungen vom Vertrag:**
  - `GET /account/consents/current` und `POST /account/consents` sind nur für den Owner (member → 403 `auth.forbidden`); Nutzungsbedingungen/Datenschutz bestätigt der Owner für das ganze Konto. Mitglieder erhalten bis dahin `consent.required`.
  - Neue Einwilligungs-Versionen: `CONSENT_DEFS` in `services/consents.ts` (alle aktuell "1").
  - `consent.required` (422) auch bei `POST /profiles/:id/sample-sessions` ohne `handwriting_storage` für das Profil (AK-ACC-1).
  - Frische Authentifizierung = Session-Erstellung (`session.createdAt`) ≤ 10 min; jeder Login (Magic Link, Passkey) setzt sie neu. `session.freshAge` ist ebenfalls 10 min (betrifft das Registrieren weiterer Passkeys).
  - Datenexport-Status `expired`, sobald der 24-h-Link abgelaufen ist (Datei bleibt bis 7 Tage).
  - Export: `warnings`/`overflow`/`documentRevision` als Felder; der Worker rendert den bei der Anforderung gespeicherten Snapshot (`exports.snapshot`).

## 13. Umsetzungsstand Admin-Bereich und geschlossene Registrierung (2026-11-27)

Details und Begründung: [Spec 09](09-konten-und-datenschutz.md). Neue und geänderte Endpunkte (Vertrag in `packages/api-contract`):

| Methode | Pfad | Zweck | Zugriff |
|---|---|---|---|
| GET | `/admin/users` | Nutzer mit Profil-/Dokument-/Speicherzahlen, Passkeys, Sitzungen, letzter Anmeldung, Löschantrag | Admin |
| POST | `/admin/users/:id/disable` · `/enable` | Nutzer sperren (Sitzungen enden) bzw. entsperren | Admin |
| POST | `/admin/users/:id/sign-out` | Abmelden erzwingen; `{ resetPasskeys }` löscht Passkeys (frisch) | Admin |
| POST | `/admin/users/:id/login-code` | Einmal-Code + Link, 15 min (frisch, `Cache-Control: no-store`) | Admin |
| POST · DELETE | `/admin/users/:id/deletion` | Löschung des Nutzers mit Karenzzeit beantragen (frisch, Bestätigung `confirmEmail` = E-Mail des Nutzers) / abbrechen | Admin |
| GET · POST | `/admin/invitations` | offene Einladungen auflisten / Einmal-Link für einen neuen Nutzer erzeugen (`{ email?, sendMail? }`, Antwort mit `link`) | Admin |
| DELETE | `/admin/invitations/:id` | Einladung widerrufen | Admin |
| GET | `/invitations/:token` | öffentliche Kurzinfo (`{ email, emailLocked, expiresAt }`), 404 bei ungültig; Rate Limit 60/10 min je IP | keine |
| POST | `/api/auth/login-code/redeem` | Einmal-Code einlösen (better-auth-Plugin); 10/10 min je IP, global 200/h | keine |

- `GET /admin/accounts` liefert zusätzlich `profileCount`, `documentCount`, `storageBytes`.
- `POST /account/invitations`: `email` optional (ohne E-Mail: Einmal-Link, Antwort enthält `link`); `Invitation.email` ist nullable. `POST /invitations/:token/accept` antwortet zusätzlich mit `role` und akzeptiert Links ohne feste Adresse (bindet an den Aufrufer).
- `POST /api/auth/sign-in/magic-link` nimmt optional `metadata.invite` (Token aus dem Link). Antwort immer gleich; ohne Konto/Einladung wird keine Mail verschickt.
- `GET /account/consents/current` und `POST /account/consents` (`terms`/`privacy`, nur erteilen) sind für jedes Mitglied offen; Profil-Einwilligungen und Widerruf bleiben Owner-only. Das ersetzt die Abweichung in §12 („nur für den Owner“).
- Neue Fehlercodes: `auth.invite_required`, `admin.self_action` (403), `auth.login_code_invalid`.
- Neue Frische-Pflicht: `POST /admin/accounts/:id/deletion`, `POST /admin/users/:id/login-code`, `POST /admin/users/:id/sign-out` mit `resetPasskeys`.

## Umsetzungsstand Schrift & Layout (Wave 0)

Vertrag `DocumentLayout` (`packages/api-contract/src/layout.ts`, Tests `test/layout.test.ts`): Gruppen `text {xHeightMm 1.5–8, lineSpacing 0.7–3 (Faktor, 1 = Engine-Standard), karoCells 1|2, lineStep 1|2}`, `spacing {wordScale 0.5–2.5 (Faktor), letterMm -1–3, paragraphMm 0–30}`, `margins {topMm, bottomMm, leftMm, rightMm 0–80, firstLineIndentMm 0–50}`, `style {neatness 0–1, slantDeg -45–45, connected boolean}`. Alle Felder optional (fehlend = Profil-/Engine-Standard). Grenzen als `LAYOUT_LIMITS`, Hilfen `EMPTY_DOCUMENT_LAYOUT`, `isLayoutEmpty()`. `Document.layout` und `CreateDocumentBody.layout` haben den Default `{}`; Altdokumente bleiben gültig. `PatchDocumentBody.layout` **ersetzt** das Layout als Ganzes (kein Merge); `null` oder `{}` setzt zurück, Weglassen lässt es unverändert. Die Abbildung auf `EngineParams` folgt im Engine-Track.

### Umsetzung Backend (Schrift & Layout)

- `GET /documents/:id` liefert immer `layout` (Altdokumente mit `{}` in der DB werden mit den leeren Gruppen ausgegeben). `POST /documents` übernimmt `layout`; `POST /documents/:id/duplicate` kopiert es.
- `PATCH /documents/:id` mit `layout` ersetzt das Layout als Ganzes (kein Merge); `null` oder ein leeres Layout speichern `{}` (Reset); Weglassen lässt es unverändert. Jeder PATCH erhöht `revision`; veraltete Revision gibt 409 `document.revision_conflict`, ungültige Werte gibt 4xx durch die Zod-Validierung (Vertrag), das Dokument bleibt unverändert.
- `POST /documents/:id/exports` legt das Layout in `exports.snapshot.layout` ab; der Worker rendert diesen Stand.

## 11. Umsetzungsstand Phase 3 (Backend, 2026-11-28)
Grundlage: [ADR-0018](../architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md). Migration `0006_young_wilson_fisk` (additiv).

- **REQ-API-005/041 (Upload):** `POST /worksheets` (multipart, Feld `file`, bei Fotos mehrfach in Lesereihenfolge) prüft selbst, weil das JSON-Body-Limit für multipart nicht gilt:
  - Gesamtgröße (`Content-Length` und Summe, 413),
  - je Datei Magic Bytes (PDF/JPEG/PNG/WebP). HEIC/HEIF erkennt die `ftyp`-Marke (415 `upload.heic_unsupported`), alles andere ergibt 415 `upload.unsupported_type`,
  - Größe je Typ (413),
  - PDF und Bilder gemischt oder mehr als 20 Fotos (422 `upload.too_many_files`),
  - Speicher-Kontingent (422 `quota.exceeded`; die Originalgrößen zählen zum Speicher).
  Die API parst nichts. Seitenzahl, Pixelzahl und Lesbarkeit prüft der Worker. Fehler dort landen als `analysis_status = failed` mit `analysis_error` (kurzer deutscher Text) und nicht als HTTP-Fehler, die Antwort des Uploads ist immer 202.
- **Ablage:** alles verschlüsselt (`sealObject`, AAD `obj:<key>`) unter `worksheets/<accountId>/<worksheetId>/`: `quarantine/<n>.<ext>` (Originale), `normalized.pdf`, `pages/<n>-<512|1024|2048>.webp`, bei Fotos `photos/<n>.jpg` (gedrehtes Original) und `rectified/<n>.jpg`. Antwort 202 `{ worksheet, jobId }`, Job `worksheet.analyze`.
- **Rate Limit:** 30 Uploads pro Stunde je Konto (`RATE_LIMITS.uploadsPerAccount`, Middleware vor dem Parsen).
- **Lesen:**
  - `GET /worksheets` (Cursor, `usedByDocuments`),
  - `GET /worksheets/:id` (inklusive `pages[].snap/isPhoto/suggestedCorners` und `analysisError`),
  - `GET /worksheets/:id/pages/:n/image?w=`: entschlüsselt, WebP, vorberechnet in 512/1024/2048 px. `w` wählt die kleinste Breite >= `w`, sonst 2048. Dazu `ETag` und `Cache-Control: private, no-cache`, 304 bei `If-None-Match`.
- **Felder:** `GET/POST /worksheets/:id/fields`, `PATCH/DELETE .../fields/:fieldId`. Manuell angelegte Felder haben `source=manual`, `status=confirmed` und `orderIndex` am Ende. Ein `PATCH` mit Geometrie (kind/rect/linePitchMm) ohne ausdrücklichen `status` setzt `confirmed`.
- **Entzerren:** `POST /worksheets/:id/rectify` (422 `worksheet.not_photo` bei PDF, 409 `worksheet.busy` während Analyse oder Entzerren; `analysisStatus` springt auf `pending`), Job `worksheet.rectify`. Der Worker ersetzt nur erkannte, unbestätigte Vorschläge der betroffenen Seite. Manuelle und bestätigte Felder bleiben, neue Vorschläge mit IoU > 0,5 zu einem bleibenden Feld entfallen. Schlägt das Entzerren fehl, bleibt ein schon analysiertes Blatt `done` (mit `analysisError`).
- **Löschen:** `DELETE /worksheets/:id` (409 `worksheet.in_use`, solange eine Dokumentseite das Blatt verwendet; sonst fallen Objekte und Zeilen weg).
- **Dokumente:**
  - Die 422-Sperre ist entfernt. `POST /documents` mit `background.kind = worksheet` legt genau die Quellseiten an (alle oder die eine `pageIndex`), das Seitenformat kommt aus den Blattmaßen. Dazu kommen `extraPages` (`count` Seiten mit Papier im Format der letzten Blattseite).
  - Das Blatt muss `analysisStatus = done` haben (sonst 422, bei fremdem Blatt 404).
  - `PATCH`: `fieldTexts` und `fieldOptions` ersetzen die Map als Ganzes, `format` wirkt nur auf Papierseiten.
  - `POST /documents/:id/pages` akzeptiert Blattseiten (`pageIndex` Pflicht).
  - `documents.field_options` wird mit dem Dokument dupliziert und exportiert.
- **Export:**
  - Der Snapshot enthält `fieldTexts`, `fieldOptions` und die Feld-Boxen (nicht abgelehnt, Lesereihenfolge über alle Blattseiten).
  - Die Pipeline lädt `normalized.pdf` entschlüsselt und setzt die Blattseiten per `layout({kind:"fields"})`. Der freie Text (`source`) läuft über die Zusatzseiten mit Papier.
  - Pro überlaufendem Feld gibt es genau eine Warnung `field_overflow` mit `fieldId` und `pageIndex`, zusätzlich `exports.field_overflows` (API: `fieldOverflows`).
  - Text für ein unbekanntes oder abgelehntes Feld ergibt `unknown_field`.
  - Der PDF-Fallback rendert das Blatt als Hintergrund.
- **Worker:** Queues `worksheet.analyze` und `worksheet.rectify`. Env `WORKER_QUEUES` (Allow-List, Gruppen wie `worksheet` erlaubt), `WORKER_QUEUES_EXCLUDE`, `WORKSHEET_CONCURRENCY` (1–2, Standard 1). opencv wird beim Start einmal initialisiert. Zeitlimit 60 s je Seite, Job-Ablauf 30 min (`expireInSeconds`). Der Mailer entsteht nur im Prozess, der `account.inactivity` bearbeitet.
- **Nicht umgesetzt oder ungeprüft:** Das Zeitlimit bricht die Rechenarbeit nicht ab, es beendet nur den Job. Ein Lauf mit echtem MinIO und echten Fotos ist nicht geprüft (Tests nutzen Memory-Storage).

## 14. Umsetzungsstand ein Nutzer, ein Konto (Backend, 2026-11-29)

Entscheidung: [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md). Vertrag: `packages/api-contract` (Platform), Umsetzung in `apps/api`.

- **Entfernt (antworten 404):** `GET /account/members`, `PATCH`/`DELETE /account/members/:userId`, `GET`/`POST /account/invitations`, `DELETE /account/invitations/:id`, `GET /admin/accounts`, `POST /admin/accounts/:id/{disable,enable,deletion}`, `DELETE /admin/accounts/:id/deletion`.
- **Neu:** `POST`/`DELETE /admin/users/:id/deletion` (202 bzw. 204; frische Anmeldung, `confirmEmail` = E-Mail des Zielnutzers, eigener Zugang → `admin.self_action`, bereits beantragt → `account.deletion_pending`, falsche E-Mail → 400 `validation.failed`).
- **Geändert:** `AuthLevel` = `none | session | user | admin`; `Me` ohne `role`; `Account` = `{ id, locale, quota, deletionRequestedAt, createdAt }`; `Quota` ohne `members`; `DeletionBody` = `{ confirmEmail }`; `AdminUser` mit `profileCount`, `documentCount`, `storageBytes`, `deletionRequestedAt` und ohne `accounts`; `AdminInvitation` ohne `kind`/`accountId`/`accountName`; `InvitationInfo` = `{ email, expiresAt }`; `AcceptInvitationResponse` = `{ ok: true }`. `POST /admin/invitations` ignoriert ein altes `accountId`.
- **Fehlercodes:** `invitation.already_member` (409) steht jetzt für „diese Person hat schon einen Zugang“ (Einladung an vorhandene Adresse, Annahme durch jemanden mit Konto). `quota.exceeded` kennt `members` nicht mehr.
- **Konsequenz:** Alle früheren `member`- und `owner`-Endpunkte (Profil löschen, Datenexport, Löschung, Einwilligungen) sind für jeden angemeldeten Nutzer offen, aber nur für dessen eigenes Konto (`ctx.accountId` stammt immer aus der Session).

## Einladung ohne Anmeldung (2026-11-29, [ADR-0024](../architecture/decisions/ADR-0024-einladung-ohne-anmeldung.md))
Zwei Endpunkte in einem better-auth-Plugin (`apps/api/src/invitation-register-plugin.ts`), Pfade `paths.auth.invitationEmailCode` und `paths.auth.invitationRegister`. Fehler tragen den ProblemCode als `code` im Body (`{ code, message }`).
| Methode | Pfad | Zweck | Fehler |
|---|---|---|---|
| POST | `/api/auth/invitation/email-code` | `{ token, email }` → Code (6 Ziffern) per Mail, Antwort `{ ok: true, expiresAt }`. Nur für Links ohne feste Adresse. | 404 `invitation.invalid`, 400 `validation.failed` (Adresse fest), 409 `invitation.already_member`, 429 `rate_limited` |
| POST | `/api/auth/invitation/register` | `{ token, email, code?, displayName?, acceptTerms, acceptPrivacy, adult }` → legt Nutzer, Konto, Einwilligungen (terms/privacy, aktuelle Version) und eine normale Session an, setzt das Cookie, Antwort `{ ok: true }`. | 404 `invitation.invalid`, 400 `invitation.email_mismatch`, 400 `invitation.code_invalid`, 409 `invitation.already_member` |
- **Rate Limits:** `email-code` 10/h je IP und 5 Codes/h je Einladung (Speicher); `register` 10/10 min je IP. Konstanten in `app.ts`, nicht im Vertrag.
- **Code:** 6 Ziffern, 10 Minuten, höchstens 5 Fehlversuche (danach verbraucht), neuer Code ersetzt den alten; in der DB nur ein HMAC (Server-Geheimnis, Einladung, Adresse).
- **Adresse gebunden (`emailLocked`):** `email` muss der Einladungsadresse entsprechen; `emailVerified` = true (ob die Einladung per Mail ging, ist nicht gespeichert).
- Die Session ist normal (kein `viaLoginCode`) und für better-auth frisch, damit `passkey.addPasskey` direkt klappt. Der alte Magic-Link-Weg und `POST /invitations/:token/accept` bleiben unverändert.

## MCP-Server (2026-12-28, [ADR-0026](../architecture/decisions/ADR-0026-mcp-server.md))
Code: `apps/api/src/mcp/` und `apps/api/src/oauth/`. Aktiv, sobald der erste Eintrag in `APP_ORIGIN` HTTPS nutzt oder lokal ist, sonst antworten alle Pfade mit 404. Das Gateway reicht `/mcp` und `/.well-known/oauth-*` an die API weiter.

| Methode | Pfad | Zweck |
|---|---|---|
| POST | `/mcp` | Streamable HTTP, zustandslos, JSON-Antworten. Nur mit OAuth-Token, nie mit Session-Cookie. GET und DELETE: 405 |
| GET | `/.well-known/oauth-protected-resource[/mcp]` | Metadaten der Ressource (RFC 9728) |
| GET | `/.well-known/oauth-authorization-server` | Metadaten des OAuth-Servers (RFC 8414) |
| POST | `/api/oauth/register` | Client-Registrierung (RFC 7591), ohne Speicherung: Die Client-ID ist signiert |
| GET | `/api/oauth/authorize` | Prüft Client, Rücksprungadresse und PKCE (S256), leitet auf `/connect` |
| POST | `/api/oauth/token`, `/api/oauth/revoke` | Code oder Refresh-Token einlösen, widerrufen |
| GET, DELETE | `/api/v1/me/mcp/connections[/:id]` | Verbindungen auflisten und trennen |
| GET, POST | `/api/v1/me/mcp/request`, `/decision` | Angaben und Entscheidung der Freigabeseite |

- **Tokens:** Zugriff 1 h, Refresh 90 Tage mit Rotation. Taucht ein ersetztes Refresh-Token später als 60 s wieder auf, endet die Verbindung. Codes gelten 2 min und liegen im Speicher der API (eine Instanz, wie die Rate Limits).
- **Rechte:** `read` oder `write` (schließt `read` ein). Die Person entscheidet, nie mehr als angefragt.
- **Jede Anfrage** prüft Sperre, aktives Konto und aktuelle Rechtstexte (422 `consent.required` als JSON-RPC-Fehler) und sieht nur das eigene Konto.
- **Werkzeuge:** `list_profiles`, `list_documents`, `get_document`, `get_notation_help`; mit `write` zusätzlich `create_document` und `update_document` (verlangt `revision`). Kein Löschen, kein Export, keine Handschriftproben. Texte auf Arbeitsblättern sind lesbar, aber nur in der App änderbar.
- **Rate Limits:** `RATE_LIMITS.mcp*` und `RATE_LIMITS.oauth*` im Vertrag.
- Antworten auf `/mcp` und den OAuth-Pfaden tragen kein `Content-Length`, weil manche Webfilter sie sonst beschädigen.
- **Tests:** `apps/api/test/mcp.test.ts`, `oauth-units.test.ts`, `tests/e2e/mcp-flow.spec.ts`.
