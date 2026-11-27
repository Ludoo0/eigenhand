# Recherche 02 – Handschrift-Synthese (Stroke-Output für GoodNotes-Ink)

> **Status:** Abgeschlossen (Recherche) · **Stand:** 2026-11-26 · **Entscheidung:** [ADR-0005 Glyphen-Bibliothek](../architecture/decisions/ADR-0005-glyphen-bibliothek.md) · **Verwandt:** [Spec 04 Render-Engine](../specs/04-render-engine.md), [Spec 02 Handschriftproben](../specs/02-handschriftproben.md)

> **Beschlossen:** Das MVP nutzt die Glyphen-Bibliothek (§4) und das Mathe-Layout über `mathjax-full` (§5), beides in TypeScript im Paket `packages/handwriting-engine`. ML-Modelle (§2, §8 „Phase 2“) sind **Ausblick** (Roadmap Phase 5) und bräuchten einen separaten Inferenzdienst. Die Phasen-Nummern in diesem Dokument sind die der Recherche, nicht die der [Roadmap](../specs/11-roadmap.md).

Ziel: Aus Handschriftproben eines Nutzers beliebigen Text (DE inkl. ä/ö/ü/ß, EN, Mathe, einfache Skizzen) als **Vektor-Strokes** (Punktfolgen, optional Druck) erzeugen.

Legende: **[V]** = in Quelle (Repo/Paper) geprüft · **[U]** = unsicher / nicht geprüft / eigene Einschätzung

---

## Verdict (TL;DR)

1. **MVP: kein ML-Modell, sondern ein hybrider "Glyph-Bibliothek"-Ansatz.** Jeder Nutzer schreibt im Browser eine Vorlage (Alphabet inkl. Umlaute/ß, Ziffern, Mathe-Symbole, häufige Bigramme/Verbindungen, je 3–5 Varianten). Der Server setzt Text aus diesen echten Strokes zusammen, mit zufälliger Variantenwahl, leichter Affin-/Elastik-Verzerrung, Baseline-Drift, Größen-/Slant-Variation und Abständen aus den Nutzerdaten. Das ist CPU-only, deterministisch steuerbar, lizenzfrei, deckt **jedes Zeichen** ab, das der Nutzer einmal geschrieben hat, und liefert native Strokes mit Druck. Mathe läuft über dieselbe Bibliothek plus Layout-Engine (KaTeX/MathJax-Boxen → Platzierung handgeschriebener Symbol-Strokes). Qualität: für Druckschrift/Halb-Verbunden sehr gut, für stark kursive Schrift erkennbar "zusammengesetzt" an den Übergängen.
2. **Später (Phase 2): ML-Modell für Fließtext-Zeilen**, aktuell bester Kandidat **DiffInk** (ICLR 2026, MIT-Code, Latent-Diffusion-Transformer, Stroke-Output, One-Shot-Stil aus < 10 Zeichen / 1 Zeile) [V]. **Aber:** veröffentlichte Gewichte sind nur für Chinesisch (CASIA) und unterliegen der CASIA-Lizenz; für Latein muss man **selbst trainieren** (Paper hat IAM-OnDB-Experiment im Anhang) [V] – und IAM-OnDB ist **nur nicht-kommerziell** nutzbar [V]. Für ein kommerzielles Produkt braucht man also einen eigenen (deutschsprachigen) Trainingsdatensatz – den die App über ihre Nutzer-Vorlagen (mit Einwilligung) selbst aufbauen kann.
3. **Offline-Bild-Modelle (One-DM, DiffusionPen, Emuru …) + Vektorisierung: nicht empfohlen** als Hauptweg. Bild→Stroke (z. B. Google InkSight, Apache-2.0) funktioniert, verliert aber Strichreihenfolge-/Druck-Treue und Stil-Feinheiten; doppelte Fehlerquelle.
4. **Hardware:** MVP läuft auf jedem kleinen Server/VPS (CPU, < 1 GB RAM pro Worker). Phase 2: Training 1–4× 24–48-GB-GPU für einige Tage (DiffInk: 4× RTX A6000, ~3,5 Tage) [V]; Inferenz auf einer Consumer-GPU (z. B. RTX 4060/4070 / L4) komfortabel, CPU-Inferenz vermutlich möglich, aber langsam [U].

---

## 1. Vergleichstabelle

