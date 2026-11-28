# 05 – Seiten, Papier & Arbeitsblätter

> **Status:** Entwurf, Papier umgesetzt (Phase 1/2) · **Stand:** 2026-11-28 (UI §6 neu gefasst, siehe 01 §5.5; Phase 3 Wave 1: Import, Entzerrung, Feldvorschläge §4–5, ADR-0018) · **Verwandt:** [Render-Engine](04-render-engine.md) · [Export](06-export.md) · [UX Arbeitsblatt-Modus](01-ux-ui.md#55-arbeitsblatt-modus) · [Recherche 04 Arbeitsblätter](../research/04-arbeitsblaetter.md) · [Recherche 01 Dateiformat](../research/01-goodnotes-dateiformat.md) · [Datenmodell](08-datenmodell.md)

## 1. Pakete
- `packages/paper`: Papierdefinitionen als **Geometrie** (Linien und Raster in mm) und als **PDF-Hintergrund** (`pdf-lib`). Isomorph.
- `packages/worksheet`: Import, Normalisierung und Feldvorschläge für Arbeitsblätter. Die Rasteranalyse läuft im Worker, die Vektoranalyse auch im Browser.

## 2. Formate
| Format | Größe (mm) | Ausrichtung |
|---|---|---|
| A4 | 210 × 297 | hoch / quer |
| A5 | 148 × 210 | hoch / quer |
| Arbeitsblatt | aus der PDF-`MediaBox` bzw. dem Foto-Seitenverhältnis, auf A4 normalisiert | wie Quelle |

- **REQ-PAP-001 (MUSS, 1):** A4 und A5, jeweils hoch und quer. Standard ist A4 hoch.
- Ränder: Liniert und kariert haben standardmäßig einen **Korrekturrand** rechts (wie Schulhefte). Ein- und ausschaltbar, Breite 15 mm (A4) bzw. 12 mm (A5). Der linke Satzspiegel beginnt bei 15 mm (A4).

## 3. Lineaturen
Die Maße orientieren sich an deutschen Schulheft-Lineaturen. **Sie sind [U] unsicher und vor der Umsetzung an echten Heften nachzumessen** (Hersteller weichen leicht voneinander ab). Alle Werte sind in `packages/paper/src/lineaturen.ts` konfigurierbar.

**Randlos und am Blatt ausgerichtet** (Phase-0-Gerätetest, 2026-11-27):
- Karo und Linien laufen wie bei GoodNotes **bis an den Blattrand**.
- Karo-Linien liegen bei Vielfachen der Kästchengröße, gemessen ab der linken oberen Blattecke.
- `marginMm > 0` zeichnet zusätzlich eine senkrechte **Randlinie** (Heftrand), verkürzt aber keine Linien.
- `paperGeometry()` liefert die Linienlagen. Das PDF wird daraus gezeichnet, und die Engine rastet auf dieselben Werte ein (eine Quelle der Wahrheit).

| ID | Name / Klasse | Aufbau | Maße (Zeilenhöhe; Mittelband) | Engine-x-Höhe |
|---|---|---|---|---|
| `lin1` | Lineatur 1 (Kl. 1) | 4-Linien-System, farbiges Mittelband | Ober-/Mittel-/Unterband je ca. 5 mm + 4 mm Zwischenraum | 5 mm |
| `lin2` | Lineatur 2 (Kl. 2) | 4-Linien-System | Bänder je ca. 4 mm + 4 mm Zwischenraum | 4 mm |
| `lin3` | Lineatur 3 (Kl. 3) | Zeilen mit Hilfslinie (Mittelband) | Zeilenabstand ca. 9 mm; Mittelband ca. 3,5 mm | 3,5 mm |
| `lin4` | Lineatur 4 (Kl. 4) | einfache Linien | Zeilenabstand 9 mm | ca. 3,2 mm |
| `lin27` | „Erwachsene“ (z. B. Lineatur 27/28) | einfache Linien | Zeilenabstand 8 mm (Variante 7 mm) | ca. 2,8 mm |
| `karo5` | Kariert (Lineatur 22/26) | Kästchen | 5 × 5 mm | 3 mm (Zeile = 2 Kästchen) |
| `dots5` | Gepunktet | Punktraster | 5 mm | 3 mm |
| `blank` | Leer | – | virtuelles Raster 9 mm | Profil-Median |

> **Umsetzung (Phase 1, 2026-11-27):** `packages/paper/src/lineaturen.ts` (`LINEATUREN`, alle Werte [U]). Ergebnis in mm: pitch / Mittelband / Ober- / Unterband / Engine-x-Höhe: L1 19 / 5 / 5 / 5 / 5 (Band getönt); L2 16 / 4 / 4 / 4 / 4 (getönt, Annahme); L3 9 / 3,5 / – / – / 3,5; L4 9 / – / – / – / 3,2; adult 8 / – / – / – / 2,8. Die Grundlinien liegen auf Vielfachen des Pitch, die oberste Linie der ersten Zeile ≥ 20 mm. `paperGeometry()` liefert bei `ruled` zusätzlich `lines[]` (Grundlinie plus Hilfslinien), `xHeightMm` und `lineatur`. `defaultMarginsMm(size)`: oben 20, unten 10, links/rechts 15 mm (A4) bzw. 12 mm (A5, [U]). **Farben:** Die Spec-Werte aus REQ-PAP-004 sind als Konstanten vorhanden, aber **nicht aktiv**. Es gelten weiter die blasseren, auf dem iPad abgenommenen Phase-0-Farben (Linien 0,15 mm, Hilfslinien 0,1 mm, Mittelband `#E8EEF9`). Darüber wird nach der iPad-Abnahme entschieden. Das Aussehen von L1–L3 im PDF ist noch nicht visuell geprüft.
>
> **Umsetzungsstand Phase 2 (2026-11-27):**
> - `@gng/paper` ist aufgeteilt: `@gng/paper/geometry` (`paperGeometry`, `defaultMarginsMm`, `LINEATUREN`, Farben; **ohne pdf-lib**, für Web-Bundle und Engine) und `@gng/paper/pdf` (`renderPaperPdf`). Der Hauptexport `@gng/paper` re-exportiert beides, bestehende Importe bleiben gültig. Die Engine importiert nur noch `@gng/paper/geometry`.
> - REQ-PAP-004 aktivierbar: `renderPaperPdf(spec, size, { colors })` mit `PaperColors`; Konstanten `PAPER_COLORS_PHASE0` (Standard, `DEFAULT_PAPER_COLORS`) und `PAPER_COLORS_SPEC` (#9BB5E0 / Band #E8EEF9 / 0,2 mm / Rand #EE9999 0,3 mm; Hilfslinien 0,1 mm angenommen, die Spec nennt keinen Wert). **Standard bleibt Phase 0**, bis der Inhaber nach dem iPad-Vergleich entscheidet. Die Standard-PDF-Bytes sind unverändert (Hash-Test).
> - Die Engine kennt das Kästchenraster jetzt als `Row.grid` (Zelle, Ursprung) aus `paperGeometry()`; schriftliches Rechnen rastet darauf ein ([04 §6](04-render-engine.md#6-mathe-layout)).

- **REQ-PAP-002 (MUSS, 1):** Alle Papiertypen der Tabelle stehen zur Verfügung. Jedes Profil hat eine Standardlineatur, abgeleitet aus der Klassenstufe und änderbar.
- **REQ-PAP-003 (MUSS, 1):** Die Papiergeometrie liegt als Datenstruktur vor:
  ```ts
  interface PaperGeometry {
    sizeMm: [number, number];
    writingArea: Rect;
    lines?: { baselineY: number; guides?: { ascender?: number; xHeight?: number; descender?: number } }[];
    grid?: { pitchMm: number; originMm: [number, number]; kind: "square" | "dot" };
  }
  ```
- **REQ-PAP-004 (MUSS, 1):** Der PDF-Hintergrund wird aus derselben Geometrie erzeugt: Linienfarbe `#9BB5E0` (Karo/Linien), Mittelband `#E8EEF9`, Linienstärke 0,2 mm, Rand-Linie `#E99` 0,3 mm. Es gibt keine GoodNotes-internen Vorlagen (siehe [Recherche 01 §1.4](../research/01-goodnotes-dateiformat.md)).
- **REQ-PAP-005 (SOLL, 1):** Papierfarbe weiß oder „Recycling“ (`#F7F3E8`).

## 3a. Zeilenraster pro Dokument
- **REQ-PAP-006 (MUSS, 2):** Schrift und Zeilenraster lassen sich pro Dokument einstellen (`DocumentLayout.text`, Engine: `PaperTarget.rows`), abhängig vom Papiertyp. Nicht anwendbare Felder werden ignoriert und gemeldet.

| Papier | wirkt | ignoriert |
|---|---|---|
| leer | x-Höhe (1,5–8 mm), Zeilenabstand-Faktor (×0,7–3 auf max(9 mm, 2,8 · x-Höhe)), Absatzabstand frei in mm | `karoCells`, `lineStep` |
| gepunktet | x-Höhe, Zeilenabstand; Grundlinie bleibt auf einer Punktreihe: Schritt = max(1, round(Basis · Faktor / Punktabstand)) Punkte, Basis = max(2 Punkte, 2,8 · x-Höhe) bei gesetzter x-Höhe, sonst 2 Punkte; Absatzabstand auf ganze Punkte gerundet | `karoCells`, `lineStep` |
| kariert | `karoCells` 1 = x-Höhe 0,6 · Kästchen (bisher), 2 = x-Höhe 1 Kästchen (Schulschrift); Zeilenabstand (karoCells + 1 + freie Kästchen) · `lineStep` Kästchen, also 3/6 bzw. 4/8 Kästchen; Grundlinie immer auf einer Kästchenlinie, schriftliches Rechnen bleibt im Kästchenraster; Absatzabstand auf ganze Kästchen gerundet | `xHeightMm`, `lineSpacing` |
| liniert | `lineStep` 2 = jede zweite Papierlinie; Größe aus Lineatur bzw. Profil; Absatzabstand auf ganze Linien gerundet | `xHeightMm`, `lineSpacing`, `karoCells` |

Ränder (`margins.*`) gelten auf jedem Papier statt `defaultMarginsMm`; der Heftrand (`marginMm`) und das Einrasten des linken Textbeginns auf eine Kästchenlinie bleiben. Seitenumbruch und Überlauf funktionieren mit allen Kombinationen (Grenzwerte getestet). [U] Ob 2 Kästchen = x-Höhe 1 Kästchen dem Schulgebrauch entspricht, ist am Heft zu prüfen.

## 4. Arbeitsblatt-Import

### 4.1 Quellen
- **REQ-PAP-010 (MUSS, 3):** PDF (digital oder gescannt), bis 20 Seiten und 25 MB.
- **REQ-PAP-011 (MUSS, 3):** Fotos (JPEG, HEIC, PNG) über `<input type="file" accept="image/*" capture="environment">` oder per Upload, bis 15 MB pro Bild. Mehrere Fotos ergeben ein mehrseitiges Arbeitsblatt.
- ~~HEIC wird serverseitig nach JPEG konvertiert (`sharp` mit libheif).~~ Ersetzt durch [ADR-0018](../architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md): Die mitgelieferte libheif von sharp kann nur AVIF. Der Browser wandelt HEIC vor dem Upload in JPEG um, der Server lehnt HEIC/HEIF per Magic Bytes ab (415). Die EXIF-Orientierung wird angewandt, danach werden die EXIF-Daten **entfernt** (Datenschutz: GPS).

### 4.2 Normalisierung von Fotos
1. **Eckenerkennung (Vorschlag):** Graustufen, Blur, Canny, größte konvexe 4-Eck-Kontur (~~opencv.js im Browser~~ im Worker über `@techstark/opencv-js`, ADR-0018; der Browser zeigt nur den Vorschlag an).
2. **4-Punkt-Entzerrung (REQ-PAP-012, MUSS, 3)** (Vertrag `RectifyBody`: Ecken **normiert 0–1** relativ zum EXIF-gedrehten Original, unabhängig von der Vorschaubreite; Optionen `target` a4|a4_landscape|auto, `scanLook`): Die Ecken lassen sich mit Lupe verschieben, sie sind immer manuell korrigierbar. Danach `warpPerspective` auf das Zielseitenverhältnis (Standard A4, 300 dpi, also 2480 × 3508 px).
3. **Aufbereitung:** Beleuchtungsausgleich (Hintergrund-Division), optional „Scan-Look“ (adaptive Threshold) für den Hintergrund. Das Original bleibt erhalten.
4. Das Ergebnis wird als Bild-PDF eingebettet (1 Seite pro Foto, JPEG Qualität 85).

### 4.3 Digitale PDFs
- Das Original-PDF wird unverändert als Hintergrund eingebettet. Jede Seite referenziert ihre PDF-Seite ([06](06-export.md)).
- Seiten ohne Text- und Vektorinhalt (Scans) werden für die Felderkennung wie Fotos (Rasterpfad) behandelt, aber nicht entzerrt.

## 5. Feldvorschläge (ohne KI)
- **REQ-PAP-020 (MUSS, 3):** Die Vorschläge kommen aus zwei Pfaden, deren Ergebnisse zusammengeführt und dedupliziert werden (IoU > 0,6 zählt als Duplikat).

**Vektorpfad (digitale PDFs)** – über `pdfjs-dist` `getOperatorList()` und `getTextContent()`:
- Horizontale Linien (Pfad mit Δy ≈ 0, Länge > 15 mm) werden zu Feld `line`, die Höhe ist der Zeilenabstand darüber, max. 9 mm.
- Unterstrich-Folgen im Text (`____`, `……`, `. . .`) werden zu `line` über der Textbreite.
- Rechtecke (re-Operator oder geschlossene 4-Punkt-Pfade) ab 5 × 5 mm werden zu `box`. Kleine Rechtecke unter 8 mm, nebeneinander, gelten als Ankreuz- oder Ziffernkästchen (Typ `box`, `singleChar: true`).
- Tabellen (Raster aus Linien) werden zu einer `box` je Zelle, Zellen mit Text bleiben ausgeschlossen.

**Rasterpfad (Fotos, Scans)** – über opencv.js (im Worker per `@techstark/opencv-js` unter Bun, ADR-0018; ~~alternativ im Browser~~):
- Binarisierung (adaptive), morphologisches Opening mit horizontalem Kernel (≥ 15 mm) ergibt Linien. Vertikaler Kernel plus Konturen ergeben Kästchen und Tabellen.
- Karo- und Linienmuster des Arbeitsblatts (Projektionsprofil bzw. FFT) werden als Raster `grid` am Arbeitsblatt hinterlegt. Die Engine kann dann auf das echte Raster schreiben.
- Freiflächen: Weißraum-Rechtecke ab 30 × 10 mm unter einem Textblock, der mit einer Ziffer oder einem Buchstaben plus `)` bzw. `.` beginnt, werden zu `area` (niedrige Konfidenz).

```ts
interface FieldSuggestion {
  id: string; page: number;
  kind: "line" | "box" | "area";
  rectMm: Rect;               // Seitenkoordinaten in mm
  baselineMm?: number;        // für line
  singleChar?: boolean;
  confidence: number;         // 0..1
  source: "vector" | "raster";
}
```
**Abbildung auf Feldarten (Vertrag `FieldKind` = DB-Enum `line | box | gap | grid_area | free`, festgelegt in Wave 0 der Phase 3):**

| `FieldSuggestion.kind` | `FieldKind` | Regel |
|---|---|---|
| `line` | `line` | freistehende Linie sowie Unterstrich-/Punktfolge mit Länge ≥ 60 mm |
| `line` (Unterstrich-Folge im Fließtext) | `gap` | kürzere Folge (< 60 mm), eingebettet in eine Textzeile (Lückentext); Rect = Textzeilenhöhe über der Folge |
| `box` | `box` | Rechteck/Zelle; `singleChar` entfällt als Feld, die Engine behandelt Kästchen mit Breite < 8 mm als Einzelzeichen |
| `area` | `grid_area` | Freifläche, unter der ein Karo-/Linienraster erkannt wurde (`linePitchMm` gesetzt) |
| `area` | `free` | Freifläche ohne Raster |
| `source: vector | raster` | `source: detected` | der Pfad wird nicht gespeichert; manuell angelegte Felder haben `source: manual` |

`baselineMm` entfällt: Die Grundlinie eines `line`-Feldes ist die Feldunterkante. `confidence` (0..1) bleibt, `status` startet bei erkannten Feldern als `suggested`, bei manuellen als `confirmed`. Einrastkandidaten (REQ-PAP-033) liefert `GET /worksheets/:id` je Seite als `pages[].snap` (`lines`: `{y,x1,x2}`, `boxes`: Rechtecke, alles in mm).

- **REQ-PAP-021 (MUSS, 3):** Die Erkennung läuft unter 2 s pro Seite (Worker). Die Vorschläge erscheinen mit `confidence`, Felder unter 0,5 werden gestrichelt dargestellt.

## 6. Feldeditor
- **REQ-PAP-030 (MUSS, 3):** Felder lassen sich anlegen (Rechteck aufziehen), verschieben, in der Größe ändern, im Typ ändern und löschen. Undo/Redo umfasst mindestens 50 Schritte.
- **REQ-PAP-031 (MUSS, 3):** Jedes Feld hat einen eigenen **Text** mit vollem Markup aus [03](03-texteingabe-und-markup.md). Die Vorschau aktualisiert sich live.
- **REQ-PAP-032 (MUSS, 3):** Die Reihenfolge der Felder (Nummerierung) folgt der Lesereihenfolge: oben nach unten, links nach rechts, mit Toleranz 3 mm. Sie lässt sich manuell ändern. „Text auf Felder verteilen“: Ein Text mit Zeilen `1: …`, `2: …` ordnet sich den Feldnummern zu (SOLL).
- **REQ-PAP-033 (SOLL, 3):** Snap: Feldkanten rasten an erkannte Linien und Kästchen ein (Toleranz 2 mm). Mit Alt bzw. 2-Finger-Halten lässt sich das Einrasten abschalten.
- **Umsetzung REQ-PAP-032:** reine Funktion `distributeFieldTexts(text, orderedFieldIds)` in `@gng/markup` (kein Endpunkt, läuft live im Client; Formate `1:`, `1)`, `1.` mit Uhrzeit-Schutz). Das Ergebnis geht per `PATCH /documents/:id` in `fieldTexts`.
- **UI (2026-11-28):** Die Bedienung steht in [01 §5.5](01-ux-ui.md#55-arbeitsblatt-modus). Der Feldeditor (Zeichnen, Verschieben, Größe, Art, Reihenfolge, „Felder neu erkennen“) liegt im Modus „Felder anpassen“, Texteingabe und „Text für mehrere Felder einfügen“ (REQ-PAP-032) im Modus „Ausfüllen“. „Bestätigen“ entfällt, der Export nimmt alle Felder außer `rejected`.
- **REQ-PAP-034 (MUSS, 3):** Überlauf: Passt der Text nicht ins Feld, erscheint er rot markiert. Lösungsangebote sind „kleiner schreiben“ (x-Höhe bis min. 2,2 mm) und „Feld vergrößern“. Vertrag: `fieldOptions: { [fieldId]: { xHeightMm } }` am Dokument (`MIN_FIELD_X_HEIGHT_MM` = 2,2); Überlauf je Feld als `FieldOverflow { fieldId, pageIndex, overflowChars, canShrink }` und Warnung `field_overflow` mit `fieldId`.
- Felder sind Teil des Dokuments, nicht des Arbeitsblatts. Dasselbe Arbeitsblatt kann mehrere Dokumente haben.

## 7. Mehrseitigkeit
- **REQ-PAP-040 (MUSS, 1):** Dokumente haben 1–n Seiten. Bei Papier-Dokumenten entstehen neue Seiten automatisch durch Überlauf oder manuell (`>>`).
- **REQ-PAP-041 (MUSS, 3):** Arbeitsblatt-Dokumente haben genau die Seiten der Quelle. Optional lassen sich **Zusatzseiten** (liniert oder kariert) anhängen, etwa für längere Antworten. Vertrag: `POST /documents` mit `background: { kind: "worksheet", worksheetId }` und `extraPages: { count (1–10), paper }`; später `POST /documents/:id/pages` (Arbeitsblattseite mit `pageIndex`, Papierseite mit `paper`).

## Umsetzungsstand Phase 3, Wave 1 (2026-11-28, Worker-Bibliothek, ungetestet auf dem iPad)
`@gng/worksheet` (nur Worker, [ADR-0018](../architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md)), alles in mm, Ursprung oben links:
- **§4.1/REQ-PAP-010/011:** `sniffType(bytes)` (Magic Bytes; HEIC/HEIF → `heic`, AVIF → `unknown`). `normalizePdf(bytes, {maxPages})` kopiert die Seiten in ein neues PDF, dabei fallen OpenAction, AA, AcroForm, Names (JavaScript, EmbeddedFiles), XFA, Metadaten und aktive Annotationen weg (REQ-NFR-022). Gegenprobe mit pdfjs. `normalizePhotos(images)` dreht nach EXIF, entfernt Metadaten, schreibt JPEG Q85 und ein Bild-PDF (Seite 210 mm breit). `photos[i].jpeg` ist die stabile Quelle für `rectify`.
- **§4.2/REQ-PAP-012:** `suggestCorners(image)` (Canny, größtes konvexes 4-Eck, Ecken normiert 0–1) und `rectify(image, corners, {target, scanLook})` (warpPerspective auf 2480 × 3508 px, Beleuchtungsausgleich per Hintergrund-Division, Scan-Look als adaptive Schwelle). `imagesToPdf(pages)` baut danach das Bild-PDF.
- **§5/REQ-PAP-020:** `analyzePage(pdf, i)` mit Vektorpfad (CTM-Tracking, Linien > 15 mm, Unterstrich-/Punktfolgen, Lückenkästen, Rechtecke und Tabellenzellen ohne Text, Ankreuzkästchen ab 2,5 mm auch gestrichelt, Karo → `grid_area`) und Rasterpfad (nur bei Seiten ohne Vektorlinien mit Bild oder ohne Text; 200 dpi, Glättung, adaptive Schwelle, Schräglage bis ±3° per Projektionsprofil, Opening, Zellen, Raster, Freiflächen unter Aufzählungszeilen). Merge mit IoU > 0,6 (Vektor gewinnt), Lesereihenfolge mit 3 mm Toleranz (`orderFields`), Snap-Kandidaten `snap.lines/boxes`. Die Abbildung auf `FieldKind` folgt der Tabelle in §5 (abgenommen). `singleChar` wird zusätzlich geliefert, aber nicht gespeichert.
- **Abbruch:** `createWorksheetThread()` führt die schweren Funktionen in einem Bun-Worker-Thread aus (`CallOptions {timeoutMs, signal}`, bei Timeout/Abbruch `terminate()`). Im Prozess gibt es zusätzlich `signal` in den Optionen (Prüfpunkte zwischen den Schritten).
- **Messung** (`bun packages/worksheet/scripts/measure.ts`, Windows-Host, 2026-11-28). Treffer = gleicher Typ und IoU ≥ 0,5:

| Gruppe | Treffer | FP | p50 / p95 je Seite Windows | p50 / p95 je Seite Linux (`oven/bun:1.4.4-slim`) |
|---|---|---|---|---|
| echte Blätter (9, 19 Seiten, alle digital) | 106/107 (99,1 %) | 4 (alle `free`, 0,21 je Seite) | 115 / 355 ms | 126 / 375 ms |
| synthetisch digital (6) | 72/72 (100 %) | 0 | 104 / 297 ms | 108 / 123 ms |
| synthetisch Scan (gedreht 0,5–1,5°, Rauschen) | 72/72 (100 %) | 0 | 1110 / 1164 ms | 859 / 909 ms |
| synthetisch Foto (Perspektive, Schatten; inkl. Eckenvorschlag + Entzerrung) | 72/72 (100 %) | 0 | 1923 / 2072 ms | 1707 / 1849 ms |

  RSS des gesamten Messlaufs: Windows ~700–790 MB, Linux ~1010 MB (ein Prozess, alle Gruppen nacheinander). Freiflächen auf digitalen Seiten (Entscheidung Hypervisor 2026-11-28): Rasterpfad mit 100 dpi nur für `free`, Konfidenz ≤ 0,4, verworfen bei Überlappung > 5 % mit einem Vektorfeld; das kostet ~100 ms je Seite.

  Einschränkungen der Messung: Die Wahrheit der echten Blätter wurde aus Vektordaten abgeleitet und am Bild geprüft. Der Vektor-Worker hat lokal dagegen abgeglichen, die Werte sind daher optimistisch (Gefahr der Überanpassung). Der synthetische Korpus stammt vom selben Team wie die Erkennung. Echte Scans, echte Fotos, Schreiblinien-, Karo- und Tabellenblätter aus fremder Hand fehlen. Die einzige echte Freifläche (Zeichenrahmen ohne Aufzählungszeile darüber) wird nicht gefunden. REQ-PAP-021 (< 2 s pro Seite) ist für PDFs und Scans erfüllt. Für Fotos inklusive Entzerrung liegt p95 bei 1,8–2,1 s, die Analyse allein bei etwa 1 s.

## Akzeptanzkriterien
- [ ] Für `karo5` auf A4 liegt die Kästchenlinie mit Index 10 bei y = Ursprung + 50 mm (±0,01 mm) in Geometrie und PDF.
- [ ] Das PDF eines leeren `lin4`-Blatts zeigt bei 100 % Zoom einen Zeilenabstand von 9 mm (Messung im PDF-Koordinatensystem).
- [x] Ein digital erzeugtes Test-Arbeitsblatt (Fixture mit 5 Unterstrich-Linien, 3 Kästchen, 1 Tabelle 3×2) liefert mindestens 5 `line`-, 3 `box`- und 6 Zellen-Vorschläge mit IoU > 0,8 zur Referenz.
- [x] Ein schräg fotografiertes Fixture-Blatt ergibt nach 4-Punkt-Entzerrung (Referenz-Ecken) Linien, die um weniger als 0,5° von der Horizontalen abweichen.
- [x] Ein Foto mit GPS-EXIF wird importiert, das gespeicherte Bild enthält keine EXIF-GPS-Daten.
- [ ] Text in einem `line`-Feld steht mit der Grundlinie auf der Feldunterkante (±0,5 mm).

## Offene Fragen
- Exakte Lineatur-Maße: Welche Hersteller- oder Norm-Referenz nehmen wir? Bis dahin nachmessen.
- ~~Ist opencv.js unter Bun im Worker stabil (WASM-Init, Speicher)?~~ Geklärt im Spike (2026-11-28): ja, Analyse im Worker ([ADR-0018](../architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md)).
- Sollen erkannte Raster des Arbeitsblatts die Schriftgröße automatisch bestimmen (z. B. kleine Kästchen bedeuten kleine Ziffern)?
