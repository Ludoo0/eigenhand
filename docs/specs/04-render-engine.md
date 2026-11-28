# 04 – Render-Engine (Text → Striche)

> **Status:** Entwurf, Phase 1 und 2 (Mathe) umgesetzt · **Stand:** 2026-11-28 (Phase 3: Feldlayout §7.1, ENGINE_VERSION 0.3.0) · **Verwandt:** [Handschriftproben](02-handschriftproben.md) · [Markup](03-texteingabe-und-markup.md) · [Seiten & Arbeitsblätter](05-seiten-und-arbeitsblaetter.md) · [Export](06-export.md) · [Recherche 02](../research/02-handschrift-synthese.md) · [ADR-0005](../architecture/decisions/ADR-0005-glyphen-bibliothek.md) · [ADR-0007 InkDocument](../architecture/decisions/ADR-0007-inkdocument-mm.md) · [ADR-0008 Isomorph + Seed](../architecture/decisions/ADR-0008-isomorphe-engine-seed.md)

## 1. Ziel und Schnittstelle
Paket `packages/handwriting-engine`, **isomorph**: Es läuft im Browser für die Vorschau und im Worker für den Export, mit identischem Ergebnis. Es nutzt keine DOM- oder Node-APIs. MathJax wird im `liteAdaptor`-Modus verwendet.

```ts
interface RenderInput {
  blocks: Block[];                 // aus packages/markup
  library: GlyphLibrary;           // Profil-Glyphen + Profil-Metriken
  style: StyleParams;              // §4, Profil-Defaults + Dokument-Overrides
  target: PageTarget[] | FieldTarget[]; // Papier-Geometrie (Linien/Raster) oder Arbeitsblatt-Felder
  pen: { color: RGBA; widthMm: number };
  seed: number;                    // uint32, deterministisch
}
interface RenderOutput { doc: InkDocument; warnings: Warning[]; overflow: SourceSpan[] }
function render(input: RenderInput): RenderOutput;
```
> **Umsetzung Phase 1 (2026-11-27, ENGINE_VERSION 0.1.0):** Die tatsächliche Schnittstelle ist positionell:
> `layout(ast: Document, target: LayoutTarget, library: GlyphLibrary, params: Partial<EngineParams>, seed: number, options?: { trace?: (e) => void }): LayoutResult` mit `LayoutResult = { doc: InkDocument; warnings: Warning[]; overflow: SourceSpan[] }` (entspricht `RenderOutput`). Parser-Warnungen werden nicht ins Ergebnis kopiert. Neue Parameter: `connectAfterUppercase` (false), `noConnectBefore` ("xz"), `squaredGapCells` (1). **`connections` ist standardmäßig aus** (Druckschrift ist der Normalfall, §5). `resolveParams` klemmt alle Werte auf die Bereiche aus §4; eine zod-Validierung (REQ-ENG-003) fehlt noch, weil das Paket zod nicht als Abhängigkeit hat. Abweichungen:
> - Die Zeilen-Drift ist auf liniertem und kariertem Papier ×0,5 gedämpft, auf leerem Papier ×1,5. Nur so bleibt das Akzeptanzkriterium ±0,6 mm auf Karo erfüllt.
> - Die Variantenwahl nutzt einen eigenen Zufallsstrom pro Block (`fork("variants")`), weil sie vor dem Zeilenumbruch feststehen muss. Der Jitter folgt `Block → line → w → g`.
> - Der Jitter ist gleichverteilt im Bereich ±Parameter, nur der Wortabstand ist normalverteilt.
> - Bekannte Ersatzabbildungen (z. B. `…` → `...`, `ẞ` → `SS`, `Ä` = A + Trema) erzeugen keine Warnung; Groß-/Kleinbuchstaben-Ersatz und Platzhalter warnen mit `missing_glyph`.
> - Mathe (inline/display) wird in Phase 1 als TeX-Text gesetzt, mit Warnung `unsupported_tex`.
> - Feld-Targets sind nur minimal umgesetzt: Jedes Feld parst seinen eigenen `text`, die Spans beziehen sich auf den Feldtext. Für Phase 3 fehlt eine Feld-ID am `overflow`-Eintrag. *(Erledigt in Phase 3, siehe §7.1.)*
>
> **Gemessen** (Bun, Windows-Desktop, nicht iPad): 1.500 Zeichen auf 1 Seite A4 7–18 ms, 10 Seiten 64–139 ms. Getestet mit der synthetischen Demo-Bibliothek (`createDemoLibrary`), **noch nicht mit echten Proben**. Im Browser (WebKit) ist das noch nicht geprüft.