| Ansatz / Modell | Output | Few-Shot-Stil | Benötigte Proben | Code-Lizenz | Gewichte | Trainingsdaten | Inferenz | Nicht-englische Zeichen | Pflege |
|---|---|---|---|---|---|---|---|---|---|
| **Graves-RNN** – sjvasquez/handwriting-synthesis (2018) | Strokes | Priming (Stil-Imitation per Prefix), mäßig treu | 1 Zeile Priming | **keine Lizenz** (rechtlich nicht nutzbar) [V] | ja, im Repo [V] | IAM-OnDB | CPU, schnell | nein, festes engl. Alphabet [U] | inaktiv, TF1 [U] |
| Graves PyTorch-Reimpl. (X-rayLaser toolkit, vickianand …) | Strokes | Priming | 1 Zeile | je Repo prüfen [U] | teils (X-rayLaser, ONNX-Export) [V] | IAM-OnDB | CPU | nur mit Neutraining | gering |
| **DeepWriting** (ETH, CHI 2018) | Strokes | Stil/Inhalt getrennt (VAE) | wenige Wörter | unklar, Verweis auf Projektseite [U] | ja (alt) [U] | IAM-OnDB + Deepwriting-Set (294 Schreiber) [V] | CPU/GPU | nein | inaktiv |
| **DSD – Decoupled Style Descriptors** (Brown, ECCV 2020) | Strokes | gut, Zeichen-genaue Stilvektoren | wenige Wörter/Sätze | **Brown CS Copyright – keine kommerzielle Nutzung** [V] | **aktuell nicht verfügbar** (Stand 12/2025) [V] | BRUSH (170 Schreiber, 27.649 Samples, nicht-kommerziell) [V] | GPU empfohlen | nein | inaktiv |
| **SDT** – Style-Disentangled Transformer (CVPR 2023) | Strokes (Online, mit Schreibreihenfolge) | gut, Writer- + Zeichen-Stil | ~10–15 Referenzzeichen [U] | MIT [V] | ja (CN/JP/EN-Configs) [V] | CASIA-OLHWDB, TUAT HANDS, CASIA-EN | GPU | Zeichen-Ebene, kein Zeilen-Layout | wenig aktiv (letzte News 2025) [V] |
| **OLHWG** (2024, Glyph + Layout entkoppelt) | Strokes | ja | Referenzzeichen | prüfen [U] | prüfen [U] | CASIA (Chinesisch) | GPU | CN-Fokus | – |
| **DiffInk** (SCUT, ICLR 2026) | **Strokes, ganze Zeilen** | **One-Shot**, sehr gut (SOTA auf CASIA) [V] | 1 Zeile oder < 10 Zeichen [V] | **MIT** [V] | ja, aber **nur CASIA-Chinesisch**, CASIA-Lizenz [V] | CASIA-OLHWDB 2.0–2.2; IAM-OnDB nur im Anhang [V] | 5 DDIM-Schritte, ~58 Zeichen/s auf RTX A6000 [V] | Latein **erfordert Neutraining** [V]; max. 52 Zeichen/Zeile [V] | aktiv (Releases 2026) [V] |
| **InkFormer** (SCUT, TMLR 2026) | Strokes, Zeichen-Ebene → Signaturen | ja (Style-Transformation) | Referenzzeichen | MIT [V] | auf Anfrage, CASIA-Lizenz [V] | CASIA | GPU | CN-Fokus | neu |
| **TrInk** (Microsoft Research Asia, EMNLP 2025) | Strokes | Stilkonsistenz evaluiert, Few-Shot unklar [U] | – | **kein Code veröffentlicht** [V] | nein | IAM-OnDB [V] | – | EN | – |
| **BoundInk** (arXiv 2604.02103, 2026) | Strokes, Zeilen mit Kursiv-Verbindungen | writer-conditioned | – | **kein Code** [V] | nein | nicht genannt | – | unklar | – |
| **DiffMath** (SCUT, 2026) | **Strokes für LaTeX-Formeln** | **kein Stil-Input** beschrieben [V] | – | Code "coming soon" [V] | nein | MathWriting (CC BY-NC-SA) [V] | GPU | Mathe | angekündigt |
| One-DM (ECCV 2024) | **Bild** | One-Shot | 1 Wortbild [V] | MIT [V] | ja [V] | IAM (EN) | GPU | nur EN-Release [V] | mittel |
| DiffusionPen (ECCV 2024) | **Bild** | Few-Shot | 5 Wortbilder [V] | MIT [V] | ja (HF) [V] | IAM; nutzt SD-1.5-VAE | GPU | EN | mittel |
| Emuru / Eruku (2025) | **Bild** (Zeilen) | Zero-Shot aus 1 Zeilenbild | 1 Zeile | prüfen [U] | HF [V laut Paper] | synthetisch, 100k Fonts (EN) [V] | GPU | EN | aktiv |
| VATr / VATr++, HiGAN+ | Bild | Few-Shot | ~15 Wortbilder (VATr) [U] | prüfen [U] | ja [U] | IAM | GPU | EN | gering |
| **InkSight** (Google, Bild→Ink) | Strokes aus Foto | – (Derendering) | – | **Apache-2.0** (Code + Small-p) [V] | Small-p auf HF [V] | – | CPU/GPU [V] | mehrsprachig (mT5) [U] | 2024/25 |
| **Glyph-Bibliothek (eigen)** | **Strokes + Druck, nativ** | perfekte Glyph-Treue, Variation synthetisch | ~1 Vorlage (≈ 15–30 min Schreiben) | eigener Code | – | Nutzer selbst | **CPU, ms** | **alles, was erfasst wird** | eigen |
| MyScript Text-to-Write API (kommerziell) | Monoline-**SVG** | 15 feste Profile; Nutzer-Klon "coming soon" [V] | – | proprietär | – | – | Cloud | u. a. Deutsch [V] | aktiv |
| Calligraphr (kommerziell) | Font (TTF/OTF, Outline) | – | Vorlage, bis 15 Varianten/Zeichen (bezahlt) [V] | proprietär | – | – | – | beliebig | aktiv |

