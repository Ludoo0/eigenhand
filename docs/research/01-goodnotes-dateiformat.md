# Recherche 01 – GoodNotes-Dateiformat: `.goodnotes`-Dateien mit nativen, editierbaren Stiftstrichen erzeugen

> **Status:** Abgeschlossen (Recherche) · **Stand:** 2026-11-27 · **Verwandt:** [Spec 06 Export](../specs/06-export.md), [ADR-0006](../architecture/decisions/ADR-0006-goodnotes-export-pdf-fallback.md), [Roadmap Phase 0](../specs/11-roadmap.md)

Methode: Websuche, GitHub-Repos/-Issues/-Wikis, GoodNotes-Support/Feedback-Seiten (teilweise nur über Suchmaschinen-Snippets erreichbar, da `support.goodnotes.com` automatisierte Abrufe mit HTTP 403 blockiert).

Legende: **[V]** = durch mindestens eine Primärquelle belegt (Code/Doku eines Projekts mit Gerätetest oder offizielle GoodNotes-Aussage) · **[T]** = von Dritten behauptet, aber nicht unabhängig geprüft · **[U]** = unsicher / eigene Schlussfolgerung / offen.

---

## 0. Zusammenfassung & Urteil

1. **Machbar, aber inoffiziell.** `.goodnotes` ist ein **ZIP-Container** mit **Protobuf-Datensätzen** (varint-längenpräfixiert), Strichgeometrie als **Apple-LZ4 (`bv41`) komprimierte „tpl“-Binärpakete** (Troy Hansons TPL-Format) und PDF-Anhängen als Seitenhintergrund. **[V]**
2. **Es existieren seit Herbst 2026 mehrere Open-Source-Projekte, die `.goodnotes` auch SCHREIBEN** – das wichtigste ist **`Taylor-Nilsen/goodnotes-codec`** (Python, MIT, Lesen+Schreiben, verlustfreies Round-Trip auf 206 Dokumenten, Importtests in **GoodNotes für Mac 7.0.60** in mehreren Runden). Ballpoint- und Highlighter-Striche, Essentials-Papier (liniert/kariert/gepunktet), PDF-Seitenhintergründe wurden dort als funktionierend gemeldet. **[V/T]** (vom Projekt selbst gemeldet, nicht von uns geprüft)
3. **Alle Projekte sind sehr jung (Aug.–Nov. 2026), haben 0–12 Sterne und keine offizielle Absicherung.** Kein Projekt hat bisher dokumentiert einen Import auf **iPad** mit aktueller Version systematisch getestet. **[V]**
4. **Aktuelle App ist nicht mehr „GoodNotes 6“**, sondern seit Sept. 2025 einfach „Goodnotes“ (intern Version **7.x**, 2026: 7.1.x). Das Dateiformat ist dasselbe Grundformat wie GN5/GN6 (ZIP + Protobuf + tpl); beobachtete `schema.pb`-Versionen: **24**, **25** und **35**. **[V]** (Schema-Werte aus verschiedenen Projekten)
5. **PDF-Ink-Annotationen (`/Subtype /Ink`) werden von GoodNotes beim PDF-Import NICHT in editierbare Striche umgewandelt.** GoodNotes-Support sagt sinngemäß: exportiert man Notizen als PDF und importiert sie wieder, sind die Annotationen nicht mehr editierbar – das gilt sogar für GoodNotes' eigenen „Editable“-PDF-Export. Kein Beleg für irgendeinen Konvertierungspfad. **[V]** für eigene Exporte (offizielle Support-Aussage), **[U → sehr wahrscheinlich]** für fremde `/Ink`-Annotationen (kein Gegenbeweis gefunden; 10-Minuten-Gerätetest empfohlen).
6. **Kein anderes Importformat** (Bilder, Word/PowerPoint, PencilKit, Notability `.note`) liefert editierbare Striche. Bilder/PDF werden nur als Hintergrund/Bild eingebettet. **[V]** für die unterstützte Formatliste, **[U]** für PencilKit/.note (nirgends als Importformat genannt).

**Urteil:** Der **einzige Weg zu nativen, editierbaren Strichen ist ein selbst erzeugtes `.goodnotes`-Archiv.** Das ist technisch realistisch (es gibt funktionierende Referenz-Writer), aber ein **Reverse-Engineering-Risiko**: jedes GoodNotes-Update kann den Import brechen, und die AGB verbieten Reverse Engineering der „Goodnotes Services“. Empfehlung: **Primär `.goodnotes`-Writer (Ballpoint-Striche, konstante Breite pro Strich, PDF-Hintergrund)** auf Basis der Erkenntnisse von `goodnotes-codec`, mit **automatischen Regressionstests + Gerätetests**; **Fallback: PDF mit vektoriell eingebrannter Handschrift** (nicht editierbar, aber überall darstellbar).

---

## 1. Interne Struktur des `.goodnotes`-Formats

### 1.1 Container **[V]**
- Gewöhnliches **ZIP** (Deflate, UTF-8-Namen, keine Extra-Felder – so schreibt GoodNotes-Export laut `Yezun-hikari/handwriting`).
- Beobachtete Einträge (Reihenfolge wie in `natural-ink`/`goodnotes-codec`):

| Eintrag | Inhalt |
|---|---|
| `schema.pb` | Protobuf, Feld 1 = Schemaversion (beobachtet 24, 25, 35) |
| `document.info.pb` | Dokument-Metadaten (bei generierten Dateien leer möglich) |
| `index.search.pb` + `search/<id>` | Handschrift-/OCR-Suchindex (kann leer bleiben/entfernt werden) |
| `index.notes.pb` | Seitenverzeichnis: Page-UUID → `notes/<UUID>` |
| `index.attachments.pb` | Anhangsverzeichnis: UUID → `attachments/<UUID>` |
| `index.events.pb` | **Operations-/Ereignislog** (CRDT-artig), bestimmt u. a. Seitenreihenfolge, Papier, Anhänge |
| `notes/<UUID>` | pro Seite ein Datensatzstrom: Striche, Formen, Text, Bilder |
| `attachments/<UUID>` | eingebettete PDFs (Hintergründe), Bilder, Audio – ohne Dateiendung |
| `thumbnail.jpg` | Vorschaubild |

