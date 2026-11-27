# ADR-0011 – MathJax als Box-Setzer für Mathe-Layout

> **Status:** Vorgeschlagen (vom Hypervisor während der Abwesenheit des Inhabers getroffen, Freigabe ausstehend) · **Datum:** 2026-11-27

## Kontext
Phase 2 verlangt Mathe-Notation (`3/4`, `2^3`, `sqrt()`, `$LaTeX$`) in der Handschrift des Profils (REQ-RMP-021/022). Die Engine muss isomorph und deterministisch bleiben (ADR-0008) und darf keine KI nutzen (ADR-0004). Zur Wahl standen `mathjax-full` 3.2.1 und `@mathjax/src` 4.1.3. Version 4 ist 34 MB groß, lagert die Schriften aus und hängt von einer RC-Version der Speech-Rule-Engine ab.

## Entscheidung
- **`mathjax-full` 3.2.1** dient nur als Box-Setzer: TeX wird über den liteAdaptor zu SVG, ohne DOM. Geladen werden nur die TeX-Pakete base, ams und gensymb.
- Die Engine liest die Positionen aus dem SVG-Elementbaum (`data-mml-node`, `data-c`, `transform`, `rect`). Die undokumentierte interne BBox-API nutzt sie nicht. Jede Box wird nach Regeln pro Symbolklasse durch Profil-Glyphen ersetzt. Bruchstriche und Wurzeln werden gestreckt und mit Wackeln gezeichnet.
- Alltagsnotation wird im Markup nach TeX übersetzt (`simpleToTex`). Konservative Kontextregeln verhindern Fehltreffer (`m/s`, Telefonnummern). `\` maskiert Sonderzeichen.
- Das schriftliche Rechnen (```` ```rechnen ````) nutzt kein MathJax, sondern ein eigenes Kästchen-Layout auf dem `paperGeometry()`-Raster: eine Ziffer pro 5-mm-Kästchen.
- **Laden:** `loadMathSupport()` lädt lazy einen eigenen Chunk von etwa 1,6 MB. Vorschau, Export-Pipeline und Worker müssen es vor `layout()` aufrufen, sonst wäre das Ergebnis nicht bitgleich.
- Ein Update von MathJax verändert die Ausgabe und erhöht deshalb `ENGINE_VERSION`.

## Folgen
- + Ausgereifter TeX-Satz ohne eigene Formel-Layout-Engine. Deterministisch, unter Bun headless getestet: Korpus mit 30 Aufgaben, Karo-Test, Regressions-Hash.
- + Texte ohne Formeln laden MathJax nicht.
- − Etwa 1,6 MB zusätzlicher Chunk, sobald Formeln vorkommen.
- − Die Auswertung des SVG-Baums hängt vom Ausgabeformat von MathJax 3 ab. Ein Update braucht die Regressionstests.
- − Ungetestet: MathJax im Produktions-Build im Browser und auf dem iPad, getestet nur im Vite-Dev-Server und unter Bun.