---

## 2. Online-(Stroke-)Modelle im Detail

### Graves-RNN (sjvasquez/handwriting-synthesis)
- Klassiker (Graves 2013), LSTM + Mixture-Density-Netz + Attention-Window. Stil-Imitation über **Priming**: Eine echte Zeile wird als Prefix eingespeist, das Modell schreibt "im Stil" weiter. [V]
- Repo hat **keinen LICENSE-File** → standardmäßig "alle Rechte vorbehalten"; Issue #58 diskutiert genau das (calligrapher.ai basiert vermutlich darauf). [V] Für ein Produkt nicht verwendbar; eigene Re-Implementierung (Architektur ist frei aus dem Paper) wäre ok.
- Stärken: winzig, CPU-tauglich (calligrapher.ai läuft im Browser). Schwächen: Priming-Stiltreue nur grob, gelegentliche Aussetzer/Verschreiber, englisches Alphabet, Training nur auf IAM-OnDB (nicht-kommerziell).

### DeepWriting (ETH Zürich, CHI 2018)
- Conditional VAE, trennt Inhalt und Stil; Datensatz aus bereinigtem IAM-OnDB + eigene Daten (294 Schreiber, segmentiert). [V] Lizenz der Daten über Projektseite, vermutlich ebenfalls Research-only. [U] Heute veraltet.

### Decoupled Style Descriptors (DSD, Brown, ECCV 2020)
- Sehr gute Stiltreue durch zeichenabhängige Stilvektoren; liefert BRUSH-Datensatz. Lizenz: **"Brown CS Department Copyright Notice, does not allow commercial use"**, vortrainiertes Modell "Not currently available" (12/2025). [V] → Nur als Forschungsreferenz.

### SDT (CVPR 2023, dailenson/SDT)
- MIT, Gewichte verfügbar, Online-Output mit Strichreihenfolge; zeichenweise Generierung (primär CJK), Englisch-Config vorhanden. [V] Für ganze Zeilen bräuchte man eigenes Layout – passt konzeptionell zu einem "ML-Glyph-Generator" (Zeichen fehlen in der Vorlage → Modell erzeugt sie im Stil).

### DiffInk (ICLR 2026, awei669/DiffInk) – aktueller SOTA für Online-Zeilen
- **InkVAE** (sequenzieller VAE, latente Raum regularisiert mit OCR-Loss für Glyph-Korrektheit und Stil-Klassifikations-Loss) + **InkDiT** (Latent-Diffusion-Transformer, konditioniert auf Zieltext und Stil-Referenztrajektorie). [V]
- Stil aus **einer Referenzzeile oder < 10 Zeichen** (One-Shot). [V]
- Code MIT, Gewichte (Google Drive/Baidu) nur für CASIA-Chinesisch, Gewichte folgen CASIA-Lizenz. [V]
- Training: 4× RTX A6000, InkVAE ~16 h, InkDiT ~3 Tage; Inferenz 5 DDIM-Schritte, ~58 Zeichen/s (Batch 1, A6000). [V]
- Limitation laut Paper: Latein-Schriften **benötigen Neutraining**; IAM-OnDB-Experiment im Anhang zeigt inhalts-korrekte, stilkonsistente kursive Zeilen. Max. 52 Zeichen pro Zeile (datensatzbedingt). [V]
- Gleiche Gruppe: **InkFormer** (TMLR 2026, Zeichen → Signaturen, MIT) und **DiffMath** (Formeln, Code angekündigt). [V] → Diese Gruppe ist aktuell die aktivste im Feld.

