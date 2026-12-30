# 02 – Handschriftproben (Erfassung & Glyphen-Bibliothek)

> **Status:** Entwurf, Phase 1 umgesetzt, Phase-2-Sets und Profil-Metriken umgesetzt · **Stand:** 2026-12-30 (Phase 2: Set `mathe` v2 optional, Profil-Metriken) · **Verwandt:** [Recherche 03 Erfassung](../research/03-erfassung-im-browser.md) · [Recherche 02 Synthese](../research/02-handschrift-synthese.md) · [Render-Engine](04-render-engine.md) · [Datenmodell](08-datenmodell.md) · [ADR-0005 Glyphen-Bibliothek](../architecture/decisions/ADR-0005-glyphen-bibliothek.md) · [UX Recorder](01-ux-ui.md#52-proben-recorder)

## 1. Ziel
Pro Profil entsteht eine **Glyphen-Bibliothek**: echte, live geschriebene Striche je Zeichen in mehreren Varianten, normalisiert auf ein gemeinsames Koordinatensystem. Daraus setzt die [Render-Engine](04-render-engine.md) beliebigen Text zusammen.

## 2. Vorlagen-Sets
Die Sets sind als Daten definiert. Jedes Set besteht aus **Prompts**:

> **Umsetzung (Phase 1, 2026-11-27):** Abweichend vom ursprünglichen Plan (`ink-core/src/templates/*.json`) liegen die Sets als typgeprüfte TS-Daten in `packages/handwriting-engine/src/templates.ts` (`TEMPLATE_SETS`, `findTemplateField`, `templateFieldsForPhase`, `toSampleGuide`). Feld-Schlüssel: `${set}.${text}` (z. B. `basis.a`, `verbindungen.sch`), Sätze `saetze.01`–`08`. Maße [U]: Einzelzeichen 24 × 24 mm (Grundlinie 16, x-Höhe 4, Oberlänge bis y = 8, Unterlänge bis y = 20), Bigramme 40 × 24 mm, Sätze 180 × 20 mm mit x-Höhe 3 mm. Im Mathe-Set fehlen `( ) :` und das Komma, weil sie aus dem Basis-Set kommen; `─` ist das Bruchstrich-Muster. Die Verträge (`TemplateField`, `SampleInput`, `NormalizedSample`, `CoverageReport` …) stehen in `src/sample-types.ts`.

```ts
type PromptKind = "glyph" | "bigram" | "word" | "sentence";
interface Prompt {
  id: string;            // "basis.a", "bigram.sch", "sentence.03"
  kind: PromptKind;
  text: string;          // Soll-Text
  variants: number;      // gewünschte Anzahl Felder
  guide: "lineatur" | "box" | "karo"; // Hilfslinien-Typ im Feld
}
```

| Set | Inhalt | Varianten | Pflicht | Phase |
|---|---|---|---|---|
| **Basis** | a–z, A–Z, ä ö ü Ä Ö Ü ß, 0–9, `. , ; : ! ? - – ( ) " „ “ ' /` | 4 (Ziffern 5) | ja | 1 |
| **Verbindungen** | ca. 40 häufige deutsche Bigramme/Trigramme: en er ch de ei ie in te nd ge st un sch ck es be an ng re au … | 3 | empfohlen (Pflicht bei Schreibschrift-Profil) | 1 |
| **Mathe** | `+ − · × : ÷ = ≠ < > ≤ ≥ ≈ % € ° ( ) [ ] { } √ π ∞ ∠ ⊥ ∥ → ⇒`, Bruchstrich-Muster, Komma; ab v2 zusätzlich Ziffern 0–9 im Karo | 3 | ~~ja ab Phase 2~~ optional (Entscheidung 2026-11-27, siehe §5 Umsetzung) | 2 |
| **Griechisch & Extra** | α β γ δ λ μ σ φ Δ Σ Ω ∫ ∑ | 2 | optional | 2 |
| **Sätze** | 8 Kontrollsätze (Pangramme, Schulwörter), je 1 Zeile | 1 | ja | 1 |

> **Ergänzung (2026-12-30, [ADR-0027](../architecture/decisions/ADR-0027-zweisprachigkeit.md)):** Dazu kommen die optionalen Sets `saetze_en` (8 englische Kontrollsätze) und `zeichen` (`$ £ & @ #`). Die Oberfläche bietet nur die Sätze der eigenen Sprache an, die der anderen erst, wenn dort schon etwas geschrieben ist. Auf Englisch sind `ä ö ü ß Ä Ö Ü „ “` optional; das betrifft nur die Anzeige, `CoverageReport` bleibt unverändert.

Die Sätze dienen der Messung von Wortabstand, Zeilen-Drift, Neigung, Größe und Schreibtempo (siehe §5) und als Qualitätsprobe für die Engine.

## 3. Recorder

### 3.1 Erfassung (Pointer Events)
- **REQ-SMP-001 (MUSS, 1):** Es werden nur `pointerType === "pen"` aufgezeichnet. Ein Schalter „Maus/Finger erlauben“ existiert für Entwicklung und Desktop und ist standardmäßig aus.
- **REQ-SMP-002 (MUSS, 1):** Auf dem Canvas gelten `touch-action: none`, `user-select: none`, `-webkit-touch-callout: none`. `setPointerCapture` bei `pointerdown`.
- **REQ-SMP-003 (MUSS, 1):** Punkte kommen aus `getCoalescedEvents()` (falls vorhanden), sonst aus dem Event selbst. `getPredictedEvents()` dient **nur** dem Zeichnen und wird nicht gespeichert.
- **REQ-SMP-004 (MUSS, 1):** Pro Punkt werden gespeichert: `x, y` (mm, relativ zum Feld-Ursprung), `t` (ms seit Strichbeginn), `p` (pressure 0–1), `tx, ty` (tilt in Grad). Altitude und Azimuth werden gespeichert, wenn vorhanden.
- **REQ-SMP-005 (MUSS, 1):** Kalibrierung: Die Feldgröße ist in mm definiert (Basis-Feld 24 × 24 mm, Hilfslinien bei x-Höhe 4 mm). Die Umrechnung px → mm erfolgt über Feld-Bounding-Box und `devicePixelRatio`. Mitgespeichert werden `dpr`, `canvasPx`, `mmPerPx` und der User-Agent.
  - Browser kennen die physische Pixelgröße nicht. Deshalb gibt es eine **einmalige Kalibrierung pro Gerät** (Scheckkarte 85,6 mm an einen Balken anlegen, wie im Pencil-Lab). Der Wert wird pro Gerät gespeichert.
- **REQ-SMP-021 (MUSS, 1):** **Stifte ohne Drucksensor** werden unterstützt.
  - Erkennung: Alle Punkte eines Strichs haben denselben `pressure`-Wert (außer 0 beim `pointerup`).
  - Dann wird `p` beim Speichern weggelassen (`p` fehlt im Punkt), statt einen Scheinwert zu speichern.
  - Die Darstellung simuliert Druck aus der Geschwindigkeit (perfect-freehand `simulatePressure`).
  - Grund: Phase-0-Messung, Recherche 03 §1a.
- **REQ-SMP-022 (MUSS, 1):** Zeitstempel werden **monoton** gemacht. Der `pointerup`-Punkt wird nur übernommen, wenn sein `timeStamp` ≥ dem letzten Punkt ist, sonst wird er verworfen. Doppelte Zeitstempel bleiben erlaubt. Grund: Messung, `pointerup` lag bis zu 28 ms *vor* dem letzten coalesced Punkt.
- **REQ-SMP-006 (SOLL, 1):** Ein Workaround für den iOS-18.2-Bug mit falschen `pointerId`s in coalesced events: Zuordnung über den aktiven Strich statt über die ID.
- ~~**REQ-SMP-007 (SOLL, 1):** Fallback auf `touchmove` mit `touch.force`, falls die gemessene `pointermove`-Rate auf dem Gerät unter 100 Hz liegt.~~ Gestrichen (2026-11-27): Laut Messung liefert `touchmove` nur ~53 Hz ohne Zwischenpunkte, Pointer Events mit Coalescing dagegen ~250 Hz (Recherche 03 §1a).

### 3.2 Darstellung im Recorder
- Live-Zeichnung mit **perfect-freehand** (`thinning 0.5, smoothing 0.5, streamline 0.4`) auf einem Canvas mit `desynchronized: true`.
- Die Hilfslinien je nach `guide` kommen aus der Profil-Standardlineatur ([05](05-seiten-und-arbeitsblaetter.md#3-lineaturen)).

### 3.3 Bedienung
- **REQ-SMP-008 (MUSS, 1):** „Rückgängig“ entfernt den letzten Strich im aktiven Feld. „Feld leeren“ entfernt alle Striche des Feldes.
- **REQ-SMP-009 (MUSS, 1):** Auto-Weiter zum nächsten Feld 600 ms nach dem letzten `pointerup`, abschaltbar.
- **REQ-SMP-010 (MUSS, 1):** Jede abgeschlossene Variante wird sofort gespeichert (API `PUT /profiles/:id/samples/:promptId/:variant`). Ein Abbruch verliert höchstens das aktive Feld.
- **REQ-SMP-011 (MUSS, 1):** Einzelne Zeichen lassen sich jederzeit nachträglich ergänzen oder neu schreiben, auch per Direktsprung aus Editor-Warnungen.

### 3.4 Rohdatenformat (Speicherung)
```json
{
  "promptId": "basis.a", "variant": 2, "sessionId": "uuid",
  "device": { "ua": "...", "dpr": 2, "canvasPx": [480, 480], "mmPerPx": 0.05, "hz": 238 },
  "field": { "w": 24, "h": 24, "baseline": 16, "xHeight": 4 },
  "strokes": [ { "t0": 1732600000123, "pts": [[x, y, t, p, tx, ty], ...] } ]
}
```
Rohdaten bleiben **ungeglättet** erhalten. Glättung und Resampling gehören in die Normalisierung. Gespeichert wird komprimiert (gzip) in `samples.raw`. Der Export für die Datenübertragbarkeit (Art. 20) erfolgt als **InkML** (REQ-SMP-020, SOLL, 4).

## 4. Normalisierung (Probe → Glyphe)
Läuft in `packages/handwriting-engine/src/normalize.ts` und ist isomorph. Ergebnis: `Glyph` in `ink-core`.

1. **Bereinigung:** Striche unter 2 Punkten oder unter 0,3 mm Länge verwerfen (Antipp-Artefakte). Punkte mit Δt = 0 deduplizieren.
2. **Resampling:** Bogenlängenbasiert auf 0,25 mm Punktabstand. Der Druck wird linear interpoliert.
3. **Glättung:** leichte Gauß-Glättung (σ = 0,3 mm) auf x/y. Start- und Endpunkte bleiben fix.
4. **Referenzlinien:** Die Grundlinie kommt aus der Feld-Hilfslinie (`field.baseline`). Die **gemessene** x-Höhe ist das Median-Maximum der Kleinbuchstaben ohne Oberlänge (a c e m n o r s u v w x z) des Profils. Die Glyphe wird so verschoben, dass die Grundlinie bei y = 0 liegt (y wächst nach unten, also negativ für Oberlängen).
5. **Metriken pro Glyphe:**
   - `advance`: Breite plus Standard-Nachlauf
   - `bbox`
   - `entry` und `exit`: erster und letzter Punkt des Hauptstrichs, für Verbindungen
   - `slant`: Hauptachsen-Neigung der vertikalen Segmente
   - `inkLengthMm`
6. **Profil-Metriken** über alle Proben: Median-x-Höhe, Median-Neigung, Wortabstand (aus den Sätzen: Lücken zwischen Wort-Clustern), Zeilen-Drift (lineare Regression der Grundlinie je Satz), Schreibtempo (mm/s).
7. **Versionierung:** Jede Änderung erzeugt `glyph_library.version += 1`. Dokumente speichern, mit welcher Bibliotheksversion sie gerendert wurden.

### 4.1 Segmentierung von Bigrammen und Sätzen
- **Bigramme** werden als Ganzes gespeichert (Glyph-Typ `bigram`), keine Zerlegung nötig.
- **Sätze** werden nicht in Glyphen zerlegt. Sie liefern nur Profil-Metriken (§4, Schritt 6) und Referenzen für die Qualitätsprüfung. Wortsegmentierung läuft über horizontale Lücken und Clustering. Stimmt die Clusterzahl nicht mit der Wortzahl überein, wird der Satz nur für Neigung und Drift genutzt.

## 5. Qualitätsprüfung
| ID | Prüfung | Reaktion | Prio | Phase |
|---|---|---|---|---|
| REQ-SMP-012 | Feld leer oder Tinte < 3 mm | Variante gilt nicht als erfasst | MUSS | 1 |
| REQ-SMP-013 | Glyphe ragt > 20 % über den Feldrand | Hinweis „etwas kleiner schreiben“, trotzdem speichern | MUSS | 1 |
| REQ-SMP-014 | Ausreißer: bbox-Höhe oder Breite > 2,5 σ vom Varianten-Mittel desselben Zeichens | Variante markiert, Vorschlag „neu schreiben“ | SOLL | 1 |
| REQ-SMP-015 | x-Höhe einer Variante weicht > 40 % vom Profil-Median ab | wie oben | SOLL | 1 |
| REQ-SMP-016 | Strichanzahl ungewöhnlich (z. B. „i“ ohne Punkt: 1 Strich) | nur Info-Hinweis | KANN | 1 |
| REQ-SMP-017 | Doppelte Variante (Fréchet-Distanz < Schwellwert zu einer anderen Variante) | Info: „mehr Abwechslung hilft“ | KANN | 5 |

Eine automatische Zeichenerkennung (HWR) ist **nicht** vorgesehen (keine externen Dienste, siehe [ADR-0004](../architecture/decisions/ADR-0004-keine-ki.md)). Die Kontrolle übernimmt der Mensch über die Vorschau.

### 5.1 Umsetzung (Phase 1, 2026-11-27, ungetestet mit echten Proben)
- `normalizeSample()` (`src/normalize.ts`) und `buildLibrary()`/`computeCoverage()` (`src/library.ts`) setzen §4–§6 um. Getestet wurde nur mit synthetischen Strichen.
- Resampling verteilt die Punkte gleichmäßig (`L/(n−1)`, ≈ 0,25 mm) statt mit kürzerem Rest. Die Gauß-Glättung spiegelt an den Strichenden, damit der Punktabstand dort nicht verzerrt.
- Die Einheit ist zunächst die x-Höhe der Feld-Hilfslinie. `buildLibrary` skaliert danach alle Varianten auf die **gemessene** x-Höhe (Median der Oberkanten von a c e m n o r s u v w x z).
- REQ-SMP-012: Für Satzzeichen (`. , ; : ! ? - – ' " „ “`) gilt die Mindest-Tintenlänge 0,5 mm statt 3 mm, weil ein Punkt sonst nie gültig wäre.
- REQ-SMP-014: Der Ausreißer-Test vergleicht jede Variante mit den **übrigen** Varianten (leave-one-out, σ mit Untergrenze). Mit Kandidat im Mittel erreicht der z-Wert bei 3–5 Varianten nie 2,5.
- ~~`meanStrokeWidthMm` ist vorerst die Konstante 0,5 mm (kein Breitenmaß aus den Proben). Wortabstand, Zeilen-Drift und Schreibtempo aus den Sätzen (§4.6, §4.1) sind **noch nicht** umgesetzt.~~ → Phase 2, siehe unten.

**Umsetzung Phase 2 (2026-11-27):**
- **Set `mathe` Version 2:** zusätzliche Felder `mathe.0`–`mathe.9` (Ziffern im Karo, `glyphKind: "char"`, 3 Varianten). Sie landen in der Bibliothek bei denselben Glyphen wie die Basis-Ziffern (mehr Varianten). `² ³ ¹` und `₀–₉` werden aus den Ziffern abgeleitet und nicht eigens geschrieben. `( ) : ,` kommen weiter aus dem Basis-Set. Das Bruchstrich-Muster `─` wird erfasst, die Engine zeichnet Bruchstriche aber konstruiert (Spec 04 §6).
- **`mathe` und `griechisch` sind optional** (Entscheidung Hypervisor): Sie zählen nicht in die Pflicht-Abdeckung (`CoverageReport.ratio`, `missing`, `sparse`), damit die Quote bestehender Profile durch Phase 2 nicht sinkt. Die Abdeckung pro Set bleibt in `sets[]` sichtbar. Fehlende Mathe-Zeichen konstruiert die Engine mit Warnung `missing_glyph`.
- **Profil-Metriken (§4 Schritt 6):** `computeProfileMetrics(sentences: SampleInput[]): ProfileMetrics` in `src/metrics.ts`. Wortsegmentierung über x-Lücken: die W−1 größten Lücken sind Wortlücken, gültig nur wenn die kleinste davon ≥ 1,5 × die größte übrige ist (sonst nur Drift und Tempo). Drift = |Steigung der Grundlinien-Regression| × 180 mm (Grundlinie je Cluster = 80.-Perzentil der y-Werte), Median über Sätze, 0–2 mm. Tempo = Tintenlänge / Schreibzeit (mm/s). `meanStrokeWidthMm` wird **geschätzt**: ohne Druck 0,5 mm, mit Druck 0,5 · (0,6 + 0,8 · mittlerer Druck), 0,3–0,8 mm (`estimateStrokeWidthMm`, auch in `buildLibrary`). `profileMetricsToParams()` liefert `wordSpacingMm`, `lineDriftMm` und `pen.widthMm` für `layout()`. Getestet nur mit synthetischen Sätzen; die Speicherung beim `glyphs.build` fehlt noch (Backend).

## 6. Abdeckung
- **REQ-SMP-018 (MUSS, 1):** Abdeckung pro Set in Prozent = erfasste gültige Varianten / geforderte Varianten. Status pro Zeichen: `missing` (0), `partial` (< Mindestanzahl 3; Ziffern 3), `complete`.
- **REQ-SMP-019 (MUSS, 1):** Ein Profil ist **nutzbar**, sobald das Basis-Set mindestens 1 Variante je Zeichen hat. Die UI empfiehlt die vollständige Abdeckung.
- Fehlende Zeichen beim Rendern behandelt [03 §6](03-texteingabe-und-markup.md#6-fehlende-glyphen).

## 7. Datenschutz-Bezug
- Proben entstehen nur live im Recorder (REQ-PRD-008). Es gibt keinen Upload von Bildern oder Dateien als Probe.
- Rohdaten und Glyphen sind dem Profil zugeordnet und werden beim Löschen des Profils vollständig gelöscht (siehe [09](09-konten-und-datenschutz.md)).

## Akzeptanzkriterien
- [ ] **Gegeben** ein iPad mit Apple Pencil, **wenn** das Zeichen „a“ in Feld 1 geschrieben wird, **dann** enthält der gespeicherte Datensatz mindestens 30 Punkte mit Druckwerten ungleich 0,5 und `mmPerPx > 0`.
- [ ] **Gegeben** ein Finger-Tipp auf das Feld bei ausgeschaltetem Schalter „Finger erlauben“, **dann** wird kein Strich gespeichert.
- [ ] Ein Neuladen der Seite mitten im Set behält alle abgeschlossenen Varianten.
- [ ] Normalisierte Glyphen haben die Grundlinie bei y = 0 (±0,2 mm) und einen Punktabstand von 0,25 mm (±0,05 mm). Geprüft per Unit-Test mit Fixture-Daten.
- [ ] Das Abdeckungs-Raster zeigt für ein Profil mit 2 Varianten von „b“ den Status `partial`.
- [ ] Ein Satz mit 6 Wörtern und klaren Lücken liefert 6 Wort-Cluster und einen Wortabstand, der in die Profil-Metriken übernommen wird.

## Offene Fragen
- Reicht Druckschrift-Erfassung oder braucht es ein eigenes **Schreibschrift-Profil** mit mehr Bigrammen (z. B. Schulausgangsschrift, Vereinfachte Ausgangsschrift)?
- Mindestanzahl an Varianten: Lohnen sich 5 statt 4 Varianten spürbar? Das soll ein Blindtest in Phase 1 zeigen.
- Sollen Pencil-Rohdaten (240 Hz) zusätzlich in einem reduzierten Format gespeichert werden, um Speicher zu sparen?

## Umsetzungsstand Recorder (Frontend, 2026-11-27) und Abweichungen
`apps/web/src/features/recorder/`: REQ-SMP-001..006, 008..013, 021, 022 umgesetzt, Logik per Unit-Tests geprüft (nicht auf dem iPad getestet).
- **Speicherung:** statt `PUT /profiles/:id/samples/...` gilt der API-Vertrag `PUT /sample-sessions/:id/cells/:cellKey` (cellKey z. B. `char:ä#2`).
- **Kalibrierung** ist nicht erzwungen: Bis zur Kalibrierung gilt 25,4/132 mm pro CSS-px, ein Banner weist darauf hin.
- **Gerätedaten** (`dpr`, `mmPerPx`, Canvas-Größe) hängen als Text am `userAgent`, weil `CellStrokesBody.device` keine eigenen Felder hat (Änderungswunsch).
- REQ-SMP-013 ist als Anteil der Punkte außerhalb des Felds umgesetzt. „Fertig“ gilt ab min(3, Varianten) erfassten Varianten (API liefert kein `minVariants`).
- Demo-/Offline-Modus (`?demo=1`) speichert Striche nur lokal; er ist ein Entwicklungsmittel.
