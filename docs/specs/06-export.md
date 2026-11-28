# Spec 06 – Export (`.goodnotes` und PDF-Fallback)

> **Status:** Entwurf · **Stand:** 2026-11-28 (Projektname Eigenhand: Producer `eigenhand`; davor Phase 3 Wave 1: Arbeitsblatt-Export EXP-032/033/060) · **Verwandt:** [Recherche 01 – Dateiformat](../research/01-goodnotes-dateiformat.md) · [ADR-0006](../architecture/decisions/ADR-0006-goodnotes-export-pdf-fallback.md) · [ADR-0007](../architecture/decisions/ADR-0007-inkdocument-mm.md) · [04 Render-Engine](04-render-engine.md) · [05 Seiten & Arbeitsblätter](05-seiten-und-arbeitsblaetter.md) · [08 Datenmodell](08-datenmodell.md) · [10 Nichtfunktional](10-nichtfunktional.md)

## 1. Zweck und Abgrenzung

Der Export macht aus einem fertig gerenderten `InkDocument` (siehe [08 Datenmodell](08-datenmodell.md)) eine Datei, die der Nutzer in GoodNotes importiert:

- **Primär:** `.goodnotes`-Archiv mit **nativen, editierbaren Kugelschreiber-Strichen**. Lasso, Radierer und Umfärben funktionieren damit.
- **Fallback:** PDF, in dem die Handschrift als **Vektorpfade** steht. Das sieht überall richtig aus, die Striche sind aber nicht editierbar.

Das Paket `packages/goodnotes` enthält Writer und Reader. Der Export läuft als Job in `apps/worker` (pg-boss), nie im API-Request selbst.

Nicht im Umfang: Füller-, Pinsel- und Bleistift-Striche, Text- und Formelemente von GoodNotes, Highlighter, Audio, Lesezeichen, Gliederung und Suchindex (Ausblick in Phase 5).

## 2. Pipeline

```
InkDocument (mm, Seed fix)
  → Vorprüfung (Schema, Seitenanzahl, Strichanzahl)
  → Hintergründe auflösen (paper-PDF erzeugen | Arbeitsblatt-PDF aus MinIO)
  → GoodNotesWriter.write()  ──► Bytes
  → GoodNotesReader.read()   ──► Re-Parse + Validierung gegen InkDocument
       ok   → MinIO, export.status = ready, format = goodnotes
       fehlt/kaputt → PdfExporter.write() → MinIO, format = pdf, fallback_reason gesetzt
```

**Umsetzungsstand Phase 1 (2026-11-27, ungetestet auf dem iPad):**
- `@gng/goodnotes`:
  - `resolveBackgrounds(doc, { loadWorksheet })` → `BackgroundMap`, dedupliziert nach `backgroundKey(page)` (REQ-EXP-033).
  - `inkDocumentToGoodnotes(doc, backgrounds, options)` → `{ ok: true, bytes, filename, validation }` oder `{ ok: false, fallbackReason, filename, issues }`. Er schreibt, liest zurück und validiert (REQ-EXP-041/042). Der Kill-Switch läuft über `options.enabled` mit `isGoodnotesExportEnabled(env)` (REQ-EXP-051). Das Profil steht in `options.profile` (REQ-EXP-050).
  - Dateiname über `exportFilename()` (REQ-EXP-080).
  - `pageBackgrounds()` liefert die Hintergründe für pdf-export.
- `@gng/pdf-export`: `renderInkPdf(doc, { backgrounds, stampNotice })` (REQ-EXP-060/064), `strokeOutlineMm()` für die Vorschau, `FALLBACK_NOTICE_DE` (Text aus REQ-EXP-063).
- Die Struktur des Profils `gn7-schema24` ist unverändert. Ein Golden-Strukturvergleich läuft als Test (REQ-EXP-071).