### TrInk (Microsoft, EMNLP 2025), BoundInk (2026), CASHG [U]
- TrInk: Transformer Encoder-Decoder, IAM-OnDB, CER −35,6 % vs. Vorgänger; **kein Code**. [V] BoundInk: grenz-/verbindungsbewusste Zeilengenerierung, **kein Code**. [V] Zeigen: Englische Online-Synthese ist 2025/26 deutlich besser geworden, aber offene, kommerziell nutzbare lateinische Gewichte gibt es **nicht**. [U – keine gefunden]

### Kernproblem aller ML-Online-Modelle für uns
- **Daten-Lizenz:** IAM-OnDB "non-commercial research purpose only" [V]; BRUSH nicht-kommerziell [V]; CASIA ebenfalls Research-Lizenz [U]; MathWriting CC BY-NC-SA 4.0 [V]. → Für ein kommerzielles Produkt keine "saubere" Trainingsbasis. Für ein privates/nicht-kommerzielles Projekt wäre IAM-OnDB-Training ok.
- **Umlaute/ß:** keiner der englischen Datensätze enthält sie. Workaround: Umlaute als Basisbuchstabe + Punkte (eigenen Stroke) nachträglich setzen; ß muss trainiert werden → Neutraining bzw. Fine-Tuning mit deutschen Daten nötig.
- **Halluzinationen:** Diffusions-/AR-Modelle verschreiben sich gelegentlich (fehlende/doppelte Buchstaben). Für Notizen, die Menschen lesen, braucht es eine OCR-Gegenprüfung (z. B. Re-Sampling bis Erkennung passt – "Sampling and Ranking", arXiv 2306.03103). [V Konzept]

---

## 3. Offline-Modelle (Bild) + Vektorisierung

- **One-DM** (1 Referenzbild, MIT, nur EN-Release), **DiffusionPen** (5 Referenzen, MIT, IAM, SD-1.5-VAE), **Emuru/Eruku** (Zero-Shot aus Zeilenbild, autoregressiv, auf 100k synthetischen Fonts trainiert), VATr/VATr++, HiGAN+. [V/U siehe Tabelle] Qualität bei Bildern ist 2025/26 sehr hoch, aber:
- **Bild→Stroke** ist ein zweiter fehleranfälliger Schritt:
  - **InkSight** (Google, Apache-2.0, ViT+mT5, Small-p-Gewichte öffentlich) wandelt Fotos von Handschrift in digitale Ink um – liefert plausible Strichreihenfolge, aber **keinen echten Druckverlauf**, Strichbreite wird nur geschätzt, Details/Stil gehen teilweise verloren. [V Existenz/Lizenz, U Qualität für unseren Zweck]
  - Klassische Skelettierung (Thinning + Pfad-Tracing, vgl. Tegaki-Pipeline) produziert Zentrallinien ohne natürliche Reihenfolge/Geschwindigkeit.
- **Fazit:** Nur sinnvoll, wenn ein Nutzer **nur Fotos** liefert. Dann besser: InkSight einmalig auf die *Proben* anwenden, um eine Glyph-Bibliothek zu befüllen (statt jede Ausgabe durch ein Bildmodell zu jagen). Als Hauptpipeline: nein.

---

## 4. Hybrid / Non-ML: Glyph-Bibliothek