- Alle `.pb`-Dateien: Folge von **varint-Länge + Protobuf-Nachricht**. Es gibt **keine offiziellen `.proto`-Schemata**; die Projekte decodieren schemalos. `goodnotes-codec` hat laut PR #11 Feldnamen aus dem **WebAssembly-Swift-Kern der GoodNotes-Web-App** (SwiftProtobuf-Namenstabellen) gewonnen. **[T]**
- `index.notes.pb` gibt Seiten in **Erzeugungs-**, nicht Anzeigereihenfolge an; die Reihenfolge ergibt sich aus Page-Order-Events in `index.events.pb` (letztes Event gewinnt). **[V]** (Kaih1825-Wiki)

### 1.2 Ereignislog `index.events.pb` **[V/T]**
- Datensätze `{1: Ziel-Objekt-ID, <Typnummer>: Body}`; Body enthält Zeitstempel, Event-UUID, Geräte-ID, **Hybrid-Logical-Clock/Lamport-Zähler** und Versionsstempel (Zähler + Zufallswert).
- Wichtige Typen (laut `goodnotes-codec/docs/FORMAT.md` bzw. `handwriting`): 2 = Papier-Layer, 6 = Anhang hinzugefügt, 10/102/104 = Seiteneinfügung/Link/Ink-Datei, 30 = Dokument, 54 = Seite, 57/63/65 = Lesezeichen/Rotation/Gliederung, 105 = Suchindex (nur für PDFs), 160/161 = Audio.
- **Import-Fallen (gemeldet):**
  - Ohne Anhang-Event (Typ 6) ignoriert GoodNotes den Anhang. **[T]**
  - Fehlende „notes version“ führte dazu, dass GoodNotes beim Import Elemente neu verschlüsselt und Bilder durch Cloud-Sync/Share-Link gelöscht wurden (goodnotes-codec PR #14). **[T]**
  - Falsche Seitenschlüssel → „Seite am Ende hinzufügen“ funktionierte nicht (PR #16). **[T]**
  - Ein ungültiges Dokument kann die App **zum Absturz bringen** („a crash takes the whole import down“, Issue #8). **[T]**

### 1.3 Strich-Kodierung (`notes/<UUID>`) **[V/T]**
- Strich = Element-Datensatz (Feld 7 bzw. „element kind 7“) mit:
  - Feld 1: Strich-UUID; Versionsstempel, Geräte-ID, Sequenznummer
  - **Feld 2: Geometrie-Blob** = `bv41`-Blöcke (`bv41` + uint32 unkomprimiert + uint32 gespeichert + LZ4-Payload, Blöcke ≤ 32 KiB; `bv4-` = unkomprimiert) … abgeschlossen mit `bv4$`; Inhalt = **TPL-Paket** (`tpl\0`, Flags, Gesamtgröße, nullterminierter Formatstring, little-endian Werte)
  - **Feld 3: Stifttyp** – 0 = Kugelschreiber (Ballpoint), 1 = Füller, 4 = Pinsel, 5 = Bleistift
  - **Feld 4: Farbe** als RGBA-float32 (0.0–1.0), fehlende Kanäle = 0
  - Feld 5: Highlighter-Flag (Highlighter ist kein eigener Stifttyp)
  - Feld 9 bzw. Datensatzreihenfolge: z-Ordnung; Feld 6 im Trailer: Lasso-Verschiebung (dx/dy)
- TPL-Formatstrings:
  - **Ballpoint:** `vuA(v)A(S(uu))A(S(uuuu))vA(f)` → Typ, Breite (float32-Bits), Sichtbarkeits-/Pen-Flags, Startpunkt, Segmente (quadratische Kurven: Kontrollpunkt + Endpunkt), Breiten-Samples/Timing. Praktisch schreiben alle Writer **eine konstante Breite pro Strich** (Median/Mittelwert). **[V]**
  - **Füller/Pinsel:** Mittellinie **plus vorberechnete Umrisskontur** (CoreGraphics MoveTo/CubicTo/Arc). Naives Schreiben ließ GoodNotes **abstürzen** (Issue #7, später als behoben gemeldet). **[T]**
  - **Bleistift:** pro Punkt x, y, Azimut, Altitude, Kraft (force) + Textur-Seed. **[T]**
- **Druck:** echte Druckvariation nur bei Bleistift (force) bzw. als Füller/Pinsel-Kontur. Für Ballpoint = konstante Breite → für generierte Handschrift ausreichend; „Füller-Look“ wäre deutlich aufwendiger. **[V]**
- **Koordinatensystem:** Ursprung **oben links**, Seiteneinheiten = **PDF-Punkte × 11/6** (Standardseite 834,24 × 1078,825 Einheiten ↔ 455,04 × 588,45 pt). Zwei Projekte unabhängig übereinstimmend (11/6 bzw. 132/72). **[V]**

### 1.4 Seitenhintergrund / Papier **[V/T]**
- Jeder Seitenhintergrund ist ein **PDF-Anhang** (`attachments/<UUID>`) + Papier-Layer-Event; Seitengröße aus PDF-`/MediaBox`; Seite kann auf eine bestimmte PDF-Seite (`pageRange`) eines Anhangs zeigen. **Importierte Arbeitsblatt-PDFs** → als Anhang einbetten, jede Seite referenziert ihre PDF-Seite. goodnotes-codec meldet „PDF-page backgrounds … confirmed“ (Runde 8). **[T]**
- Eingebautes Papier („Essentials“) ist ebenfalls ein PDF-Anhang mit Namen `<template-id>_standard_1_<farbe> - <Name>` (Farbe 1 = gelb, 2 = weiß, 3 = schwarz). Geometrie: gepunktet (Abstand 16), kariert (16), schmal liniert (17,5 ab 50), weit liniert (25 ab 49,5) – Einheiten wie in der Quelle. **[T]**
- Pragmatisch: **eigene PDF-Hintergründe** für blanko/liniert/kariert generieren ist robuster als GoodNotes-interne Template-IDs nachzubauen. **[U]** (Empfehlung)

### 1.5 Prüfsummen / Integrität **[V/T]**
- **Keine Dateiprüfsummen/Signatur** gefunden; ZIP-CRC ist Standard. Ein 8-Byte-Rich-Text-Content-Hash ist unbekannt, GoodNotes akzeptiert beliebige Werte (Issue #9). **[T]**
- Kritisch sind stattdessen **semantische Konsistenz**: passende IDs (UUIDs, Page-/Notes-ID-Konvention „Page-ID + 1“), Events für jedes Objekt, Versionsstempel, Schemaversion. **[T]**
- Suchindex und Thumbnail dürfen leer/neu sein (Template-Ansatz von `handwriting` entfernt Suchindex). **[T]**

---

## 2. Projekte (Reverse Engineering) – Übersicht

Stand Metadaten: GitHub-API, 26.11.2026.

| Projekt | Sprache | Lizenz | Schreiben? | Getestete App | Aktivität / Sterne | Bemerkung |
|---|---|---|---|---|---|---|
| [Taylor-Nilsen/goodnotes-codec](https://github.com/Taylor-Nilsen/goodnotes-codec) | Python (stdlib) | MIT | **Ja** (Builder für Striche, Formen, Text, Bilder, Seiten, Papier) | GoodNotes **für Mac 7.0.60**, ≥8 Importrunden; Fixture aus GN6-Export | erstellt 10/2026, Push 17.11.2026, 1 ★ | **Bester Referenzpunkt.** `docs/FORMAT.md` detailliert; Pitfalls dokumentiert (Issues #7–#16) |
| [Kaih1825/parser-for-goodnotes](https://github.com/Kaih1825/parser-for-goodnotes) | Python | MIT | Nein (nur Lesen/Export JSON/SVG/PDF) | GN5 + GN6 Archive | erstellt 08/2026, Push 26.11.2026, 12 ★ | Beste **Lese-Doku** (Wiki 01–09), `LEGAL-NOTICE.md` |
| [Yezun-hikari/handwriting](https://github.com/Yezun-hikari/handwriting) | TypeScript (Browser) | **keine Lizenz** | **Ja** (Text → eigene Handschrift → `.goodnotes`, A4 liniert) | aus GN6-Exporten abgeleitet; kein dokumentierter Gerätetest | erstellt 11/2026, 0 ★ | **Fast identische Produktidee**, Template-Ansatz (leeres Export-Dokument als Basis). Ohne Lizenz nicht wiederverwendbar |
| [LambertAlpha/natural-ink](https://github.com/LambertAlpha/natural-ink) | – | MIT | Ja (experimentell, Ballpoint, Schema 24) | Owner-Test: Radieren, Lasso, Speichern ok; Version/Plattform nicht notiert | 10/2026, 8 ★ | `docs/goodnotes-format.md`; UUIDv5-IDs, frisches ZIP |
| [middleclicker/Goodnotes-Digitizer](https://github.com/middleclicker/Goodnotes-Digitizer) | – | MIT | Ja (über „gnnote“, Schema 24) | GoodNotes-Import nicht dokumentiert (nur Freenotes) | 11/2026, 2 ★ | Foto/Scan → Striche |
| [bennachtigall/handschrift-generator](https://github.com/bennachtigall/handschrift-generator) | – (PWA) | keine | Ja (Neuimplementierung nach Doku von inkterop/goodnotes-codec) | **Nicht auf Gerät getestet** | 11/2026, 0 ★ | Ebenfalls Handschrift-Generator; PDF-Fallback |
| [wakeupnemo/inkterop](https://github.com/wakeupnemo/inkterop) | – | MIT / CC BY 4.0 Doku | Nein (GN6 nur Lesen) | – | 10/2026, 0 ★ | Universal-Konverter, Protobuf-Walker, LZ4 |
| [Coobyk/oblyx](https://github.com/Coobyk/oblyx) | – | MIT | Nein | Schema 35 | 11/2026, 3 ★ | → SVG/PDF/PNG |
| [Emilthesleeper/hermes-goodnotes](https://github.com/Emilthesleeper/hermes-goodnotes) | – | MIT | Nein („no reliable open-source writer“) | Schema 24/25 | 10/2026, 0 ★ | Agent-Skill |
| [visoire/goodnotes-converter](https://github.com/visoire/goodnotes-converter) | JS (Browser) | MIT | Nein | – | 11/2026, 1 ★ | Client-seitiger Konverter |
| jakubfabrici/notability-goodnotes (PR „gnnote“) | – | – | Ja (synthetischer Container, nur flache Striche) | nur gegen Drittparser geprüft, Gerätetest offen | – | |

**Bewertung:** Das Ökosystem ist auffällig jung und vermutlich stark KI-gestützt entstanden („reverse-engineered with LLMs“ bei Kaih1825). Aussagen sind plausibel und decken sich untereinander (11/6-Skalierung, bv41/tpl, Feldnummern), aber **nur goodnotes-codec belegt systematische Importtests**, und das auf **macOS**, nicht iPad. **[V]**

---

## 3. GoodNotes 5 vs. 6 vs. aktuelle Version; Akzeptanz fremder Dateien

- **Versionslinie:** GoodNotes 5 → GoodNotes 6 (2023, gleiche App-ID) → seit Sept. 2025 „Goodnotes“ ohne Nummer (7.x; 2026: 7.1.x mit Liquid Glass, 7.1.16 im Aug. 2026). **[V]**
- **Format:** Grundstruktur über GN5/GN6/7 gleich (ZIP + Protobuf + tpl). Reader unterstützen noch ein „pre-2021 constant-width schema“ und unkomprimierte `bv4-`-Blöcke; neuere Elemente (Whiteboards, Text-Dokumente, Mathe) sind hinzugekommen. Schemaversionen 24/25/35 beobachtet → **Format entwickelt sich weiter**, ältere Schemaversionen werden aber offenbar weiterhin importiert (goodnotes-codec schreibt Schema-24-artige Dateien und importiert in 7.0.60). **[T]**
- GoodNotes-Support: in GoodNotes 6 erstellte Notizbücher sind in GN5 editierbar, neue Features ggf. nicht. **[V]**
- **Fremd erzeugte Dateien werden importiert:** Berichte von goodnotes-codec (Mac 7.0.60: Ballpoint/Highlighter, Formen, Text, Bilder, Essentials-Papier, PDF-Hintergründe ok; Füller/Pinsel zunächst Absturz; Lesezeichen-Favorit wird stets verworfen) und natural-ink (Radieren/Lasso/Speichern ok). **[T]**
- **Fehlschläge:** App-Absturz bei falscher Füller-Kontur; Ablehnung bei falscher Kommentarfarbe/ungültigem UTF-8; ein Nicht-GoodNotes-Testfixture crasht die App. **[T]**
- GoodNotes selbst bietet **kein offenes Format/API**; ein Feature-Request „Open Data Format for GoodNotes“ ist offen. **[V]**

---

## 4. Fallback: PDF-Ink-Annotationen & andere Formate

### 4.1 PDF `/Annot /Subtype /Ink`
- **Offizielle Support-Aussage:** „If you exported the notes in PDF format and re-imported the file, the annotations can't be edited anymore …“ (Artikel „I can't select my handwritten notes with the Lasso Tool“). Das betrifft GoodNotes' **eigenen** Export (auch „Editable“). **[V]** (über Suchmaschinen-Snippet; Seite blockt direkte Abrufe)
- Support: Lasso kann **in das PDF eingebettete Inhalte nicht auswählen**; Radierer kann PDF-Inhalt nicht löschen. **[V]**
- Feature-Request „Import external app annotations“ (01/2024): Annotationen aus anderen Apps werden beim Import „embedded into the PDF … making them uneditable within the app“. **[T]**
- Historisch (GoodNotes 4) wurden fremde Annotationen beim Import teils **gar nicht angezeigt**; Workaround war Flatten vor Import. **[V]**
- Ein Nutzer-Feedback (2022) berichtet ambivalent, dass manuell re-importierte Dateien „editierbar“ gewesen seien – vermutlich `.goodnotes` statt PDF; keine weitere Bestätigung. **[U]**
- **Fazit:** **Kein Beleg, dass GoodNotes `/Ink`-Annotationen in native Striche wandelt; mehrere Belege für das Gegenteil.** Als Fallback nur geeignet für „sieht handschriftlich aus, ist aber nicht editierbar“. Empfehlung: einmaliger Gerätetest mit einer PDF, die je eine `/Ink`-Annotation und einen Vektorpfad enthält. **[U → sehr wahrscheinlich nicht]**

### 4.2 Andere Formate
- Unterstützte Importformate (iPad/iPhone): **PDF, JPG/PNG, Word, PowerPoint, `.goodnotes`, `.goodnotes.zip` (Backup)**; Study Sets: csv/tsv/txt. Word/PPT werden zu PDF konvertiert. **[V]**
- **PencilKit-Zeichnungen** (`.drawing`), **Notability `.note`**, InkML, SVG: **nirgends als Import genannt**. Bilder werden als Bild-Element eingefügt (Lasso verschiebt das Bild, keine Striche). Support: gescannte/importierte Handschrift wird nicht vektorisiert. **[V]** für Formatliste, **[U]** für ausdrückliche Nicht-Unterstützung von PencilKit.
- Copy/Paste von Strichen zwischen GoodNotes-Dokumenten funktioniert intern; ein Weg, Striche über die Zwischenablage aus einer Web-App einzuschleusen, wurde nicht gefunden. **[U]**

---

## 5. Transferwege Web-App → iPad

| Weg | Status | Hinweis |
|---|---|---|
| **Download in Safari → „Teilen“ → „In Goodnotes öffnen“** | **[T]** praktikabel (so beschreiben es `handwriting` u. a.) | Content-Type `application/octet-stream` + `Content-Disposition: attachment; filename="x.goodnotes"` verwenden; bei `application/zip` droht, dass Safari die Datei als `.zip` speichert/entpackt **[U]** |
| **Web Share API** (`navigator.share({files})`) aus PWA | **[U]** iPadOS-Safari unterstützt Datei-Teilen generell; Annahme `.goodnotes` im Share-Sheet ungetestet | Bester UX-Kandidat |
| **Dateien-App / iCloud Drive** → in GoodNotes „Importieren“ | **[V]** Import aus Dateien-App ist Standardweg | Nutzer muss Datei manuell auswählen |
| **URL-Scheme `goodnotes://` / x-callback** | **[V] keins dokumentiert**; Feature-Requests offen | Nicht nutzbar |
| **GoodNotes Web / Windows / Android** | **[V]** importieren `.goodnotes` (Limit 200 MB Abo, 5 MB Free; PDF 1 GB) | Sync zum iPad nur über **Goodnotes Cloud** (Pro-Abo); „Special Edition“ ohne Cloud. Nützlich als **Testumgebung im Browser** (kein iPad nötig für Smoke-Tests) **[U]** |
| GoodNotes-Share-Links | **[V]** benötigen GoodNotes ≥ 5.5 | Erfordert, dass Dokument schon in GoodNotes liegt |

---

## 6. Rechtliches / AGB (kurz, keine Rechtsberatung)

- GoodNotes General Terms (Stand Sept. 2025), Abschnitt 3.4: verboten u. a. „decompile, decode, reverse engineer, disassemble, or otherwise attempt to discover the source code … or underlying structure … of the Goodnotes Services“, Zugriff über „non-public areas“ bzw. andere als öffentlich unterstützte Schnittstellen; Recht: England & Wales. **[V]**
- Analyse **eigener exportierter Dateien** zur **Interoperabilität** ist in der EU durch Art. 6 Software-RL 2009/24/EG (Dekompilierung zur Interoperabilität, vertraglich nicht abdingbar) bzw. § 69e UrhG tendenziell gedeckt; Dateiformate als solche sind nach EuGH *SAS Institute* (C-406/10) nicht urheberrechtlich geschützt. **[U]** (juristische Einschätzung, nicht geprüft)
- **Risiko:** Feldnamen aus dem WASM-Kern der GoodNotes-Web-App zu extrahieren (wie goodnotes-codec) ist näher an „reverse engineer the Services“ als reine Dateianalyse. Für ein kommerzielles Produkt: keine GoodNotes-Marken/Logos verwenden, nicht als offizielles Produkt auftreten, kein GoodNotes-Code/Templates übernehmen (z. B. Essentials-Papier-PDFs nicht mitliefern, eigene Hintergründe erzeugen), Haftungshinweis „inoffiziell“. Vor Launch juristisch prüfen lassen. **[U]**
- Lizenzen: goodnotes-codec, parser-for-goodnotes, natural-ink, inkterop = **MIT** (Wiederverwendung mit Lizenzhinweis möglich). `Yezun-hikari/handwriting` und `handschrift-generator` **ohne Lizenz** → Code nicht übernehmen, nur als Ideenquelle. **[V]**

---

## 7. Offene Risiken

1. **Formatbruch durch App-Updates** (Format undokumentiert, schnelle Release-Kadenz 7.1.x). Mitigation: Golden-File-Tests, Monitoring der Community-Projekte, schnelle Patch-Fähigkeit, PDF-Fallback.
2. **iPad-Import unbewiesen** für aktuelle Version – Tests bisher v. a. auf macOS. Erster Arbeitsschritt: Gerätetest.
3. **Absturz statt Fehlermeldung** bei fehlerhaften Dateien → schlechte UX; Datei muss strikt validiert sein (Re-Parse mit unabhängigem Reader vor Auslieferung).
4. **iCloud/Goodnotes-Cloud-Sync** und Share-Links können Inkonsistenzen erst später auslösen (z. B. fehlende notes version → Bilder gelöscht). Sync-Tests einplanen.
5. **Druck/Strichdynamik**: realistisch nur konstante Breite pro Strich (Ballpoint). Füller/Pinsel/Bleistift = hohes Absturzrisiko.
6. **Performance** bei vielen tausend Strichen pro Seite unbekannt.
7. **Suchbarkeit**: generierte Striche haben keinen Suchindex; GoodNotes indiziert Handschrift ggf. nachträglich neu **[U]**.
8. **Rechtlich**: AGB-Verbot von Reverse Engineering; Abmahn-/Sperr-Risiko gering bis mittel, aber nicht null.
9. **Qualität der Quellen**: viele Projekte sind wenige Wochen alt, 0–12 Sterne, vermutlich LLM-unterstützt – Angaben vor Übernahme selbst verifizieren.

---

## 8. Empfohlener Ansatz

### Primär: eigener `.goodnotes`-Writer (minimaler, konservativer Funktionsumfang)
1. **Spike (1–2 Tage):** Mit `goodnotes-codec` (MIT) eine Datei erzeugen: 1 Seite, PDF-Hintergrund, ein paar Ballpoint-Striche → auf **iPad mit aktueller Goodnotes-Version** importieren (Safari-Download + „In Goodnotes öffnen“ und Dateien-App), außerdem in GoodNotes Web. Prüfen: Lasso, Radieren (auch Teil-Radieren), Umfärben, Speichern/Wiederöffnen, iCloud-Sync auf zweites Gerät.
2. **Template-/Golden-File-Strategie:** Leere Referenzdokumente (blanko/liniert/kariert, Arbeitsblatt-PDF importiert) aus einer echten aktuellen GoodNotes-Installation exportieren und als Struktur-Referenz verwenden; generierte Dateien Event-für-Event gegen echte Exporte diffen.
3. **Funktionsumfang V1:** nur Ballpoint (Stifttyp 0), konstante Breite pro Strich, RGBA-Farbe, quadratische Segmente; Hintergründe ausschließlich als **eigene PDF-Anhänge** (selbst gerenderte Linien/Karos; importierte Arbeitsblätter als PDF-Anhang mit `pageRange` pro Seite); Koordinaten = PDF-pt × 11/6, Ursprung oben links. Kein Füller/Bleistift, keine Text-/Mathe-Elemente.
4. **Implementierung:** Writer in TypeScript (Paket `packages/goodnotes`), siehe §8a. Vor der Auslieferung wird jede Datei mit einem **unabhängigen Reader** re-parst und validiert. Das ist der eigene TS-Reader, in CI zusätzlich parser-for-goodnotes als Zweitmeinung.
5. **CI-Regression:** Bei jedem GoodNotes-Update Golden-Files erneut exportieren und vergleichen; manueller Geräte-Smoke-Test-Plan.

### Fallback: PDF mit eingebrannter Vektor-Handschrift
- Gleiche Strichdaten als **Vektorpfade im Seiteninhalt** (oder als `/Ink`-Annotationen für andere PDF-Apps) – sieht in GoodNotes korrekt aus, ist aber **nicht als Strich editierbar** (Nutzer kann darüber weiterschreiben). Funktioniert garantiert in GoodNotes, Notability, Web.
- Automatischer Fallback, wenn der Writer für die Ziel-App-Version als „gebrochen“ markiert ist (Feature-Flag).

---

## 8a. Umsetzung in TypeScript/Bun

Der Projekt-Stack ist Bun + TypeScript ([ADR-0001](../architecture/decisions/ADR-0001-bun-typescript.md)). goodnotes-codec (Python, MIT) dient deshalb **nur als Referenz**. Die benötigten Teile werden nach TS portiert, der MIT-Lizenzhinweis kommt in `packages/goodnotes/NOTICE`.

| Baustein | Library / Ansatz | Risiko |
|---|---|---|
| ZIP lesen/schreiben (Deflate, UTF-8-Namen, keine Extra-Felder) | `fflate` (reines TS, Browser + Bun) | gering |
| Protobuf (schemalos, varint-längenpräfixierte Datensätze) | `@bufbuild/protobuf` (`BinaryWriter`/`BinaryReader`) oder ein eigener Varint-Writer, eigene `.proto`-Nachbildung für die benötigten Nachrichten | gering |
| LZ4-Blockkompression | TS/WASM-LZ4-Block-Lib (z. B. `lz4js`, Kandidaten im Spike vergleichen). Notfalls Blöcke unkomprimiert als `bv4-` schreiben, was die Reader laut Doku akzeptieren **[T]** | mittel |
| Apple-Framing `bv41`/`bv4-`/`bv4$` | selbst implementieren (Header: Magic + uint32 unkomprimiert + uint32 gespeichert, Blöcke ≤ 32 KiB) | mittel (**Spike**) |
| TPL-Pakete (Ballpoint-Formatstring `vuA(v)A(S(uu))A(S(uuuu))vA(f)`) | eigener kleiner Serializer, little-endian über `DataView` | mittel |
| UUIDs, Versionsstempel, HLC | `crypto.randomUUID()`, UUIDv5 für deterministische IDs | gering |
| Seitenhintergrund-PDFs | `pdf-lib` (eigene Papier-PDFs, Arbeitsblatt-PDF übernehmen) | gering |

Der Writer läuft isomorph. In der Produktion erzeugt ihn der Worker ([Architektur](../architecture/overview.md)), in Tests läuft er direkt unter `bun test` gegen Golden Files.

---

## 8b. Gegen Golden Files geprüft (2026-11-27) **[V, eigene Exporte]**

**Quelle:** sechs Exporte aus **Goodnotes 7.1.36** (iPad 9. Gen.): leer, liniert breit, kariert, Arbeitsblatt (PDF), Kugelschreiber, Lasso. Sie liegen in `fixtures/private/`, nicht im Repo. Analyse mit `packages/goodnotes/scripts/dump.ts`.

### Container & Framing
- ZIP mit `schema.pb`, `document.info.pb` (leer), `index.notes.pb`, `index.attachments.pb`, `index.search.pb` + `search/<id>`, `index.events.pb`, `notes/<id>`, `attachments/<id>`, `thumbnail.jpg`.
- **`schema.pb` = `{1: 24}`.** Das ist dieselbe Schemaversion, die goodnotes-codec schreibt.
- `.pb`-Dateien bestehen aus Datensätzen der Form `[varint Länge][Protobuf-Nachricht]` (unsigned LEB128, Länge in Bytes). Die Datensätze sind flach hintereinander, nicht verschachtelt.
- IDs sind **UUID-Strings in Großbuchstaben** (Format 8-4-4-4-12).
- **Seiten-ID vs. Notes-ID:** Die Notes-ID ist die Seiten-UUID als **128-Bit-Zahl + 1, mit Übertrag**, z. B. `…5882` → `…5883` und `…1B5F` → `…1B60` (aus „Liniert breit“).

### Apple-LZ4
- Aufbau: `"bv41"`, `u32 LE` dekomprimierte Größe, `u32 LE` komprimierte Größe, dann ein **roher LZ4-Block** (kein Frame) und am Ende `"bv4$"`.
- Der eigene Decoder (`src/lz4.ts`) dekomprimiert alle Striche fehlerfrei.

### TPL (Kugelschreiber)
- Aufbau: `"tpl\0"`, `u32 LE` Gesamtgröße (inklusive Header), Formatstring mit abschließendem `\0`, danach die Werte **little-endian, ohne Padding**.
- Kodierung: `v` = u16, `u` = u32 bzw. float32-Bits, `f` = f32, `A(x)` = u32-Anzahl plus Elemente, `S()` = Struct.
- Beispiel `vuA(v)A(S(uu))A(S(uuuu))vA(f)` = `2`, `1.0391` (Breite), `[0,1,1,1]` (Befehle: 0 = move, 1 = quad), `[(484.2, 537.5)]` (Move-Punkte), 3 × `(cx, cy, x, y)` (quadratische Bézier-Segmente), `1`, `[]` (Breiten-Samples leer).
  - Damit stimmt **FORMAT.md von goodnotes-codec**: quadratische Kurven. Die Beschreibung von natural-ink („Liniensegmente“) ist für diese Version falsch.
- Koordinaten in **Seiteneinheiten** (PDF-pt × 11/6), Ursprung oben links.

### Strich-Element (`notes/<id>`)
Jedes Element besteht aus zwei Datensätzen.

**Meta-Datensatz:**

| Feld | Bedeutung |
|---|---|
| 1 | Element-UUID |
| 2 | Versionsstempel `{1 Zähler, 2 Zufalls-u32}` |
| 3 | `1` = **gelöscht** (gelöschte Striche bleiben in der Datei) |
| 8 | Geräte-ID (u64 varint) |
| 9 | Erzeugungs-Sequenz |
| 14 | `5381` |
| 16 | `24` |

**Payload-Datensatz** `{7: Strich}`:

| Feld | Bedeutung |
|---|---|
| 1 | UUID |
| 2 | Geometrie-Blob (`bv41…bv4$`) |
| 3 | Stifttyp, fehlt bei Kugelschreiber = 0 (proto3-Default) |
| 4 | Farbe `{1 r, 2 g, 3 b, 4 a}` als **float32** (fixed32). Fehlende Kanäle = 0, also Schwarz = `{4: 1.0}` |
| 6 | `""` |
| 7 | `{1 {1 Zähler, 2 Zufall}}` |
| 9 | `""` |
| 14 | `1` bei gelöschten Strichen |
| 15 | Versionsstempel wie Meta-Feld 2 |
| 20 | `""` |
| 21 | `24` |

Die Reihenfolge der Datensätze bestimmt die z-Ordnung.

### Ereignislog (`index.events.pb`)
Jeder Datensatz hat die Form `{1 Ziel-ID, <Typ>: Body}`. Bodies enthalten u. a.:
- 10: Zeitstempel als **double**, ms seit Unix-Epoche
- 11: Event-UUID
- 13: Geräte-ID
- 14: HLC/Lamport als varint (mitunter in Feld 15, 17 oder 18 je nach Typ)
- Schema 24 im letzten Feld

Beobachtete Typen und ihre Reihenfolge, z. B. bei kariert: `30, 6, 2, 54, 104, 105, 10`.

| Typ | Inhalt |
|---|---|
| 30 | Dokument, mit Titel, Sprache `de_DE` und weiteren Feldern |
| 6 | Anhang: Größe, Dokument-ID, `12 pageRange {1 erste Seite, 2 Anzahl}` |
| 2 | Papier-Layer: `4` Anhang-ID, `5` PDF-Seite, `7` Linienabstand (double), `8 {1 w, 2 h}` Seitengröße (float), `9` Vorlagenname, `18` Schreibbereich |
| 54 | Seite: `2` Seiten-ID, `3 {1 Layer-ID}`, `4 {1 Order-Key z. B. "OEyOS"}`, `17` Farben |
| 104 / 105 | Notes-Version bzw. Suchindex, pro Änderung ein Paar |
| 102 | Ink verlinkt |
| 10 | Seite eingefügt |

### Seitengröße A4 = **1091,35 × 1543,46** Einheiten
Das entspricht genau 595,28 × 841,89 pt × 11/6, **der Faktor 11/6 ist damit bestätigt**.

| Papier | Linienabstand (Feld 7) | Vorlagenname |
|---|---|---|
| kariert | 29,33 (= 16 pt × 11/6 ≈ 5,64 mm) | `…_a4_1_2 - White` |
| liniert breit | 45,83 (= 25 pt × 11/6 ≈ 8,82 mm) | |

**GoodNotes-Karo ist also kein 5-mm-Raster.** Eigene Papiere legen wir selbst als PDF an, siehe Spec 05.

### Arbeitsblatt
Das Original-PDF (32 Seiten, 4,1 MB) wird **komplett** als ein Anhang eingebettet. Der Anhang deklariert `pageRange {1, 32}`, die Seite zeigt über den Papier-Layer auf PDF-Seite 1. Seitengröße aus der MediaBox: 1091,29 × 1543,67.

### Weitere Beobachtungen
- `leer` hat zwei Papier-Layer-Events (erst kariert, dann blanko). Das letzte Event gewinnt.
- **Lasso-Verschieben** (Export „Lasso2“): Die Geometrie bleibt **unverändert**. GoodNotes setzt im Strich **Feld 6 = `{1 dx, 2 dy}`** (float32, Seiteneinheiten, hier +273,3 / −271,8) und erhöht den Versionszähler (Meta-Feld 2 und Payload-Feld 15) von 2 auf 3. Sichtbare Position = Geometrie + Versatz. Der erste „Lasso“-Export hatte nur die z-Reihenfolge geändert (Auswahl ohne Verschieben).
- **Gelöschte Striche** bleiben mit Meta-Feld 3 = 1 und Payload-Feld 14 = 1 in der Datei, z. B. 6 von 13 in „Kugelschreiber“ (dort wurde radiert, bestätigt vom Inhaber). Radieren löscht also nur logisch.

## 8c. Eigener Writer – Stand Phase 0 (2026-11-27)

`packages/goodnotes/src/writer.ts` baut Dateien nach dem Muster der Golden Files „Arbeitsblatt“ (Hintergrund = eigenes PDF wie ein importiertes Dokument) und „Kugelschreiber“ (Striche).

**Was er schreibt:**
- **Event-Folge:** `30, 6 (je PDF), 2 + 54 (je Seite), 105 (je PDF), 10 (je Seite), dann 104 bzw. 104, 102, 104`
- **Signaturen:** Die Feldsignaturen aller Events, Meta- und Strich-Datensätze stimmen mit den Golden Files überein (automatischer Vergleich).
- **Unbekannte Felder** werden wie in den Golden Files belegt **[U]**:
  - Dokument-Event Felder 3 und 7 mit zufälligen UUIDs, Feld 6 mit `"P"`
  - Seiten-Event Feld 17 mit Farben
  - Strich Feld 7 `{1 {1 Index, 2 Zufall}}`
- **Thumbnail:** ein weißes JPEG (353 × 499), der **Suchindex** ist leer (`{2: 1, 3: ""}`). GoodNotes erzeugt beides vermutlich neu **[U]**.
- **Geräte-ID und HLC:** Die Geräte-ID ist zufällig (63 Bit), der HLC startet bei Epoch-ms und zählt pro Event hoch. UUIDs sind im v4-Format.
- **Determinismus:** Gleicher Seed und gleiche Zeit ergeben byte-identische Dateien (Test).
- **Striche:** Punktfolge in mm → ×72/25,4×11/6 → Vereinfachung (Mindestabstand 0,2 mm) → quadratische Mittelpunkt-Glättung. Der Rücklese-Fehler liegt unter 0,3 mm (Test).

**Noch offen bis zum iPad-Test:**
- Akzeptiert GoodNotes die Datei?
- Bleiben Lasso, Radieren und Umfärben nach dem Import nutzbar?
- Wie verhält sich der Sync?

(Import, Lasso, Radieren, Umfärben inzwischen auf dem iPad bestätigt, siehe ADR-0010. Sync weiter offen.)

**Nachtrag Phase 1 (2026-11-27), Struktur unverändert:**
- Das weiße Thumbnail ist als Base64 eingebettet (`src/thumbnail.ts`, bytegleich mit `assets/thumbnail-blank.jpg`), daher läuft der Writer ohne `Bun.file` im Browser und im Worker.
- Neue optionale Writer-Eingaben: `profile` (nur `gn7-schema24`), `deviceId` und `thumbnail`. Sie ändern Werte, nicht die Feldstruktur. Die Zufallsfolge bleibt gleich, die Geräte-ID wird immer gezogen. Ein eigenes Thumbnail (`thumbnail`) ist **auf dem iPad ungetestet [U]**.
- Adapter `inkDocumentToGoodnotes` (`src/ink-document.ts`): mehrseitig, Hintergründe pro Schlüssel dedupliziert, ein Arbeitsblatt = ein Anhang mit `pdfPage` je Seite. Er nutzt die Ereignisfolge von oben unverändert.
- Der Golden-Strukturvergleich ist jetzt ein Test (`test/ink-document.test.ts`): Feldnummer und Wire-Typ der obersten Ebene je Eventtyp, Meta- und Element-Datensatz müssen in den Golden Files vorkommen [V, lokal]. Mehrseitige Dateien und Arbeitsblätter mit mehreren Seiten (`pageCount` > 1) sind **auf dem iPad noch nicht getestet [U]**.

---

## 9. Quellen

**Reverse-Engineering-Projekte**
- https://github.com/Taylor-Nilsen/goodnotes-codec · https://raw.githubusercontent.com/Taylor-Nilsen/goodnotes-codec/main/docs/FORMAT.md · https://github.com/Taylor-Nilsen/goodnotes-codec/pull/11 · https://api.github.com/repos/Taylor-Nilsen/goodnotes-codec/issues?state=all
- https://github.com/Kaih1825/parser-for-goodnotes · Wiki: `wiki/02-archive-and-wire-format.md`, `wiki/03-compression-and-tpl-binary.md`, `wiki/09-current-re-findings.md`, `LEGAL-NOTICE.md` (im Repo)
- https://github.com/Yezun-hikari/handwriting (README)
- https://github.com/LambertAlpha/natural-ink · https://raw.githubusercontent.com/LambertAlpha/natural-ink/main/docs/goodnotes-format.md
- https://github.com/middleclicker/Goodnotes-Digitizer · https://github.com/middleclicker/Goodnotes-Digitizer/issues/1
- https://github.com/bennachtigall/handschrift-generator
- https://github.com/wakeupnemo/inkterop
- https://github.com/Coobyk/oblyx
- https://github.com/Emilthesleeper/hermes-goodnotes
- https://github.com/visoire/goodnotes-converter
- https://github.com/jakubfabrici/notability-goodnotes/pull/1
- https://github.com/Joost-8/FineNotes/pull/108 · https://github.com/Graphite-Note/Graphite/issues/30
- https://github.com/alexgaoth/awesome-reverse-engineered/blob/main/categories/file-formats.md

**GoodNotes offiziell / Support / Feedback**
- https://support.goodnotes.com/hc/en-us/articles/360000171795-I-can-t-select-my-handwritten-notes-with-the-Lasso-Tool (Re-Import → nicht editierbar; nur via Suchsnippet gelesen)
- https://support.goodnotes.com/hc/en-us/articles/7353718249231-Erasing-handwriting-and-highlighting
- https://support.goodnotes.com/hc/en-us/articles/360000416516--GoodNotes-4-Annotation-and-notes-are-missing-on-imported-PDFs
- https://support.goodnotes.com/hc/en-us/articles/7353742854543 (Editable vs. Flattened)
- https://support.goodnotes.com/hc/en-us/articles/7353742824975-Export-documents-or-pages
- https://support.goodnotes.com/hc/en-us/articles/7353717816463 (Import Android/Windows/Web, Limits)
- https://goodnotes-team.notion.site/Import-documents-a44fe60b240f4225aa132adb55103ca5 (unterstützte Formate)
- https://support.goodnotes.com/hc/en-us/articles/10277366719759-Sync-your-Goodnotes-library-across-all-platforms-with-Goodnotes-Cloud
- https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/47608964-import-external-app-annotations
- https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/44882983-fixing-a-problem-of-synching-up-data-as-pdf
- https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/40953457-open-data-format-for-goodnotes
- https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/4939648-open-with-url · https://feedback.goodnotes.com/forums/191274-customer-suggestions-for-goodnotes/suggestions/44629230-support-for-pasting-in-x-callback-links
- https://feedback.goodnotes.com/forums/950440-improve-goodnotes-for-android-windows-web/suggestions/46480579-ability-to-import-files-goodnotes-format
- https://www.goodnotes.com/blog/the-new-goodnotes · https://www.goodnotes.com/blog/whats-new-in-goodnotes-april-june-2026 · https://goodnotes.com/blog/features-fixes-updates-december-2025
- https://goodnotes.com/terms-and-conditions (AGB, Stand Sept. 2025) · https://www.goodnotes.com/terms/cloud
- https://www.github.com/saber-notes/saber/issues/1254 (Editable-PDF-Export in Drittapp ohne Annotationen)

**Recht (allgemein)**
- Richtlinie 2009/24/EG, Art. 6 · § 69e UrhG · EuGH C-406/10 *SAS Institute* (Einordnung nicht im Rahmen dieser Recherche verifiziert)