**Umsetzungsstand Phase 2 (2026-11-27, ungetestet auf dem iPad):**
- Mathe im Export: `renderInk` ruft vor `layout()` `await loadMathSupport()` auf (einmal, gecacht), damit Export und Vorschau übereinstimmen. Layout-Warnungen werden als `ExportOutput.exportWarnings` im Vertragsformat geliefert (`unsupported_tex` → `math_unsupported`, `missing_glyph`, `overflow`); sie werden noch nicht in der Datenbank gespeichert.
- Profil-Metriken: `glyphs.build` berechnet `computeProfileMetrics` aus den Kontrollsätzen (Set `saetze`) und speichert sie in `glyph_libraries.metrics.profile` (jsonb, keine Migration). Export (`buildEngineParams`) und Vorschau (`toEngineParams`) mischen `profileMetricsToParams` ein: Wortabstand, Zeilen-Drift und Strichbreite („mittel“ = gemessene Breite). Die Stil-Regler des Profils haben Vorrang; fehlt `profile`, bleibt alles wie bisher.
- Regler „Wortabstand“ (`spacingScale`): wirkt jetzt über `wordSpacingMm` (skaliert gemessenen bzw. Standardabstand 1,1 · x-Höhe).
- Stiftbreite „fein“ im Export 0,35 mm (wie die Vorschau, vorher 0,3).
- `@gng/pdf-export/outline` (Kontur ohne pdf-lib) für die Web-Vorschau; pdf-lib liegt nicht mehr im Haupt-Chunk.

**Umsetzungsstand Phase 3, Wave 1 (2026-11-28, ungetestet auf dem iPad):**
- REQ-EXP-032: Der Writer bettet ein Arbeitsblatt-PDF genau einmal ein (ein Anhang-Event mit `pageRange {first: 1, count: pageCount}`). Jede Seite zeigt per Layer-`pdfPage` (= `pageIndex + 1`) auf ihre PDF-Seite. `pageCount` kommt vom Aufrufer (`loadWorksheet`) und wird nicht gegen das PDF geprüft, das Backend muss es aus dem normalisierten PDF setzen. [U] Die Semantik `pageRange` pro Anhang ist gegen einen echten GoodNotes-Export mit mehrseitigem Import-PDF nicht geprüft.
- REQ-EXP-033: Dedupe über `backgroundKey` (`worksheet:<id>` bzw. Papierparameter), das Arbeitsblatt wird einmal geladen.
- REQ-EXP-060: `renderInkPdf` bettet jede (Quell-PDF, Seite) nur einmal ein, auch gemischt mit Papier-Zusatzseiten. Producer/Creator `eigenhand`, kein Autor (REQ-EXP-064).
- Tests: `packages/goodnotes/test/worksheet-export.test.ts` (AK-EXP-7 mit echtem 3-seitigem PDF; gemischt [ruled, ws1, squared, ws0, ws2, ruled] → 3 Anhänge, `pdfPage` [1,2,1,1,3,1]), `packages/pdf-export/test/worksheet-pdf.test.ts`.

## 3. `.goodnotes`-Writer

### 3.1 Container

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-EXP-001 | Der Writer erzeugt ein ZIP (Deflate, UTF-8-Dateinamen, keine Extra-Felder) mit `fflate`. Die Einträge folgen der Reihenfolge echter Exporte: `schema.pb`, `document.info.pb`, `index.notes.pb`, `index.attachments.pb`, `index.events.pb`, `notes/<UUID>`, `attachments/<UUID>`, `thumbnail.jpg`. | MUSS | 0 |
| REQ-EXP-002 | Alle `.pb`-Dateien sind Folgen von varint-Länge plus Protobuf-Nachricht. Kodiert wird mit `@bufbuild/protobuf` und eigenen `.proto`-Definitionen in `packages/goodnotes/proto/`, die aus der Recherche und Golden Files abgeleitet sind. | MUSS | 0 |
| REQ-EXP-003 | Der Writer schreibt Dateien im **Schema-24-Stil** (`schema.pb`, Feld 1 = 24). Die Schemaversion ist pro Writer-Profil konfigurierbar (siehe §3.6). | MUSS | 0 |
| REQ-EXP-004 | Der Suchindex (`index.search.pb`, `search/*`) wird weggelassen oder leer geschrieben. | MUSS | 0 |
| REQ-EXP-005 | `thumbnail.jpg` zeigt die erste Seite verkleinert (Hintergrund plus Striche, ca. 400 px Breite). | SOLL | 1 |

