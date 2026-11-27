# Recherche 03 – Handschrift-Erfassung im Browser

> **Status:** Abgeschlossen (Recherche) · **Stand:** 2026-11-26 · **Verwandt:** [Specs 02 Handschriftproben](../specs/02-handschriftproben.md), [Recherche 02 Synthese](02-handschrift-synthese.md), [Recherche 05 Datenschutz](05-datenschutz-und-auth.md)

Legende: **[V]** = in aktueller Primärquelle geprüft · **[U]** = Sekundärquelle, älter oder eigene Einschätzung, vor Umsetzung prüfen.

## Fazit

| Thema | Machbarkeit | Kernaussage |
|---|---|---|
| Erfassung im Browser (iPad + Apple Pencil) | **Gut** | Pointer Events liefern in Safari auf iPadOS Druck, Neigung und Zeitstempel. `getCoalescedEvents()`/`getPredictedEvents()` gibt es seit Safari/iOS 18.2. Mit `touch-action: none` und Filter `pointerType === "pen"` ist Palm Rejection sauber. Rohdaten selbst speichern, Rendern mit `perfect-freehand`. |
| Eigene GoodNotes-Notizen als Proben | **Später** | Lesen ist mit dem eigenen Reader aus [Recherche 01](01-goodnotes-dateiformat.md) denkbar, aber Kugelschreiber-Striche haben keinen Druck pro Punkt. Nicht im MVP. |
| Bilder/Scans als Proben | **Nicht geplant** | Es gibt keine Strichreihenfolge, man bräuchte „Derendering“ (z. B. InkSight). Außerdem gilt die Produktregel: nur live geschriebene Proben ([ADR-0004](../architecture/decisions/ADR-0004-keine-ki.md), [Spec 09](../specs/09-konten-und-datenschutz.md)). |
| Labeling/Segmentierung | **Gut** | Geführte Vorlage mit **einem Zeichen pro Feld** macht die Segmentierung überflüssig, das Feld *ist* das Label. Verbindungen und Kontrollsätze kommen als Zusatz. |

## 1. Pointer Events auf iPadOS Safari mit Apple Pencil

| Eigenschaft | Status | Hinweise |
|---|---|---|
| `pointerType` | **[V]** | `"pen"` für Apple Pencil, `"touch"` für Finger. Das ist die Basis für Palm Rejection. |
| `pressure` (0–1) | **[V]** | Beim Pencil echte Werte. Finger und Maus liefern 0,5 bzw. 0, dann in perfect-freehand `simulatePressure: true` setzen. |
| `tiltX`/`tiltY` | **[V]** | Laut W3C Pflicht, zusammen mit `altitudeAngle`/`azimuthAngle`. |
| `altitudeAngle`/`azimuthAngle` | **[U]** | In WebKit hinter Feature-Flags gesehen, auf dem Gerät testen. Fallback: aus tiltX/Y umrechnen. |
| `getCoalescedEvents()` | **[V]** ab Safari/iOS **18.2** | Liefert die Zwischensamples. Bekannter Bug in iOS 18.2: falsche `pointerId` in den coalesced events. Nur im Secure Context (HTTPS). |
| `getPredictedEvents()` | **[V]** ab 18.2 | Nur zur Anzeige mit weniger Latenz. **Nicht speichern.** |
| Abtastrate | **[U]** | Ein Bericht meldet ~240 Hz (120 Hz im Stromsparmodus), ein anderer (Pencil Pro, 03/2025) gröbere `pointermove`- als `touchmove`-Daten. Auf Zielgeräten messen (Roadmap Phase 0) und `touchmove` (`touch.force`, `altitudeAngle`, `azimuthAngle`) als Fallback vorsehen. |
| Hover (Pencil 2/Pro, M2+) | **[V]** | `pointermove` ohne Kontakt. Nützlich als Cursor-Vorschau, nicht für die Aufnahme. |
| Barrel Roll (`twist`) | **[U]** | Offener Feature-Wunsch, nicht einplanen. |

### Praxis-Setup
- Zeichenfläche: `touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;` gegen Scrollen, Zoom, Lupe und Textauswahl.
- `setPointerCapture(e.pointerId)` bei `pointerdown`.
- Palm Rejection: nur `pen` akzeptieren, optional ein Schalter „Finger erlauben“.
- **Scribble** (iPadOS „Kritzeln“) kann `pointerdown` stören → Hinweis „Einstellungen → Apple Pencil → Kritzeln aus“. **[U]**
- Canvas mit `getContext('2d', { desynchronized: true })`. **[U]**
- Pro Event: `for (const ev of e.getCoalescedEvents?.() ?? [e])`, Zeitstempel mitspeichern.
- **Koordinaten physisch kalibrieren (mm):** Die CSS-Größe der Fläche entspricht einer bekannten Feldgröße, `devicePixelRatio` und Canvas-Größe werden mitprotokolliert. Ohne das lassen sich Schriftgrößen nicht korrekt auf die Seite übertragen.

## 2. Bibliotheken

