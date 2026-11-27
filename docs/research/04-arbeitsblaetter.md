# Recherche 04 – Arbeitsblätter einlesen & Antwortfelder vorschlagen (ohne KI)

> **Status:** Abgeschlossen (Recherche) · **Stand:** 2026-11-26 · **Verwandt:** [Spec 05 Seiten & Arbeitsblätter](../specs/05-seiten-und-arbeitsblaetter.md), [Architektur](../architecture/overview.md), [Archiv: KI-Anbindung](../archive/ki-anbindung.md)

Legende: **[V]** geprüft · **[U]** unsicher/eigene Einschätzung.

## Fazit
- **Digitale PDFs:** Linien, Rechtecke und Textpositionen lassen sich **exakt** aus den Vektordaten lesen. Das ist der präziseste Weg und kommt ohne Bildverarbeitung aus.
- **Fotos/Scans:** Eine 4-Punkt-Entzerrung (Ecken im UI ziehbar) und danach klassische Linien- und Kästchenerkennung liefern gute **Vorschläge**.
- **Die Semantik übernimmt der Nutzer:** Er wählt die Felder aus, korrigiert sie und fügt pro Feld Text ein. Eine KI ist dafür nicht nötig ([ADR-0004](../architecture/decisions/ADR-0004-keine-ki.md)).
- Alles ist in TypeScript machbar: `pdfjs-dist`, `@techstark/opencv-js` (WASM), `sharp`, `pdf-lib`.

## 1. Ingestion

### 1.1 PDF (digital erzeugt)
- **Rendern:** `pdfjs-dist` im Browser (Editor-Hintergrund) und im Worker (Thumbnails, Analyse). Im Export wird das **Original-PDF** als Seitenhintergrund eingebettet, nicht gerastert.
- **Vektordaten:** `page.getOperatorList()` liefert Pfad-Operatoren (`constructPath`, `rectangle`, `stroke`). Daraus ergeben sich:
  - horizontale Liniensegmente (Antwortlinien, Tabellenlinien), Rechtecke (Kästchen, Zellen) und Rasterflächen (Karo, Lineatur).
  - `page.getTextContent()` liefert Textpositionen, nützlich für „_____“-Unterstrich-Lücken und um die Aufgabennummern zu erkennen („1.“, „a)“).
  - Umrechnung in mm mit der PDF-Matrix: 1 pt = 25,4/72 mm. **[V, pdf.js-API]**
- **Gescannte PDFs** (nur Bild pro Seite) werden wie Fotos behandelt.

### 1.2 Fotos
- **Entzerrung:** Automatische Eckenerkennung als Vorschlag. Dafür Graustufen → Blur → Canny → größte 4-Eck-Kontur (OpenCV.js `findContours`, `approxPolyDP`). Danach `getPerspectiveTransform` + `warpPerspective` auf das Seitenverhältnis A4. **Der Nutzer kann die 4 Ecken immer korrigieren**, das ist robuster als jede Automatik.
- **Aufbereitung:**
  - Deskew per Hough-Linien oder Projektionsprofil.
  - Beleuchtungsausgleich durch Hintergrund-Division bzw. adaptive Threshold.
  - Die EXIF-Orientierung wird zuerst angewendet (`sharp().rotate()`).
- Ergebnis: ein entzerrtes Bild, das als Seiten-PDF (`pdf-lib`, eingebettetes JPEG/PNG) zum Hintergrund wird.
- Upload im Browser: `<input type="file" accept="image/*,application/pdf" capture="environment">`.

## 2. Antwortfeld-Vorschläge

| Feldtyp | PDF-Vektor | Raster (OpenCV.js) |
|---|---|---|
| Antwortlinie | horizontales Segment, Länge > 20 mm | morphologisches Opening mit breitem horizontalem Kernel, dann Konturen |
| Kästchen/Box | Rechteck-Pfad | Konturen mit 4 Ecken, Seitenverhältnis-Filter |
| Tabellenzelle | Gitter aus Linien | horizontale ∩ vertikale Masken |
| Lineatur/Karo-Fläche | Regelmäßige Linienschar | Projektionsprofil/FFT → Periode (z. B. 5 mm) |
| Lücke im Text „____“ | Textinhalt + Position | über Linienerkennung abgedeckt |
| Freifläche unter einer Aufgabe | großer Abstand zwischen Textblöcken | Weißflächen-Analyse (Projektionsprofil) |

**Pipeline:**
1. Seite normalisieren (in mm).
2. Kandidaten extrahieren, Typ und Konfidenz zuordnen.
3. Zusammenführen: Linien mit gleichem Abstand werden ein mehrzeiliges Feld, aus dem Abstand ergibt sich die Zeilenhöhe.
4. Die **Schreibgrundlinie** ist die erkannte Linie. Für Boxen ohne Linien liegt sie bei x-Höhe-Offset ab der Oberkante.
5. Vorschläge im Editor zeigen. Der Nutzer übernimmt, verschiebt, löscht oder zeichnet neue Felder ([Spec 05](../specs/05-seiten-und-arbeitsblaetter.md)).

**Erwartung [U]:** Digitale PDFs liefern sehr gute Vorschläge, saubere Fotos gute. Handschriftliche oder sehr unruhige Blätter bringen viele Fehlvorschläge. Deshalb muss das manuelle Zeichnen immer gleichwertig sein.

## 3. Bibliotheken (TypeScript/Bun)

| Zweck | Library | Hinweise |
|---|---|---|
| PDF rendern + Vektoren lesen | `pdfjs-dist` | Läuft im Browser und unter Bun (Legacy-Build, Canvas-Polyfill für Server-Rendering, z. B. `@napi-rs/canvas`) **[U: Bun-Kompatibilität im Spike prüfen]** |
| PDF schreiben/einbetten | `pdf-lib` | Reines TS, Seiten aus Original-PDF übernehmen |
| Bildverarbeitung | `@techstark/opencv-js` | WASM, Browser + Server. Mehrere MB groß → nur im Arbeitsblatt-Modus lazy laden |
| Bild-I/O, EXIF, Resize | `sharp` | Server/Worker |

## 4. Risiken
| Risiko | Gegenmaßnahme |
|---|---|
| pdf.js/OpenCV unter Bun | Analyse im Browser als Alternative, da dieselben Libs dort laufen |
| Schlechte Fotos | Manuelle Eckkorrektur, manuelle Felder |
| Bösartige PDFs | Parsing nur im Worker, Limits ([Spec 10](../specs/10-nichtfunktional.md)) |

## Quellen
- pdf.js API (getOperatorList, getTextContent): https://mozilla.github.io/pdf.js/api/
- pdf-lib: https://pdf-lib.js.org/
- OpenCV.js Tutorials (Konturen, Perspektive, Morphologie): https://docs.opencv.org/4.x/d5/d10/tutorial_js_root.html
- @techstark/opencv-js: https://github.com/TechStark/opencv-js
- sharp: https://sharp.pixelplumbing.com/