### 3.2 IDs und Ereignislog

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-EXP-010 | Alle Objekt-IDs (Dokument, Seite, Notes-Datei, Anhang, Strich) sind UUIDv5, abgeleitet aus `export.id` und einem stabilen Objektpfad. So ist der Export reproduzierbar. Die Notes-ID-Konvention (Seiten-ID + 1) aus der Recherche wird eingehalten. | MUSS | 0 |
| REQ-EXP-011 | `index.events.pb` enthält für jedes Objekt die nötigen Events: Dokument (30), Seite (54), Seiteneinfügung, Link und Ink-Datei (10/102/104), Anhang hinzugefügt (6), Papier-Layer (2). Jedes Event trägt Zeitstempel, Event-UUID, Geräte-ID, einen Lamport- bzw. HLC-Zähler und einen Versionsstempel. | MUSS | 0 |
| REQ-EXP-012 | Die Seitenreihenfolge kommt aus den Page-Order-Events. Diese stehen in derselben Reihenfolge wie `InkDocument.pages`. | MUSS | 0 |
| REQ-EXP-013 | Eine „notes version“ wird immer gesetzt. Fehlt sie, kann der Cloud-Sync später Inhalte löschen (Recherche 01, §1.2). | MUSS | 0 |
| REQ-EXP-014 | Die Geräte-ID ist pro Installation konstant (Konfiguration `GOODNOTES_DEVICE_ID`) und als Generator-Gerät erkennbar. | SOLL | 1 |

### 3.3 Striche

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-EXP-020 | Jeder `Stroke` wird als Element-Datensatz (Typ 7) geschrieben, mit Stifttyp **0 (Kugelschreiber)**, ohne Highlighter-Flag, Farbe als **RGBA float32** (0.0–1.0) und z-Ordnung gleich der Reihenfolge im InkDocument. | MUSS | 0 |
| REQ-EXP-021 | Die Geometrie wird als TPL-Paket kodiert (Formatstring für Kugelschreiber `vuA(v)A(S(uu))A(S(uuuu))vA(f)`): Startpunkt und Segmente als quadratische Kurven aus Kontroll- und Endpunkt. Die Kurven glättet `ink-core`, aus den Punkten werden quadratische Segmente nach Catmull-Rom- oder Mittelpunktverfahren. | MUSS | 0 |
| REQ-EXP-022 | **Eine Breite pro Strich:** Median der druckabhängigen Breite des Strichs. Für die Breitenwerte gelten Mindest- und Höchstwerte (Profil „Kugelschreiber fein/mittel/dick“). | MUSS | 0 |
| REQ-EXP-023 | Die Geometrie wird mit LZ4 komprimiert und im Apple-Framing **`bv41`** gerahmt: `bv41` + uint32 unkomprimierte Länge + uint32 gespeicherte Länge + Payload, Blöcke ≤ 32 KiB, Abschluss `bv4$`. Ist die Kompression nicht kleiner, wird der Block als `bv4-` unkomprimiert geschrieben. Das Framing ist eine eigene Implementierung (`packages/goodnotes/src/lz4/bv41.ts`), die LZ4-Blockkompression kommt aus einer TS-Bibliothek. | MUSS | 0 |
| REQ-EXP-024 | Koordinaten: Ursprung **oben links**, Einheit = **PDF-Punkte × 11/6**. Die Umrechnung von mm lautet `u = mm / 25.4 * 72 * 11 / 6` und steht zentral in `ink-core` (`mmToGoodnotesUnits`). | MUSS | 0 |
| REQ-EXP-025 | Ein Strich mit mehr als N Punkten (Startwert 2000) wird vor dem Schreiben mit Ramer-Douglas-Peucker vereinfacht, Toleranz ≤ 0,05 mm. | SOLL | 1 |
| REQ-EXP-026 | Pro Seite gilt eine Obergrenze für Striche (Startwert 20 000). Darüber wird der Export mit verständlicher Fehlermeldung abgelehnt. | SOLL | 1 |