### Prinzip
1. **Erfassung** im Browser (Pointer Events, `pressure`, `tiltX/Y`, Zeitstempel; Apple Pencil liefert ~240 Hz in Safari [U]): Vorlage mit Kästchen/Linien. Inhalt: a–z, A–Z, ä ö ü Ä Ö Ü ß, 0–9, Satzzeichen, Mathe-Symbole (+ − · × ÷ = < > ≤ ≥ ≈ ( ) [ ] { } √ ∫ ∑ π α β γ … Bruchstrich, Pfeile), je **3–5 Varianten**, dazu **häufige Bigramme/Verbindungen** im Deutschen (en, er, ch, de, ei, ie, in, te, nd, ge, st, sch, ck …) und einige Beispielsätze (zur Ableitung von Abständen, Baseline-Verlauf, Slant, Größe).
2. **Normalisierung:** Baseline/x-Höhe pro Glyph annotieren (automatisch aus Vorlagenlinien), Ein-/Austrittspunkte bei Schreibschrift bestimmen.
3. **Synthese:** Text → Wörter → Glyph-Auswahl (Bigramm bevorzugt, sonst Einzelglyph, zufällige Variante ohne direkte Wiederholung) → Verbindungen per kurzer Bézier-/Spline-Überblendung zwischen Austritt und Eintritt → Variation: kleine Affin-Transformation (Rotation ±2°, Skalierung ±5 %, Scherung ±3°), elastische Verzerrung (Perlin-Noise), Baseline-Drift über die Zeile, Wortabstands-Verteilung aus Nutzerdaten, Druckkurve übernehmen/leicht moduliert → Zeilenumbruch/Seitenlayout.
4. **Export** als Punktfolgen mit Druck → GoodNotes-Ink.

### Qualitätserwartung
- **Druckschrift / gemischt:** sehr gut, oft nicht von echt zu unterscheiden, da echte Strokes des Nutzers verwendet werden. Akademische Referenz: *My Text in Your Handwriting* (Haines, Mac Aodha, Brostow, ACM TOG 2016) – glyph-zentrierter Ansatz mit gelernten Abständen/Strichstärken, wirkte in User-Studien für Laien handgemacht. [V]
- **Stark verbundene Schreibschrift:** Übergänge sind die Schwachstelle; Bigramm-Bibliothek mildert. Hier liegt der Mehrwert eines späteren ML-Modells.
- Typische Artefakte: wiederkehrende identische Formen (Gegenmittel: mehr Varianten + Verzerrung), unnatürlich gleichmäßige Abstände (Gegenmittel: Verteilungen aus Beispielsätzen).

### Existierende Open-Source-Bausteine
- Keine fertige Bibliothek mit Jitter/Baseline-Drift für Stroke-Output gefunden. [V – Suche ohne Treffer] Verwandt: Tegaki (Font → animierte Stroke-Pfade), plot-writer/plotter-text (Einstrich-Text für Plotter), yashlamba/handwrite (Handschrift → Font), pen-simulator (Synthese für Pen-Forschung). → **Eigenimplementierung nötig**, Aufwand überschaubar (einige Wochen).

### Kommerzielle Referenzen
- **Calligraphr:** Font aus Vorlage, bis 15 Varianten/Zeichen (bezahlt), Randomisierung + Ligaturen; Output ist Outline-Font, keine Strokes. [V]
- **MyScript Text-to-Write API:** REST, Monoline-SVG, 15 Profile, Deutsch unterstützt, "Handwriting cloning" (eigene Schrift) "coming soon". [V] Interessant als Benchmark/Konkurrenz; MyScript ist auch der Erkennungs-Engine-Anbieter vieler Notiz-Apps. [U]
- Handwrytten u. ä.: Roboter-Stifte mit festen Fonts (Briefe), nicht relevant für eigene Handschrift. [U]
- calligrapher.ai: Graves-RNN im Browser, feste Stile. [U]

---

## 5. Mathe-Handschrift

### Empfohlener Weg (MVP): Layout-Engine + handgeschriebene Symbole
- LaTeX → **MathJax** (SVG-Output, Node serverseitig) oder **KaTeX** (HTML/CSS) rendern; aus dem Ergebnis **Position und Größe jeder Glyphe** extrahieren (MathJax-SVG liefert `<use>`-Elemente mit Transformationen und Glyph-IDs – am einfachsten auszuwerten [U]). Jede Glyphe durch die passende Nutzer-Glyphe ersetzen (Bounding-Box-Fit), Bruchstriche/Wurzelzeichen/Klammern als **gestreckte** Strokes (Linie mit leichtem Wackeln, Wurzel aus Haken + Linie) erzeugen.
- Danach "Handschriftisierung" des Layouts: Abstände leicht vergrößern/unregelmäßig machen, Exponenten etwas größer als im Satz, Baseline-Jitter – Handschrift ist weniger kompakt als TeX.
- Genau so erzeugen Forschungsgruppen synthetische Daten: **MathWriting** (Google, 230k menschliche + 400k synthetische Formeln; Synthese = LaTeX kompilieren, Bounding-Boxen extrahieren, mit handgeschriebenen Symbolen füllen) [V]; ebenso Waterloo-Arbeit (Erweiterung von Khuong et al.: Layout aus Satz, gefüllt mit Symbol-Samples) [V].
- **Schriftliches Rechnen** (Addition/Subtraktion untereinander, schriftliche Division, Übertrag-Ziffern): eigenes Grid-Layout (Ziffern in Spalten, Überträge klein), kein LaTeX nötig. **Einfache Skizzen/Geometrie** (Dreiecke, Kreise, Koordinatensystem, Pfeile): parametrisch erzeugte Linien/Kurven mit "Hand-Jitter" (wie rough.js/Excalidraw-Stil, aber als Strokes) + Beschriftungen aus der Glyph-Bibliothek. [U – eigene Konzeption]