Alle Koordinaten sind in **mm**, Ursprung oben links. `InkDocument` ist in `packages/ink-core` definiert (siehe [08](08-datenmodell.md)).

## 2. Determinismus
- **REQ-ENG-001 (MUSS, 1):** Gleiche Eingabe (inklusive `seed` und Bibliotheksversion) ergibt ein **bitgleiches** `InkDocument`. Zufall gibt es nur über einen PRNG (`xoshiro128**`) in `ink-core`, abgeleitet hierarchisch: `seed → Seite → Zeile → Wort → Glyphe`. Eine Änderung in Absatz 3 lässt die Zufallswerte der Absätze 1 und 2 unverändert, damit die Vorschau beim Tippen nicht „flackert“.
- **REQ-ENG-002 (MUSS, 1):** „Neu würfeln“ setzt nur `seed` neu.
- Gleitkomma: keine plattformabhängigen Funktionen in Hotpaths (`Math.sin` u. ä. sind in V8/JSC hinreichend gleich). Gerundet wird beim Export auf 0,01 mm.

## 3. Pipeline
1. **Shaping:** Für jeden Inline-Text wird die Folge von Glyph-Kandidaten gesucht. **Greedy longest match:** Trigramm vor Bigramm vor Einzelzeichen, sofern in der Bibliothek vorhanden und `style.connections` aktiv.
2. **Variantenwahl:** Pro Zeichen wird eine Variante gezogen, gewichtet und **ohne direkte Wiederholung** derselben Variante innerhalb von 8 Vorkommen des Zeichens (Ringpuffer pro Zeichen).
3. **Wortaufbau:** Die Glyphen werden auf eine lokale Grundlinie gesetzt, mit `advance` plus Kerning aus `style.letterSpacing` und Jitter. Bei verbundenen Glyphen (§5) kommen Verbindungsstriche dazu.
4. **Zeilenumbruch:** Greedy auf die verfügbare Zeilenbreite des Targets, minus Rand-Jitter rechts (0–4 mm). Silbentrennung gibt es nicht (Kinder trennen selten), aber Wörter, die länger als die Zeile sind, werden hart umbrochen, mit Warnung.
5. **Zeilenplatzierung:** Die Wort-Grundlinie wird auf die Papierzeile gesetzt (§7). Darauf kommen Zeilen-Drift und Grundlinien-Jitter.
6. **Variation pro Glyphe:** affine Transformation und elastische Verzerrung (§4).
7. **Seitenumbruch:** Läuft eine Seite voll, folgt die nächste. Bei Feld-Targets erzeugt der Überlauf eine `overflow`-Warnung, die Seite wird nicht automatisch erweitert.
8. **Strich-Ausgabe:** Die Striche werden in Seitenkoordinaten transformiert, mit Druckwerten aus der Probe und mit `pen.color`/`pen.widthMm`. Das Ergebnis ist ein `InkDocument`.