| Library | Zweck | Bewertung |
|---|---|---|
| **perfect-freehand** (MIT) | `[x, y, pressure]` → Umriss-Polygon mit variabler Breite | **[V]** Ideal für die **Darstellung** (Recorder, Vorschau, PDF-Fallback). Nicht zur Aufnahme. |
| signature_pad | Unterschrift-Pad | **[U]** Glättet die Daten und nutzt Druck kaum. Ungeeignet. |
| **Eigener Recorder** (~150 LOC, TS) | Pointer Events → Rohpunkte | **Empfohlen**, volle Kontrolle. |
| tldraw / Excalidraw | Whiteboards | Overkill. |

## 3. Speicherformat für Roh-Striche

Das kanonische Schema steht in [Spec 08 Datenmodell](../specs/08-datenmodell.md). Grundidee:

```json
{
  "sampleId": "uuid",
  "device": { "ua": "...", "dpr": 2, "canvasPx": [1600, 200], "mmPerPx": 0.09 },
  "prompt": { "id": "glyph:a", "text": "a" },
  "strokes": [
    { "pointerType": "pen", "t0": 1732600000123,
      "points": [[xMm, yMm, dtMs, pressure, tiltX, tiltY]] }
  ]
}
```

- Ungeglättete Rohdaten aufheben. Glättung und Resampling gehören in die Pipeline.
- **W3C InkML** als Exportformat für die Datenübertragbarkeit (Art. 20 DSGVO).
- Datenmenge: ca. 240 Punkte/s × 6–8 Werte, gzip-komprimiert unkritisch.

## 4. Labeling & Segmentierung

### 4.1 Geführte Erfassung (beschlossen)
- **Einzelzeichen-Felder** mit Hilfslinien (Grundlinie, x-Höhe, Ober- und Unterlänge), jedes Zeichen 3–5-mal: a–z, A–Z, ä ö ü Ä Ö Ü ß, 0–9, Satzzeichen, Mathe-Symbole (+ − × · : ÷ = < > % €, Bruchstrich, Klammern, Wurzel).
- **Verbindungs-Felder** für häufige deutsche Bigramme (en, er, ch, ei, ie, sch, st, nd, un …), damit Übergänge natürlich werden.
- **Kontrollsätze** (Pangramm z. B. „Zwölf Boxkämpfer jagen Viktor quer über den großen Sylter Deich.“) zum Kalibrieren von Wortabstand, Neigung und Grundlinien-Drift.
- Mehrere Sitzungen sind erlaubt, das erhöht die Varianz.

### 4.2 Zuordnung Striche ↔ Zeichen
- Bei Einzelzeichen-Feldern **nicht nötig**.
- Für Kontrollsätze und Bigramme genügt eine Wortsegmentierung über horizontale Lücken bzw. Pen-up-Abstände. Eine Zeichen-Segmentierung ist optional. Ein Korrektur-UI ist der Fallback.

### 4.3 Handschrifterkennung (optional, nur QS)
| Option | Bewertung |
|---|---|
| MyScript iink | Kommerziell, Cloud, Drittanbieter → AVV nötig. Nicht geplant. |
| Web Handwriting Recognition API | **[V]** Nur ChromeOS → für das iPad unbrauchbar. |
| Eigenes kleines Modell | Möglich in Phase 5, Lizenz der Trainingsdaten beachten. |

Für das MVP genügt eine geometrische QS (leeres Feld, Ausreißer bei Größe und Position, siehe [Spec 02](../specs/02-handschriftproben.md)).

## 5. Risiken
| Risiko | Gegenmaßnahme |
|---|---|
| Abtastrate/Bugs bei Safari Pointer Events | Früh auf echten iPads messen, `touchmove` als Fallback |
| Scribble stört die Eingabe | Onboarding-Hinweis |
| Uneinheitliche Größen über Sitzungen | Normalisierung auf x-Höhe ([Spec 02](../specs/02-handschriftproben.md)) |

## Quellen
- W3C Pointer Events: https://www.w3.org/TR/pointerevents/
- MDN getCoalescedEvents: https://developer.mozilla.org/docs/Web/API/PointerEvent/getCoalescedEvents
- caniuse getCoalescedEvents: https://caniuse.com/mdn-api_pointerevent_getcoalescedevents
- caniuse getPredictedEvents: https://caniuse.com/mdn-api_pointerevent_getpredictedevents
- Flutter-Workaround pointerId-Bug iOS 18.2: https://github.com/flutter/engine/pull/56903
- Apple Forum 240 Hz Pencil in JS: https://developer.apple.com/forums/thread/689375
- Apple Forum Pencil Pro Pointer-Sampling: https://developer.apple.com/forums/thread/776468
- WebKit Bug (Pencil Pro twist/hover): https://bugs.webkit.org/show_bug.cgi?id=296943
- Web Handwriting Recognition API: https://developer.chrome.com/docs/web-platform/handwriting-recognition
- perfect-freehand: https://github.com/steveruizok/perfect-freehand
- signature_pad: https://github.com/szimek/signature_pad
- MyScript iink Web: https://developer.myscript.com/doc/interactive-ink/4.5/web/overview/introduction/
- W3C InkML: https://www.w3.org/TR/InkML/
- InkSight (Google Research): https://arxiv.org/abs/2402.05804
- Reddit r/RELounge „GoodNotes 5 files discussion“: https://www.reddit.com/r/RELounge/comments/jvutht/goodnotes_5_files_discussion/
- GoodNotes Feature-Request „Open Data Format“: https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/40953457-open-data-format-for-goodnotes