### ML-Weg (später)
- **DiffMath** (2026): LaTeX → Trajektorien, latente Diffusion, MathML-Baum-basierte Struktur; Code "coming soon", **kein Stil-Input**, trainiert auf MathWriting (CC BY-NC-SA). [V] → Für personalisierte Handschrift nicht direkt nutzbar.
- Datensätze: **CROHME** (2011–2019/2023, InkML, ~8.8k Trainingsformeln 2014/16, wenig Zeitinformation) [V], **MathWriting** (InkML, größer, NC-Lizenz) [V], Detexify (Einzelsymbole).

---

## 6. Datensätze mit deutscher Handschrift (Strokes)

| Datensatz | Inhalt | Deutsch/Umlaute | Lizenz | Bewertung |
|---|---|---|---|---|
| IAM-OnDB | ~13k Zeilen, 221 Schreiber, Whiteboard, EN [V] | nein | nur nicht-kommerzielle Forschung [V] | Standard, aber EN + NC |
| IAMonDo | 1000 Dokumente, ~200 Schreiber, InkML, inkl. Diagramme [V] | vermutlich EN [U] | Research [U] | für Layout/Skizzen interessant |
| IBM-UB | Online + Offline, InkML | DE "future release" [V] | prüfen [U] | DE nicht verfügbar |
| OnHW (Fraunhofer IIS) | STABILO-IMU-Stift, DE/EN Zeichen/Wörter [V] | teils DE | Research [U] | **IMU-Signale, keine Trajektorien** – unbrauchbar |
| BRUSH (DSD) | 170 Schreiber, EN | nein | nicht-kommerziell [V] | – |
| HF finnbusse/v2testing | 11 Zeilen, DE mit ü/ß, dx/dy [V] | ja | MIT [V] | zu klein |
| MathWriting / CROHME | Formeln | n/a | CC BY-NC-SA / Research [V] | Mathe |

**Ergebnis:** Es gibt **keinen nennenswerten öffentlichen deutschen Online-Handschrift-Datensatz**. [V – keiner gefunden]

**Fine-Tuning-Machbarkeit:**
- Mit DiffInk-artigen Modellen: Vortraining auf IAM-OnDB (nur nicht-kommerziell!) + Fine-Tuning mit eigenem deutschen Material. Für robuste ß/Umlaut-Generierung grob **einige Tausend deutsche Zeilen von ≥ 50–100 Schreibern** nötig [U – Schätzung]. Diese entstehen als Nebenprodukt der App (Kalibrierungsvorlagen + Beispielsätze), **sofern Nutzer der Verwendung für Training ausdrücklich zustimmen** (DSGVO: Handschrift ist personenbezogen, ggf. biometrisch-nah).
- **Pro-Nutzer-Fine-Tuning** ist nicht nötig/sinnvoll: Few-Shot-Konditionierung (Referenzzeile) ist bei DiffInk & Co. gerade der Punkt. Optional: kleines LoRA-/Adapter-Fine-Tuning pro Nutzer [U].
- Umlaute lassen sich datensparend als **Basisbuchstabe + Diakritika-Stroke** modellieren (Punkte aus Nutzer-Glyphen nachträglich setzen).

---

## 7. Risiken

