# ADR-0005 – Glyphen-Bibliothek statt ML-Synthese

> **Status:** Beschlossen · **Datum:** 2026-11-26 · **Grundlage:** [Recherche 02](../../research/02-handschrift-synthese.md)

## Kontext
Die Ausgabe müssen Vektor-Striche in der Handschrift des jeweiligen Nutzers sein. ML-Modelle mit Strichausgabe (DiffInk u. a.) haben keine lateinischen bzw. deutschen Gewichte, ihre Trainingsdaten sind nur für die Forschung lizenziert, und sie brauchen eine GPU.

## Entscheidung
- Pro Profil gibt es eine **Glyphenbibliothek** aus live geschriebenen Proben: Einzelzeichen mit 3–5 Varianten, häufige Bigramme und Mathe-Symbole.
- Die Engine setzt Text daraus zusammen und variiert ihn kontrolliert: Grundlinie, Größe, Neigung, Jitter, Abstände.
- Mathe: Layout über `mathjax-full`, die Symbole aus der Bibliothek.
- Die Engine-Schnittstelle (`renderBlock(block, box, library, params, rng) → Stroke[]`) bleibt so allgemein, dass später ein ML-Generator dahinter passt (Roadmap Phase 5).

## Folgen
- + CPU-only, lizenzfrei, echte Strichdynamik, jedes erfasste Zeichen ist verfügbar.
- − Proben aufnehmen dauert ca. 15–30 min (gestuft: Basis zuerst).
- − Stark verbundene Schreibschrift wirkt an Übergängen zusammengesetzt.