### 3.4 Hintergründe

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-EXP-030 | Jeder Seitenhintergrund ist ein **eigenes PDF**, eingebettet als `attachments/<UUID>` mit Anhang-Event und Papier-Layer-Event. GoodNotes-eigene Vorlagen (Essentials) werden **nicht** verwendet oder mitgeliefert. | MUSS | 0 |
| REQ-EXP-031 | Papier (leer, liniert, kariert, gepunktet, Lineaturen) erzeugt `packages/paper` mit `pdf-lib` als Vektor-PDF. Die Seitengröße kommt aus der `MediaBox` (A4 = 595,28 × 841,89 pt). | MUSS | 1 |
| REQ-EXP-032 | Ein importiertes Arbeitsblatt wird **einmal** als Anhang eingebettet. Jede Seite zeigt per `pageRange` auf ihre PDF-Seite. Fotos werden vorher zu einem entzerrten Bild-PDF umgewandelt (siehe [05](05-seiten-und-arbeitsblaetter.md)). | MUSS | 3 |
| REQ-EXP-033 | Gleiche Papierhintergründe (gleiche Parameter) werden pro Dokument dedupliziert und nur einmal eingebettet. | SOLL | 1 |

### 3.5 Unabhängiger Reader und Validator

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-EXP-040 | `GoodNotesReader` ist eine **eigenständige Implementierung** im selben Paket. Er nutzt keinen Code des Writers außer den `.proto`-Definitionen und parst ZIP, Protobuf, `bv41`/LZ4 und TPL. | MUSS | 0 |
| REQ-EXP-041 | Nach jedem Schreiben läuft die Validierung:<br>– Archiv lesbar, alle referenzierten Einträge vorhanden<br>– jede Seite hat ein Seiten-Event, ein Papier-Event und eine Notes-Datei<br>– jeder Anhang hat ein Anhang-Event<br>– Strichanzahl je Seite gleich der im InkDocument<br>– Koordinaten-Roundtrip-Abweichung ≤ 0,1 mm (nach Vereinfachung)<br>– Schemaversion wie konfiguriert | MUSS | 0 |
| REQ-EXP-042 | Schlägt die Validierung fehl, wird **nie** eine `.goodnotes`-Datei ausgeliefert. Dann greift automatisch der PDF-Fallback (§4), und der Fehler wird mit Export-ID geloggt. | MUSS | 1 |
| REQ-EXP-043 | Der Reader kann auch echte GoodNotes-Exporte lesen. Daraus entstehen Golden-File-Vergleiche (§5) und später der Import eigener Notizen (Phase 5). | SOLL | 1 |

### 3.6 Writer-Profile und Feature-Flag

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-EXP-050 | Writer-Profile kapseln alle versionsabhängigen Werte (Schemaversion, Event-Typen, Feldbelegungen), z. B. `gn7-schema24`. Das aktive Profil ist konfigurierbar. | MUSS | 1 |
| REQ-EXP-051 | Ein Betreiber-Schalter `GOODNOTES_EXPORT_ENABLED` erzwingt global den PDF-Fallback, etwa nach einem App-Update, das den Import bricht. | MUSS | 1 |