| Risiko | Bewertung | Gegenmaßnahme |
|---|---|---|
| **Lizenzen der Trainingsdaten** (IAM-OnDB, BRUSH, CASIA, MathWriting alle Research/NC) | hoch für kommerzielle Nutzung | MVP ohne ML; eigenen Datensatz mit Einwilligung aufbauen |
| **Code ohne Lizenz** (sjvasquez) / NC-Code (DSD) | hoch | nur MIT/Apache-Code nutzen (DiffInk, SDT, One-DM, DiffusionPen, InkSight) oder Eigenimplementierung |
| **Missbrauch / Fälschung** (Unterschriften, Dokumente in fremder Handschrift) | hoch, rechtlich & reputativ | nur eigene Handschrift (Verifikation, dass Proben live im Browser vom Konto-Inhaber geschrieben werden), keine Signatur-Funktion, Wasserzeichen/Metadaten in Ink, AGB |
| **Datenschutz** (Handschrift = personenbezogen) | mittel–hoch | Speicherung verschlüsselt, Löschung, Opt-in für Trainingsnutzung |
| **ML-Halluzinationen** (Verschreiber) | mittel | OCR-Rückprüfung + Re-Sampling; Fallback auf Glyph-Bibliothek |
| **Kursiv-Übergänge** im Glyph-Ansatz | mittel | Bigramm-Vorlagen, später ML-Zeilenmodell |
| **GoodNotes-Format** (Ink-Repräsentation, Druck → Strichbreite) | mittel, separat zu klären | siehe Format-Recherche; Synthese-Output generisch als (x, y, t, p) halten |
| **Abhängigkeit von Forschungscode** (Python 3.8/3.9, CUDA, wenig Wartung) | mittel | in Docker kapseln, eigene Inferenz-Wrapper, ONNX-Export prüfen |
| **Nutzeraufwand** für Vorlage (15–30 min) | mittel (UX) | gestufte Vorlage: Basis-Alphabet zuerst, Mathe/Bigramme optional; fehlende Zeichen anfangs aus Fallback-Variante ableiten |

---

## 8. Empfehlung & Hardware

### MVP (Phase 1) – Glyph-Bibliothek + Layout-Engines
- Browser-Erfassung (Pointer Events mit Druck/Tilt/Zeit) → Vorlage mit Varianten + Bigrammen + Beispielsätzen.
- Synthese-Engine in TypeScript, isomorph in Browser und Worker ([ADR-0008](../architecture/decisions/ADR-0008-isomorphe-engine-seed.md)), Text-Layout (Zeilenumbruch, Lineatur/Karo des Ziel-Papiers), **Mathe via MathJax-SVG → Glyph-Platzierung**, schriftliches Rechnen über eigenes Grid, Skizzen parametrisch mit Jitter.
- ~~Optional: InkSight für Foto-Proben~~ → **nicht geplant**, da nur live geschriebene Proben erlaubt sind ([Spec 09](../specs/09-konten-und-datenschutz.md)).
- **TS-Hinweis Mathe:** `mathjax-full` läuft unter Bun/Node und im Browser. Der SVG-Output liefert `<use>`-Glyphen mit Transformationen, aus denen sich Box-Positionen lesen lassen.
- **Hardware:** beliebiger Linux-Server/VPS, 2–4 vCPU, 2–4 GB RAM reichen für viele Nutzer; Synthese im Millisekundenbereich pro Seite [U – Schätzung]. Mit InkSight-Small zusätzlich ~1–2 GB RAM, CPU-Inferenz einige Sekunden pro Zeile [U].

### Phase 2 – ML für natürlichere Fließtext-Zeilen
- **DiffInk-Architektur** (MIT) auf lateinische Schrift trainieren: (a) zum Prototyping auf IAM-OnDB (nur nicht-kommerziell!), (b) für Produktion auf eigenem, eingewilligtem deutsch/englischem Datensatz. Stil-Referenz = Beispielsätze aus der Nutzervorlage. Glyph-Bibliothek bleibt Fallback und Quelle für Mathe/Sonderzeichen.
- Alternativ/ergänzend: SDT (MIT) als "fehlendes-Zeichen-im-Nutzerstil"-Generator.
- OCR-Gate (z. B. eigener Online-HTR oder Tesseract auf Rendering) gegen Verschreiber.
- **Hardware Phase 2:**
  - Training: 1× 48-GB-GPU (RTX A6000/L40S) ~1–2 Wochen oder 4× A6000 ~3–4 Tage (Paper-Wert) [V für 4×A6000]; Cloud-Miete statt Kauf empfohlen.
  - Inferenz: 1 Consumer-/Inferenz-GPU mit 8–16 GB (RTX 4060 Ti 16 GB, RTX 4070, NVIDIA L4) für mehrere gleichzeitige Nutzer; DiffInk ~58 Zeichen/s auf A6000 bei Batch 1 → eine Notizseite (~1500 Zeichen) in ~30 s, mit Batching deutlich schneller [V Basiswert, U Hochrechnung]. CPU-Inferenz bei 5 DDIM-Schritten vermutlich möglich, aber um Faktor 10+ langsamer [U].

