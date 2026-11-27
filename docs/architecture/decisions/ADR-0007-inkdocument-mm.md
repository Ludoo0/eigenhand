# ADR-0007 – InkDocument in Millimetern als Zwischenformat

> **Status:** Beschlossen · **Datum:** 2026-11-26

## Kontext
Proben werden auf Bildschirmen unterschiedlicher Größe erfasst, Seiten sind A4/A5 mit echten Lineaturen (mm), GoodNotes rechnet in PDF-Punkten × 11/6, PDF in pt. Ohne gemeinsame Einheit drohen Skalierungsfehler.

## Entscheidung
- Alle Geometrie (Proben, Glyphen, Layout, Felder, Striche) liegt in **Millimetern**, mit Ursprung oben links und y nach unten.
- Das Zwischenformat `InkDocument` (Seiten → Hintergrund + Strokes → Points `{x, y, t?, p?, tiltX?, tiltY?}`) ist in `packages/ink-core` als TS-Typ und zod-Schema definiert ([Spec 08](../../specs/08-datenmodell.md)).
- Umrechnungen gibt es nur an den Rändern: Recorder (px → mm, kalibriert), Vorschau (mm → SVG-Viewbox), Exporter (mm → pt → GoodNotes-Einheiten: `mm × 72/25,4 × 11/6`).

## Folgen
- + Exporter sind austauschbar, Tests sind einheitlich.
- − Der Recorder muss kalibrieren (CSS-px ↔ mm über bekannte Feldgröße).
