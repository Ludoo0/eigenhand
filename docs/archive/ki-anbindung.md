# Archiv – KI-Anbindung (Claude API)

> **Status:** Verworfen · **Stand:** 2026-11-26 · **Entscheidung:** [ADR-0004 Keine KI-Anbindung](../architecture/decisions/ADR-0004-keine-ki.md)

Diese Recherche stammt aus der ersten Projektidee: Antworten per Claude erzeugen und Arbeitsblätter per Vision analysieren. Sie wurde **verworfen**. Die App setzt nur getippten oder eingefügten Text um. Sie bleibt als Referenz erhalten, falls später z. B. eine **optionale** Erkennungshilfe gewünscht wird. Die Fakten (Preise, Modelle, API-Details) sind auf dem Stand von 11/2026 und müssen vor einer Wiederverwendung neu geprüft werden.

## Gründe für das Verwerfen
- Anthropics Usage Policy verbietet, KI-gestützte Arbeiten ohne Erlaubnis oder Kennzeichnung einzureichen. Für Produkte mit Minderjährigen gelten zusätzliche Auflagen.
- Die Claude-API bietet kein EU-Processing (nur `us`/`global`) → Drittlandtransfer.
- Kennzeichnungspflichten nach EU AI Act Art. 50 für synthetische Inhalte.
- Das Produkt ist ohne KI einfacher, günstiger und datensparsamer.

## Kernfakten (Stand 11/2026, [V] laut platform.claude.com)
- **Modelle:**

  | Modell | Input / Output pro 1 Mio. Tokens |
  |---|---|
  | `claude-opus-5-5` | 4 $ / 20 $ |
  | `claude-sonnet-5-5` | 2 $ / 10 $ |
  | `claude-haiku-5-5` | 0,10 $ / 0,50 $ |
- **Bilder:**
  - High-Res-Tier: lange Kante bis 2576 px bzw. 4784 visuelle Tokens (Formel `⌈B/28⌉ × ⌈H/28⌉`). A4 passt mit ≈ 1629 × 2304 px.
  - Bounding Boxes kommen in Pixeln des intern skalierten Bildes und sind „approximate“. Normierte Koordinaten funktionieren schlecht.
  - `transformations.oversized_image: "error"` verhindert stilles Skalieren.
  - PDF-Dokumentblöcke eignen sich nicht für Koordinaten → selbst rastern.
- **Structured Outputs:**
  - `output_config.format` mit JSON Schema. Keine Längen- oder Zahlen-Constraints, keine rekursiven Schemas.
  - Erzwungenes `tool_choice` gibt auf Opus/Sonnet 5.5 einen 400-Fehler. Kein Prefill.
- **Retention:**
  - Standardmäßig keine Speicherung; geflaggte Inhalte bis zu 2 Jahre.
  - Files API speichert bis zur Löschung, Batch API 29 Tage.
  - Modelle mit 30-Tage-Retention (Fable/Mythos) meiden.
- **Kosten** pro Hausaufgabe (≈ 13k Input / 6k Output): Opus ≈ 0,17 $, Sonnet ≈ 0,09 $, Haiku ≈ 0,005 $.
- **Arbeitsblatt-Idee:** CV-Kandidaten mit Nummern ins Bild zeichnen („Set-of-Marks“). Claude wählt nur IDs, die Box rastet auf die erkannte Linie ein.
- **Mathe-Format:** eingeschränkter Token-AST statt LaTeX, flach, weil keine rekursiven Schemas erlaubt sind. Diese Idee lebt in [Spec 03 Markup](../specs/03-texteingabe-und-markup.md) ohne KI weiter.

## Quellen
- Vision: https://platform.claude.com/docs/en/build-with-claude/vision
- Coordinates: https://platform.claude.com/docs/en/build-with-claude/vision-coordinates
- PDF support: https://platform.claude.com/docs/en/build-with-claude/pdf-support
- Structured outputs: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- Data retention: https://platform.claude.com/docs/en/manage-claude/api-and-data-retention
- Data residency: https://platform.claude.com/docs/en/manage-claude/data-residency
- Pricing: https://claude.com/pricing
- Usage Policy: https://www.anthropic.com/legal/aup
- Guidelines for Organizations Serving Minors: https://support.claude.com/en/articles/9307344-responsible-use-of-anthropic-s-models-guidelines-for-organizations-serving-minors
- Child safety guidance: https://support.claude.com/en/articles/15591275-child-safety-guidance-for-developers
- AI Act Art. 50 (Goodwin): https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force
- Digital Omnibus on AI (CMS): https://cms.law/en/gbr/publication/digital-omnibus-on-ai-adjusted-timelines-and-transitional-provisions-explained