### Phase 3 (optional)
- Beobachten: DiffMath-Code-Release (Formel-Trajektorien), multilingual-DiffInk (von Autoren angekündigt), MyScript "Handwriting cloning" (als Make-or-Buy-Option, sofern Stroke-Output und On-Prem/Datenschutz passen).

---

## 9. Quellen

Online-Synthese
- Graves-RNN, sjvasquez: https://github.com/sjvasquez/handwriting-synthesis · Lizenz-Issue: https://www.github.com/sjvasquez/handwriting-synthesis/issues/58 · Ecosyste.ms (License: None): https://repos.ecosyste.ms/hosts/GitHub/repositories/sjvasquez%2Fhandwriting-synthesis
- PyTorch-Reimplementierungen: https://www.github.com/X-rayLaser/pytorch-handwriting-synthesis-toolkit · https://github.com/vickianand/handwriting-synthesis
- DeepWriting: https://www.github.com/emreaksan/deepwriting · https://arxiv.org/abs/1801.08379
- DSD / BRUSH: https://github.com/brownvc/decoupled-style-descriptors · https://dsd.cs.brown.edu/ · https://arxiv.org/pdf/2008.11354
- SDT: https://github.com/dailenson/SDT · https://arxiv.org/abs/2303.14736
- OLHWG: https://arxiv.org/html/2410.02309v3 · https://github.com/singularityrms/OLHWG
- DiffInk: https://arxiv.org/abs/2509.23624 · https://github.com/awei669/DiffInk · https://iclr.cc/virtual/2026/poster/10008981
- InkFormer: https://github.com/awei669/InkFormer
- TrInk: https://arxiv.org/abs/2508.21098 · Demo: https://akahello-a11y.github.io/trink-demo/
- BoundInk: https://arxiv.org/abs/2604.02103
- Diffusion models for Handwriting Generation (2020): https://arxiv.org/pdf/2011.06704
- Sampling and Ranking for Digital Ink Generation: https://arxiv.org/pdf/2306.03103

Offline / Vektorisierung
- One-DM: https://github.com/dailenson/One-DM · https://arxiv.org/abs/2409.04004
- DiffusionPen: https://github.com/koninik/DiffusionPen · https://arxiv.org/abs/2409.06065
- Emuru: https://arxiv.org/abs/2503.17074 · Eruku: https://arxiv.org/abs/2510.23240
- InkSight: https://arxiv.org/abs/2402.05804 · https://huggingface.co/Derendering/InkSight-Small-p · https://research.google/blog/a-return-to-hand-written-notes-by-learning-to-read-write/

Hybrid / kommerziell
- My Text in Your Handwriting: https://www.doi.org/10.1145/2886099 · https://reality.tf.fau.de/projects/haines/haines16handwriting.html
- Calligraphr: https://www.calligraphr.com/en/features/ · https://www.calligraphr.com/en/pricing/ · https://www.calligraphr.com/en/docs/faq/
- MyScript Text-to-Write API: https://www.myscript.com/text-to-write-api/
- Tegaki: https://github.com/gkurt/tegaki · plot-writer: https://www.npmjs.com/package/@nclslbrn/plot-writer · plotter-text: https://github.com/cadin/plotter-text · pen-simulator: https://github.com/xuguodong1999/pen-simulator

Mathe
- DiffMath: https://arxiv.org/html/2606.19939 · https://github.com/awei669/DiffMath
- MathWriting: https://arxiv.org/abs/2404.10690
- CROHME-Augmentation (Le et al.): https://arxiv.org/pdf/1901.06763
- Waterloo-Synthesizer (Heska): https://uwaterloo.ca/computational-mathematics/sites/default/files/uploads/documents/vincenzo_heska_-_research_paper.pdf

Datensätze
- IAM-OnDB: https://fki.tic.heia-fr.ch/databases/iam-on-line-handwriting-database · https://fki.tic.heia-fr.ch/databases/download-the-iam-on-line-handwriting-database
- IAMonDo: https://www-live.dfki.de/fileadmin/user_upload/import/5238_das-2010-IAMonDo.pdf
- IBM-UB: https://cubs.buffalo.edu/HWdata/
- OnHW (Fraunhofer IIS): https://iis.fraunhofer.de/de/ff/lv/dataanalytics/anwproj/schreibtrainer/onhw-dataset.html
- HF German strokes (Mini): https://huggingface.co/datasets/finnbusse/v2testing