## 4. Variationsparameter
`StyleParams` haben Profil-Defaults (aus den Profil-Metriken, siehe [02 §4](02-handschriftproben.md#4-normalisierung-probe--glyphe)). Ein Regler „Ordentlichkeit“ (0–1) skaliert alle Jitter-Werte gemeinsam.

| Parameter | Wirkung | Default | Bereich |
|---|---|---|---|
| `xHeightMm` | Zielgröße, alle Glyphen werden darauf skaliert | aus Papier (§7), sonst Profil-Median | 2–8 mm |
| `slantDeg` | zusätzliche Scherung zur Profil-Neigung | 0 | −45…+45° (Profil-Regler ±10°, §4.1) |
| `scaleJitter` | Skalierung je Glyphe | ±4 % | 0–10 % |
| `rotJitterDeg` | Rotation je Glyphe | ±1,5° | 0–4° |
| `shearJitterDeg` | Scherung je Glyphe | ±2° | 0–5° |
| `baselineJitterMm` | vertikaler Versatz je Glyphe | ±0,25 mm | 0–0,8 mm |
| `lineDriftMm` | lineare Abweichung über die Zeile (Steigung) | ±0,8 mm über die Zeile | 0–2 mm |
| `elasticAmpMm` | Perlin-Verzerrung der Punkte (Frequenz 0,6/mm) | 0,12 mm | 0–0,4 mm |
| `letterSpacingMm` | Grundabstand zwischen Glyphen (additiv zu `advance`) | Profil | −0,5…+1,5 mm |
| `wordSpacingMm` | Wortabstand Mittelwert / σ | Profil (z. B. 3,2 / 0,6 mm) | 1,5–6 mm |
| `fatigue` | Zunahme von Jitter und Größe über die Seite (Ermüdung) | 0,15 | 0–0,5 |
| `marginJitterMm` | Variation des linken Zeilenanfangs | 0,8 mm | 0–3 mm |
| `connections` | Bigramme/Verbindungsstriche aktiv | an, wenn Set vorhanden | an/aus |

- **REQ-ENG-003 (MUSS, 1):** Alle Parameter sind in `StyleParams` typisiert, mit zod validiert und in den Profilen persistiert.
- **REQ-ENG-004 (MUSS, 1):** Die Variation verändert **nie** die Strichreihenfolge und die Strichanzahl einer Glyphe.
- **REQ-ENG-005 (SOLL, 1):** Der Druckverlauf der Probe bleibt erhalten. Mit `pressureJitter` (±5 %) wird er leicht moduliert. (Der Ballpoint-Export nutzt eine konstante Breite pro Strich, siehe [06](06-export.md). Der Druck bleibt im InkDocument für PDF und künftige Stifttypen erhalten.)

### 4.1 Parameter-Mischung und Dokument-Layout (2026-11-27, Branch `feature/document-layout`)
- **REQ-ENG-013 (MUSS, 2):** Vorschau und Export bilden die Engine-Parameter mit **derselben** reinen Funktion `resolveLayoutOptions()` (`@gng/handwriting-engine`, `src/resolve.ts`), in fester Reihenfolge **Engine-Default → Profil-Metriken → Profil-Stil → Dokument-Layout**. Ohne Dokument-Layout ist das Ergebnis identisch zur früheren App-Abbildung (`toEngineParams`/`buildEngineParams`), die Ausgabe bleibt bitgleich (Hash-Tests).
- **REQ-ENG-014 (MUSS, 2):** Das Dokument-Layout (`DocumentLayout` in `@gng/api-contract`) überschreibt pro Dokument: x-Höhe und Zeilenabstand (leer/gepunktet), Karo-Kästchen und Zeilenschritt ([05 §3a](05-seiten-und-arbeitsblaetter.md#3a-zeilenraster-pro-dokument)), Wort-, Buchstaben- und Absatzabstand, Ränder, Erstzeilen-Einzug, Ordentlichkeit, Neigung, verbundene Schrift. Felder, die für den Papiertyp nicht gelten, werden ignoriert und als `ignored` zurückgegeben (UI graut sie aus).

Umsetzung:
- Neue `EngineParams`: `wordSpacingScale` (0,5–2,5; wirkt in `measure()` auf `wordSpacingMm` bzw. 1,1 · Zeilen-x-Höhe, damit folgt der Wortabstand der tatsächlichen Schriftgröße – offener Punkt aus Phase 2) und `letterSpacingExtraMm` (−1…3 mm, additiv zu `letterSpacingMm` bzw. 0,1 · x-Höhe). `slantDeg` ist jetzt auf ±45° geklemmt (war ±10°); den **Profil**-Regler klemmt `resolveLayoutOptions` weiter auf ±10°, damit bestehende Profile unverändert rendern.
- Profil-Wortabstand `spacingScale`: bisherige Abbildung (`wordSpacingMm` aus Profil-x-Höhe), solange das Dokument weder x-Höhe noch Wortabstand setzt; sonst als `wordSpacingScale` (Dokument-Wert hat Vorrang).
- `PaperTarget` (bisher anonym in `LayoutTarget`) hat neu `rows` (`PaperRowOptions`), `paragraphMm` und `firstLineIndentMm`. Absatzabstand wirkt zwischen Blöcken der obersten Ebene (zusätzlich zur Leerzeile), Erstzeilen-Einzug nur auf Absätze der obersten Ebene (nicht Listen, Überschriften, Aufgaben/Hängeeinzug). Ränder: fehlende Seiten aus `defaultMarginsMm`; lassen sie weniger als 30 × 40 mm Satzfläche (`MIN_TEXT_AREA_MM`), werden beide Ränder der Achse anteilig verkleinert und als `adjusted` gemeldet.
- `ENGINE_VERSION` bleibt 0.2.0: ohne Layout-Optionen ändert sich keine Ausgabe (Regressions-Hashes unverändert, der Hash enthält die Version). Einzige Verhaltensänderung ohne Layout: ein direkter `layout()`-Aufruf mit `slantDeg` > 10° wird nicht mehr auf 10° geklemmt – die Apps laufen künftig über den Resolver.
- Gemessen: 1 Seite A4 (1.500 Zeichen, adult) mit vollem Layout 7–10 ms Median (Ziel ≤ 20 ms); ohne Layout unverändert ~8 ms.
- Tests: `packages/handwriting-engine/test/document-layout.test.ts` (Misch-Reihenfolge, Äquivalenz zur alten Abbildung, Hash ohne Layout, jede Option messbar, Karo/Lineatur-Raster, Grenzwerte, Determinismus, Performance).

## 5. Verbindungen (Schreibschrift, gemischte Schrift)
- Ist für eine Zeichenfolge ein Bigramm oder Trigramm erfasst, wird es als Einheit verwendet. Das ist die bevorzugte und qualitativ beste Lösung.
- Sonst gilt, falls `style.connections` aktiv ist und beide Glyphen `exit` bzw. `entry` haben: Es entsteht ein **Verbindungsstrich**. Der Endpunkt des Hauptstrichs der linken Glyphe wird mit einer kubischen Bézierkurve in den Startpunkt der rechten Glyphe geführt, die Tangenten kommen aus den letzten bzw. ersten 1,5 mm. Die Verbindung wird mit dem Hauptstrich der linken Glyphe **zu einem Strich verschmolzen**, wenn der Abstand unter 3 mm liegt.
- Keine Verbindung nach Großbuchstaben (konfigurierbar), Ziffern, Satzzeichen und vor `x, z` (Druckschrift-typisch, konfigurierbar).
- **REQ-ENG-006 (SOLL, 1):** Verbindungen sind pro Profil an- und abschaltbar (Druckschrift-Profile: aus).

## 6. Mathe-Layout
- **REQ-ENG-010 (MUSS, 2):**
  1. Der TeX-String (aus [03 §4](03-texteingabe-und-markup.md#4-mathe)) wird mit `mathjax-full` (TeX → CHTML/SVG-Layout im `liteAdaptor`) gesetzt.
  2. Aus dem SVG-Baum werden **pro Symbol** Glyph-ID, Unicode-Zeichen, Position und Skalierung extrahiert (`<use>`-Elemente mit `transform`), ebenso Rechtecke (`<rect>`) für Bruchstriche und Überstriche.
  3. Die Einheiten werden von MathJax-em auf mm umgerechnet (1 em = `xHeightMm / 0.442`).
- **Ersetzung:** Jedes Symbol wird durch eine Profil-Glyphe ersetzt. Bounding-Box-Fit erhält das Seitenverhältnis der Probe, die Ausrichtung erfolgt auf die MathJax-Grundlinie.
- **Konstruktionen statt Glyphen:**
  - Bruchstrich, Überstrich: Linie mit leichtem Bogen (±0,3 mm) und Überstand von 0,5–1 mm.
  - Wurzel: Haken (Profil-Glyphe `√`, falls vorhanden, sonst konstruiert) plus gezogene Überlinie.
  - Große Klammern: die Profil-Glyphe vertikal gestreckt, die Strichstärke bleibt.
- **„Handschriftisierung“:** Horizontale Abstände ×1,15, Hoch- und Tiefstellungen ×1,1 der MathJax-Größe (Handschrift ist weniger kompakt). Dazu kommt derselbe Jitter wie bei Text, gedämpft (×0,6).
- **Schriftliches Rechnen (REQ-ENG-011, MUSS, 2):** Für `arithmetic`-Blöcke wird jede Ziffer **zentriert in ein 5-mm-Kästchen** gesetzt (Ziffernhöhe ca. 3,8 mm). Überträge kommen klein (×0,6) in die untere rechte Ecke des Kästchens der Zeile darüber, Linien sind gezogene Striche über die Spalten. Auf nicht-kariertem Papier wird ein virtuelles 5-mm-Raster verwendet.

### 6.1 Umsetzungsstand und Abweichungen Phase 2 (2026-11-27, ENGINE_VERSION 0.2.0)
- **MathJax-Einbindung:** `mathjax-full` 3.2.1, nur TeX-Pakete `base`, `ams`, `gensymb` (statt `AllPackages`), SVG-Ausgabe mit `liteAdaptor` (kein DOM). TeX-Fehler werfen (`formatError`) → Warnung `unsupported_tex` + Text-Fallback. **Lazy:** `loadMathSupport(): Promise<void>` lädt MathJax per dynamischem Import (eigener Chunk). Vorschau und Export müssen es vor `layout()` aufrufen, wenn der Text Mathe enthält; sonst wird die Formel als Text gesetzt (Warnung „Mathe-Unterstützung ist nicht geladen“) – das ist dann **nicht** bitgleich zum Export. `isMathSupportLoaded()` zur Prüfung. Konvertierungen werden gecacht (max. 2.000).
- **Abweichung von Schritt 2 (SVG `<use>`):** Mit `fontCache: "none"` gibt es keine `<use>`, sondern `<path data-c>`; wir lesen den SVG-Baum als **LiteElement-Objekte** (kein String-Parsing) inklusive `data-mml-node` (mfrac, msqrt, mroot, mover, munder, mo …). Tinten-Boxen der Glyphen aus den Pfad-Kontrollpunkten. Die interne Wrapper/BBox-API von MathJax wird bewusst nicht genutzt (undokumentiert, versionsabhängig). Mathe-Kursiv-Codepoints (U+1D400 ff.) und Klammer-Teilstücke (U+239B ff.) werden auf normale Zeichen abgebildet.
- **Umrechnung:** 1 em = x-Höhe / 0,442 (Wert der MathJax-TeX-Schrift, offen: an echten Proben prüfen). Horizontal ×1,15, Hoch-/Tiefstellungen ×1,1, Jitter ×0,6 wie spezifiziert.
- **Skalierungsregeln pro Symbolklasse:** mn/mi/mtext auf MathJax-Grundlinie, Größe = x-Höhe × Schriftgrad, bis ×0,75 verkleinert, wenn die Profil-Glyphe nicht in die MathJax-Box passt (Breite bzw. Höhe ×1,12); Operatoren (mo) vertikal auf die Box-Mitte zentriert (außer `, . ;`); große Operatoren (∑ ∫ ∏) gleichmäßig auf die Box-Höhe; große Klammern (zusammengesetzt oder > 1,3 em) vertikal gestreckt, Breite höchstens ×1,5; Wurzelhaken (Profil-`√` oder konstruiert) auf die MathJax-Box gestreckt.
- **Striche:** Bruchstrich über die tatsächliche Tinte von Zähler/Nenner, Überstand 0,5–1 mm je Seite, Bogen ±0,3 mm; Zähler/Nenner halten ≥ 0,2 x-Höhen Abstand (werden sonst verschoben). Wurzel-Überstrich vom Hakenende bis Radikand + 0,15 x-Höhen. `\overline`/`\underline` aus der Basis-Tinte.
- **Fehlende Glyphen:** Kandidatenliste je Zeichen (z. B. `−` → `−`, `-`, `–`; `⋅` → `·`), dann **konstruiertes Zeichen** (schlichtes Skelett, mit Wackeln; Warnung `missing_glyph` „konstruiertes Zeichen“) für `+ − · × ÷ = ≠ < > ≤ ≥ ≈ ± ∓ ∗ | ( ) / √ π ∞ ∠ ⊥ ∥ → ⇒ [ ] { } % € °` und Griechisch des Sets, sonst der Text-Fallback (Groß/Klein, Platzhalter).
- **Hohe Formeln:** `Row` kennt jetzt `pitch`, `roomAbove`, `roomBelow`. Reicht die Höhe (Platz bis zu den Unterlängen der Vorzeile + 15 % des Zeilenabstands) nicht, beginnt eine neue Zeile bzw. die Zeile rückt um ganze Papierzeilen nach unten; tiefe Formeln lassen Folgezeilen aus. Inline-Brüche (`3/4`) passen auf L4 und Karo ohne Verschiebung, `\dfrac` verschiebt.
- **Display-Mathe** (`$$…$$`) wird in der Zeile zentriert (in Aufgaben nicht). Ein Mathe-Token folgt ohne Wortabstand, wenn im Quelltext kein Leerzeichen davor steht (z. B. `$x$.`).
- **² ³ ₁ …** im Fließtext werden aus der Ziffer abgeleitet (×0,65, angehoben/abgesenkt), ohne Warnung.
- **Schriftliches Rechnen (REQ-ENG-011):** `src/layout/arithmetic.ts`. Raster = `Row.grid` aus `paperGeometry()` (Karo) bzw. virtuelles 5-mm-Raster ab dem linken Rand. Erste Kästchenzeile steht auf der Grundlinie der aktuellen Schreibzeile, überdeckte Schreibzeilen werden verbraucht; passt der Block nicht mehr auf die Seite, beginnt er auf der nächsten. Ziffernhöhe 3,8 mm (× Raster/5), Breite ≤ 88 % des Kästchens, Wackeln nur innerhalb des Kästchens (≥ 0,3 mm Rand, elastische Verzerrung eingerechnet), keine Zeilen-Drift. **Abweichung:** Die Übertragszeile ist eine eigene Kästchenzeile (wie eingegeben), die kleinen Ziffern (×0,6) stehen unten rechts in **ihrem** Kästchen – nicht im Kästchen der Zeile darüber (dort steht schon eine volle Ziffer). Striche liegen auf der Kästchenlinie und belegen keine Zeile, doppelt = ±0,35 mm.
- **Trace:** `LayoutTraceEvent` hat zusätzlich `source` (`text`/`math`/`arithmetic`), `ink` (Tinten-Box) und `cell` (Kästchen).
- **Profil-Metriken (Spec 02 §4.6):** `computeProfileMetrics(sentences: SampleInput[]): ProfileMetrics` (Wortabstand Mittel/σ, Zeilen-Drift über 180 mm, Tempo mm/s, Strichbreite) und `profileMetricsToParams(m): Partial<EngineParams>` (→ `wordSpacingMm`, `lineDriftMm`, `pen.widthMm`). `layout()` nutzt sie über die Parameter; die Speicherung beim `glyphs.build` fehlt noch (Backend). Die Strichbreite ist eine **Schätzung** aus dem Druck (ohne Druck 0,5 mm); echte Breiten gibt es in den Proben nicht.
- **Nicht geprüft:** MathJax im Browser (WebKit/iPad) und im Vite-Bundle; echte Proben (nur Demo-Bibliothek).

## 7. Papier-Anbindung (Grid-Snapping)
- **Liniert:** Die Grundlinie ist die Schreiblinie der Lineatur. Die x-Höhe ergibt sich aus dem Mittelband (bei Lineaturen mit Hilfslinien) bzw. ca. 40 % des Zeilenabstands (einfach liniert). Die Ober- und Unterlängen werden **nicht** beschnitten.
- **Kariert (5 mm):** Die Schreibzeile belegt **2 Kästchen Höhe**, die Grundlinie liegt auf einer Kästchenlinie, die x-Höhe beträgt ca. 3 mm. Zwischen zwei Textzeilen bleibt standardmäßig 1 Kästchen frei (einstellbar 0–2). Der Text beginnt mit 1 Kästchen Abstand zum Rand.
- **Leer / gepunktet:** Ein virtuelles Zeilenraster mit dem Zeilenabstand aus den Profil-Metriken (Default 9 mm) erhöht die Drift ×1,5.
- **Arbeitsblatt-Felder:** Typ `line` nutzt die Feldunterkante als Grundlinie. Typ `box` und `area` arbeiten mit einem internen Zeilenraster, dessen x-Höhe auf die Feldhöhe skaliert wird (min. 2,2 mm, sonst Überlauf-Warnung). Details siehe [05](05-seiten-und-arbeitsblaetter.md) und §7.1.
- **REQ-ENG-012 (MUSS, 1):** Die Papier-Geometrie kommt ausschließlich aus `packages/paper`. Die Engine kennt keine Papiertypen, sondern nur Zeilen und Raster in mm.

### 7.1 Feldlayout – Umsetzungsstand Phase 3 (2026-11-28, ENGINE_VERSION 0.3.0)
Gehört zu [05 REQ-PAP-031/032/034/041](05-seiten-und-arbeitsblaetter.md#6-feldeditor). Code: `src/layout/rows.ts` (`fieldRows`), `src/layout/fields.ts` (Feld-Lauf), `src/fields.ts` (Hilfen).

**Ziel `fields`:** `FieldsTarget { kind: "fields"; fields: FieldBox[]; pageSize; pages?: FieldPage[] }`.
- `FieldPage { background?: PageBackground; size?: PageSize }` gibt den Hintergrund je Seite vor: Arbeitsblattseite (`kind: "worksheet"`) oder Zusatzpapier, gemischt.
- Seitenanzahl = max(`pages.length`, höchster Feld-`pageIndex` + 1), höchstens 200.
- Ohne `pages` bleibt alles leeres Papier wie bisher.
- `ast` wird ignoriert. Jedes Feld mit `text` wird einzeln geparst, Seed `deriveSeed(seed, "f" + id)`.
- Die Felder werden nach `order`, `pageIndex` und `id` sortiert. Die Reihenfolge im Array spielt keine Rolle.

**Grundlinie:**
- `line`/`gap`: eine Schreibzeile, Grundlinie = Feldunterkante − halbe Stiftbreite (0,1–0,4 mm, `fieldBaselineLiftMm`). Bisher lag sie bei y + 0,9 h.
  - Begründung: Die Strichmitte liegt auf der Grundlinie. So sitzt die Unterkante der Tinte auf der gedruckten Linie, statt sie zu überdecken.
  - Unterlängen kreuzen die Linie wie bei echter Schrift.
  - Die Abweichung bleibt immer im AK ±0,5 mm. Jitter und Drift (×0,5) kommen wie auf liniertem Papier dazu.
- Mit `linePitchMm` (v. a. `grid_area`, auch `box`/`free`): Die Grundlinien liegen auf den Rasterlinien ab der Feldoberkante.
  - Raster ≥ 6 mm: jede Linie, x-Höhe ≤ 0,38 · Raster.
  - Karo < 6 mm: jede zweite Linie wie auf Papier, x-Höhe ≤ 0,6 Kästchen, `Row.grid` gesetzt für schriftliches Rechnen.
  - Die letzte Grundlinie darf auf der Unterkante liegen (Unterlängen ragen dann heraus wie bei `line`).
- `box`/`free` ohne Raster: Zeilenabstand = x-Höhe / 0,38 (9 mm bei 3,42 mm wie bisher), erste Grundlinie bei max(Oberlänge, 0,7 · Abstand).
  - Passt nur eine Zeile (Tabellenzelle, Ankreuzkästchen), wird sie vertikal zentriert und die x-Höhe auf ≤ 0,4 · Höhe begrenzt.
  - Kästchen unter 8 mm Breite brauchen dafür keine Sonderregel.

**x-Höhe** (`fieldTargetXHeight`, danach durch die Feldhöhe begrenzt):
1. Feld-Override `FieldBox.xHeightMm` („kleiner schreiben“, = `fieldOptions[id].xHeightMm`), geklemmt auf 2,2–12 mm.
2. Sonst `EngineParams.xHeightMm` (Dokument-Layout bzw. Profil über `resolveLayoutOptions` mit `paper: blank`).
3. Sonst die x-Höhe der Bibliothek (2–8 mm), wie auf leerem Papier.

Die Begrenzung: `line`/`gap`/einzeilig ≤ 0,4 · Höhe, Raster wie oben. Liegt das Ergebnis unter **2,2 mm** (`MIN_FIELD_X_HEIGHT_MM`), ist das Feld zu klein: Der ganze Text läuft über, und `fields[i].xHeightMm` ist `null`. Ein großer Override wird ebenfalls durch die Feldhöhe begrenzt.

**Überlauf strukturiert:**
- `LayoutResult.fieldOverflows: FieldLayoutOverflow[]` mit `{ fieldId, pageIndex, spans, overflowChars, canShrink }`. Das passt zu `FieldOverflow` im API-Contract, dazu kommen `spans`.
  - `overflowChars` zählt Zeichen ohne Leerraum, mindestens 1.
  - `canShrink` heißt: Ein Probelauf mit 2,2 mm passt. Er läuft nur für überlaufende Felder.
- `LayoutResult.fields: FieldLayoutInfo[]` mit `{ fieldId, pageIndex, xHeightMm, rows }` je Feld mit Text.
- Warnungen (`Warning` in `@gng/markup`) tragen bei Feldern `fieldId` und `pageIndex`. Die Text-Präfixe `Feld <id>: ` entfallen, die Überlauf-Meldung heißt „Text passt nicht ins Feld“.
- Der Code bleibt `overflow`. Der Export bildet ihn mit `fieldId` auf `field_overflow` ab.
- Das flache `overflow: SourceSpan[]` bleibt erhalten. Papier-Ziele liefern `fieldOverflows`/`fields` leer, ihre Warnungen bleiben ohne `fieldId`.

**Hilfen** (rein, deterministisch, gleiche Regeln und gleicher Seed wie `layout()`):
- `fieldXHeightMm(field, library, params)` liefert die tatsächliche x-Höhe oder `null`.
- `fieldFits(field, library, params, seed)`.
- `fitFieldXHeight(field, library, params, seed)` liefert für „kleiner schreiben“ die größte x-Höhe im 0,1-mm-Raster zwischen 2,2 mm und der jetzigen, bei der alles passt (Binärsuche). Passt der Text schon, kommt die jetzige x-Höhe zurück, sonst `null`.
- `estimateFieldSize(field, library, params, seed)` liefert für „Feld vergrößern“ `{ widthMm, heightMm, xHeightMm, fits }`.
  - `line`/`gap` wachsen in die Breite (eine Zeile, die Höhe mindestens 5,5 mm).
  - Alle anderen Arten wachsen in die Höhe, bei gleicher Breite und auf ganze Rasterzeilen.
  - Jede Schätzung wird nachgeprüft und notfalls erhöht. `fits: false` heißt, es passt auch dann nicht (z. B. Absätze in `line`, mehr als 1 m Text).
- Text auf Felder verteilen: `distributeFieldTexts` in `@gng/markup` ([03 §7](03-texteingabe-und-markup.md#7-text-auf-felder-verteilen-arbeitsblatt-phase-3)).

**Determinismus:**
- Die Papier-Ausgabe ist strichgleich zu 0.2.0. Geprüft wurde ein Hash über die Seiten von 5 Papierarten × Mathe-Korpus × 2 Bibliotheken, mit Warnungen und Überlauf.
- Die Hashes in `layout.test.ts`/`math.test.ts` ändern sich nur durch `provenance.engineVersion`.
- Das Feldlayout ändert sich (Grundlinie, x-Höhe, Raster), deshalb ENGINE_VERSION 0.3.0. Ein neuer Regressions-Hash steht in `test/fields.test.ts`.

**Gemessen** (Bun, Windows-Desktop): 20 Felder auf 1 Seite, 7 davon mit Überlauf und `canShrink`-Probelauf, ~3–5 ms.

**Nicht geprüft:**
- Echte Proben und echte Arbeitsblätter (nur Demo-Bibliothek).
- WebKit/iPad.
- Einzelzeichen-Kästchen werden nicht horizontal zentriert.
- Ein Überlauf auf Zusatzseiten (Text fließt weiter) gibt es nicht. Zusatzseiten sind leer oder haben eigene Felder.

## 8. Einfache Skizzen (Ausblick)
- **REQ-ENG-020 (KANN, 5):** Linie, Pfeil, Kreis, Rechteck, Dreieck und Koordinatenkreuz werden als parametrische Formen mit Hand-Jitter erzeugt (Stil ähnlich rough.js, aber als Strokes). Beschriftungen kommen aus der Glyphen-Bibliothek.

## 9. Performance
| Budget | Ziel | Messung |
|---|---|---|
| Vorschau 1 Seite A4, ca. 1.500 Zeichen, Browser (iPad M1) | **≤ 100 ms** | Benchmark-Seite in `apps/web` |
| Vorschau inkrementell (1 Absatz geändert) | ≤ 30 ms | Absatz-Cache nach (Hash des Absatzes, Seed-Pfad) |
| Mathe-Formel mittlerer Komplexität | ≤ 15 ms | MathJax-Instanz wiederverwenden |
| Server-Render 10 Seiten | ≤ 1 s | `bun test --bench` |

- **REQ-ENG-030 (MUSS, 1):** Im Browser läuft die Engine in einem **Web Worker**, der Main-Thread blockiert nie länger als 16 ms.
- **REQ-ENG-031 (SOLL, 1):** Das Ergebnis wird absatzweise gecacht. Die Vorschau zeichnet mit Canvas 2D und perfect-freehand-Umrissen, der Export nutzt die Rohstriche.

## Akzeptanzkriterien
- [ ] Ein Snapshot-Test (`bun test`): `render()` liefert für Fixture-Profil, Text und Seed 42 ein InkDocument mit unverändertem Hash. Läuft identisch unter Bun und im Browser (Playwright-Run im WebKit).
- [ ] Eine Änderung im letzten Absatz lässt alle Striche der vorherigen Absätze bitgleich.
- [ ] In 200 Zeichen Text tritt kein Buchstabe zweimal direkt hintereinander mit derselben Variante auf (bei mindestens 2 Varianten).
- [ ] Auf kariertem Papier liegen die Grundlinien aller Textzeilen auf Kästchenlinien (±0,3 mm vor Jitter, ±0,6 mm nach Jitter).
- [ ] `3/4` wird als Bruch gerendert, Zähler und Nenner liegen über bzw. unter dem Bruchstrich, der den breiteren von beiden um 0,5–1 mm überragt.
- [ ] Ein Additionsblock: Jede Ziffer liegt innerhalb ihres 5-mm-Kästchens.
- [ ] Die Performance-Budgets aus §9 werden im CI-Benchmark eingehalten (Schwelle: +20 %).

## Offene Fragen
- Stimmt der Wert `0.442` (x-Höhe/em der MathJax-TeX-Schrift) für unsere Umrechnung? Das wird beim Umsetzen gemessen.
- Brauchen wir ein „Ermüdungs“-Modell über mehrere Seiten oder nur pro Seite?
- Sollen die Verbindungsstriche aus den Satzproben gelernt werden (Statistik der Übergangsformen) statt rein geometrisch zu sein? Das ist ein Kandidat für Phase 5.