## 4. PDF-Fallback

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-EXP-060 | `PdfExporter` (Paket `packages/pdf-export`, `pdf-lib`) erzeugt pro Seite den Hintergrund (Papier-PDF oder Arbeitsblattseite eingebettet) und darüber die Striche als **gefüllte Vektorkonturen**. Die Konturen kommen aus den Punkten mit Druck (perfect-freehand-ähnlich, gleiche Funktion wie die Vorschau). | MUSS | 1 |
| REQ-EXP-061 | Optisch sind PDF und `.goodnotes` gleichwertig: gleiche Positionen, gleiche Farbe, Breite höchstens ±10 %. | SOLL | 1 |
| REQ-EXP-062 | Der Nutzer kann PDF auch **bewusst** wählen (Export-Dialog: „GoodNotes (editierbar)“ / „PDF (überall lesbar)“). | MUSS | 1 |
| REQ-EXP-063 | Beim automatischen Fallback zeigt die UI einen **sichtbaren Hinweis**: „Die Datei wurde als PDF erstellt, weil der GoodNotes-Export gerade nicht verfügbar ist. Die Schrift ist darin nicht als Stiftstrich bearbeitbar.“ In `exports.fallback_reason` steht der Grund. | MUSS | 1 |
| REQ-EXP-064 | Als Metadaten bekommt das PDF Titel und Producer `eigenhand`. Persönliche Daten wie Profilname landen nicht in den Metadaten. | MUSS | 1 |

## 5. Golden Files und Regression

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-EXP-070 | In `packages/goodnotes/fixtures/golden/` liegen echte Exporte aus der jeweils aktuellen GoodNotes-Version: leer, liniert, kariert, eine importierte PDF, eine Seite mit wenigen Kugelschreiber-Strichen. Pro Fixture sind App-Version und Plattform notiert. | MUSS | 0 |
| REQ-EXP-071 | Ein Strukturvergleich (`bun test`) gleicht erzeugte Dateien mit den Golden Files ab, Event für Event und Feld für Feld. Variable Werte (UUIDs, Zeitstempel, Zähler) werden dabei normalisiert. | MUSS | 1 |
| REQ-EXP-072 | Snapshot-Tests: ein festes InkDocument mit festem Seed ergibt byte-identische Ausgabe (außer dem ZIP-Zeitstempel, der fest gesetzt wird). | MUSS | 1 |
| REQ-EXP-073 | Für jede neue GoodNotes-Version gibt es eine manuelle Checkliste auf dem Gerät: Import über Safari-Download und über die Dateien-App, Lasso, Teil-Radieren, Umfärben, Speichern und Wiederöffnen, iCloud-Sync auf ein zweites Gerät, Import in GoodNotes Web. Das Ergebnis kommt in die Kompatibilitätsmatrix (§7). | MUSS | 0 |

## 6. Auslieferung

| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-EXP-080 | Dateiname: `<Dokumenttitel>_<JJJJ-MM-TT>.goodnotes` bzw. `.pdf`. Der Titel wird bereinigt (keine `/\:*?"<>|`, max. 80 Zeichen, Umlaute bleiben). Fehlt ein Titel, heißt die Datei `Notiz_<JJJJ-MM-TT>`. | MUSS | 1 |
| REQ-EXP-081 | Der Download kommt über die API (`GET /exports/:id/file`) mit `Content-Type: application/octet-stream` und `Content-Disposition: attachment; filename*=UTF-8''…`. So verhindern wir, dass Safari die Datei als `.zip` speichert. | MUSS | 0 |
| REQ-EXP-082 | Auf iPadOS bietet die UI zuerst **„Teilen …“** (Web Share API mit `File`) an, damit der Nutzer direkt „In Goodnotes öffnen“ wählen kann. Daneben steht immer ein normaler Download-Button. Kann der Browser keine Dateien teilen, entfällt der Teilen-Button. | MUSS | 1 |
| REQ-EXP-083 | Eine kurze, bebilderte Anleitung erklärt die Importwege: Teilen → Goodnotes, Dateien-App → in GoodNotes importieren. | SOLL | 1 |
| REQ-EXP-084 | Exportdateien liegen in MinIO (`exports/<account>/<export-id>`) und werden nach **7 Tagen** gelöscht. Danach lassen sie sich aus dem Dokument neu erzeugen. | MUSS | 4 |
| REQ-EXP-085 | Mehrere Dokumente lassen sich zusammen als ZIP herunterladen. | KANN | 5 |

## 7. Kompatibilitätsmatrix

Wird bei jedem Gerätetest gepflegt. ✅ = geprüft ok, ⚠️ = Einschränkung, ❌ = kaputt, – = nicht getestet.

| App-Version | Plattform | Writer-Profil | Import | Lasso | Radieren | Umfärben | Sync | Geprüft am | Bemerkung |
|---|---|---|---|---|---|---|---|---|---|
| 7.0.60 | macOS | (goodnotes-codec, Fremdbericht) | ✅ | – | – | – | – | – | Laut Recherche 01, von uns nicht geprüft |
| 7.1.36 | iPadOS (iPad 9. Gen.) | `gn7-schema24` | ✅ | ✅ | ✅ (Strich-, Standard-, Präzisionsradierer) | ✅ | – | 2026-11-27 | Phase-0-Spike (Commit `e102160`). Weiterschreiben und Wiederöffnen ✅. Papier-Korrektur (randlos, Karo-Ausrichtung) nachgeprüft ✅. Sync nicht getestet |
| aktuell | Web | `gn7-schema24` | – | – | – | – | – | – | Testumgebung ohne iPad |

## 8. Akzeptanzkriterien

1. **AK-EXP-1 (Phase 0):** Eine erzeugte `.goodnotes`-Datei wird auf einem iPad mit aktueller GoodNotes-Version importiert:
   - eine A4-Seite mit eigenem Karo-PDF, 50 Kugelschreiber-Striche, schwarz
   - Striche lassen sich per Lasso auswählen, verschieben, teilweise radieren und umfärben
   - nach Schließen und Wiederöffnen ist alles unverändert
2. **AK-EXP-2:** Ein Dokument mit 10 Seiten und je ca. 1500 Strichen wird in **≤ 5 s** exportiert (Worker, Referenzhardware gemäß [10](10-nichtfunktional.md)).
3. **AK-EXP-3:** `GoodNotesReader` liest jede vom Writer erzeugte Datei. Die Validierung erkennt jeden absichtlich eingebauten Fehler (fehlendes Anhang-Event, falsche Strichanzahl, kaputter `bv41`-Block), getestet als Negativtests.
4. **AK-EXP-4:** Bei gesetztem `GOODNOTES_EXPORT_ENABLED=false` entsteht ein PDF, und die UI zeigt den Fallback-Hinweis.
5. **AK-EXP-5:** Ein InkDocument mit festem Seed ergibt bei zwei Läufen byte-identische `.goodnotes`-Dateien.
6. **AK-EXP-6:** Das PDF ist in GoodNotes, Apple Vorschau und einem Browser-PDF-Viewer korrekt lesbar. Die Strichpositionen weichen höchstens 0,2 mm von der Vorschau ab.
7. **AK-EXP-7:** Ein Arbeitsblatt-PDF mit 3 Seiten erscheint in GoodNotes als 3 Seiten mit dem Original-Hintergrund, und das Arbeitsblatt ist nur einmal im Archiv.

## 9. Offene Fragen

- Übernimmt GoodNotes auf dem iPad das Schema-24-Profil genauso wie auf dem Mac? (Phase-0-Spike)
- Akzeptiert das Share-Sheet von iPadOS eine per Web Share API geteilte `.goodnotes`-Datei mit „In Goodnotes öffnen“?
- Indexiert GoodNotes die importierten Striche nachträglich für die Handschriftsuche?
- Welche Breiten-Kodierung genau (float32-Bits) entspricht den Strichstärken in der GoodNotes-UI? Das wird über Golden Files kalibriert.
- Ab wie vielen Strichen pro Seite wird GoodNotes langsam?
- Rechtliche Prüfung (AGB § 3.4, Interoperabilität nach § 69e UrhG) vor dem öffentlichen Start.

## Umsetzungsstand Schrift & Layout (Backend)

Der Export-Snapshot enthält das Dokument-Layout (`snapshot.layout`); der Worker reicht es als `ExportInput.layout` an die Export-Pipeline. Die Export-Pipeline mischt über `resolveLayoutOptions` (Engine) und setzt `r.target` (Ränder/Raster) ein; `ignored`/`adjusted` stehen nur in der Job-Ausgabe (`layoutNotes`), nicht im Export-Vertrag. Ohne Layout ist das Ergebnis bitgleich zu vorher.
