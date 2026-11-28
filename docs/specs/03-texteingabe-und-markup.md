# 03 – Texteingabe & Markup

> **Status:** Entwurf, Phase 1 und 2 (Mathe) umgesetzt · **Stand:** 2026-11-28 (Phase 3: Text auf Felder verteilen §7) · **Verwandt:** [Render-Engine](04-render-engine.md) · [Handschriftproben](02-handschriftproben.md) · [Seiten & Arbeitsblätter](05-seiten-und-arbeitsblaetter.md) · [Architektur](../architecture/overview.md)

## 1. Ziel
Nutzer:innen tippen Text oder fügen ihn ein, etwa aus einer Mail, einem Dokument oder einer Webseite. Ein **leichtgewichtiges Markup** steuert Struktur, Mathe und schriftliches Rechnen. Ohne jedes Markup ergibt sich trotzdem ein sinnvolles Ergebnis aus Fließtext mit Absätzen.

Paket: `packages/markup`, isomorph. Ausgabe ist ein **Block-AST** (siehe §5), den die [Render-Engine](04-render-engine.md) konsumiert.

## 2. Eingabe-Normalisierung (beim Einfügen)
- **REQ-MKP-001 (MUSS, 1):** Unicode NFC, `\r\n` wird zu `\n`. Tabs werden zu 4 Leerzeichen, geschützte Leerzeichen zu normalen.
- **REQ-MKP-002 (MUSS, 1):** Typografische Zeichen aus Textverarbeitungen werden abgebildet:
  - `„“”` wird zu `„` bzw. `“` (je nach Position)
  - `‚‘’` wird zu `'`
  - `…` wird zu `...`, solange keine eigene Glyphe vorhanden ist
  - `–` bleibt `–`, solange eine Glyphe da ist, sonst wird es zu `-`
- **REQ-MKP-003 (SOLL, 1):** HTML aus der Zwischenablage (`text/html`) wird zu Klartext. Überschriften werden zu `#`, Listen zu `-`, Fett und Kursiv entfallen, Unterstreichung wird zu `__…__`.
- **REQ-MKP-004 (MUSS, 1):** Emojis und Zeichen ohne Glyphe werden nicht verworfen, sondern als „fehlend“ markiert (§6).

## 3. Grammatik (Blöcke)
Blöcke sind durch Leerzeilen getrennt. Zeilenumbrüche innerhalb eines Absatzes bleiben als **harte Umbrüche** erhalten, denn Hausaufgaben-Texte sind oft zeilenorientiert.

| Syntax | Block-Typ | Darstellung |
|---|---|---|
| `# Titel` | `heading` (Level 1) | eigene Zeile, Glyphen ×1,25, danach 1 Leerzeile |
| `## Titel` | `heading` (Level 2) | eigene Zeile, normale Größe, mit Unterstrich-Strich |
| `- Punkt` / `* Punkt` | `list` (Bullet) | handgeschriebener Spiegelstrich, Einzug 5 mm |
| `1. Punkt` / `1) Punkt` | `list` (nummeriert) | Nummer handgeschrieben, Einzug 7 mm |
| `a) Text` (am Zeilenanfang) | `task` | Aufgabenkennung handgeschrieben, Text hängend eingerückt |
| Leerzeile | Absatztrenner | 1 Zeile Abstand |
| `---` | `rule` | handgezogener Querstrich über die Breite |
| ```` ```rechnen ```` … ```` ``` ```` | `arithmetic` | schriftliches Rechnen (§4.3) |
| `$$ … $$` (eigene Zeile) | `math` (display) | zentrierte Formel |
| `>>` am Zeilenanfang | `newpage` (als einzelne Zeile) | Seitenumbruch |
| alles andere | `paragraph` | Fließtext |

### Inline-Elemente
| Syntax | Element | Darstellung |
|---|---|---|
| `__text__` | `underline` | handgezogene Unterstreichung |
| `~~text~~` | `strike` | durchgestrichen (z. B. Korrektur-Look) |
| `$ … $` | `math` (inline) | LaTeX-Teilmenge (§4.2) |
| automatisch erkannte Mathe-Ausdrücke | `math` (inline) | einfache Notation (§4.1) |
| `\` vor Sonderzeichen | Escape | `\$`, `\_`, `\#`, `\\` |

### 3.1 Markdown-Aufräumer (Dokument-Layout, 2026-11-27)
- **REQ-MKP-005 (MUSS, 2):** Gängiges Markdown, das wir nicht setzen (z. B. aus Chat-Antworten oder Notiz-Apps eingefügt), wird **still in Text umgewandelt** statt mit Markern geschrieben. Der Quelltext bleibt unverändert (Spans gültig); `parse()` liefert die Umwandlungen als `conversions: {kind, span}[]`, damit der Editor einen Hinweis zeigen kann.

| Eingabe | Ergebnis | `kind` |
|---|---|---|
| `**fett**`, `***x***` | Text **ohne** Hervorhebung (Entscheidung) | `bold` |
| `*kursiv*`, `_kursiv_` | Text | `italic` |
| `[Text](url)` / `![alt](bild)` | `Text` / `alt` | `link` / `image` |
| `` `code` `` | Inhalt wörtlich | `code` |
| ```` ```lang ```` … ```` ``` ```` (außer `rechnen`) | Inhalt als Absatz-Text (wie bisher), jetzt mit Hinweis | `code_block` |
| `> Zitat` (auch `> > x`, `> # Titel`) | Text bzw. der Block hinter dem Präfix | `quote` (Span = Präfix) |
| GFM-Tabelle (Kopfzeile + Trennzeile `\|---\|`) | ein Absatz, je Tabellenzeile die Zellen mit Abstand, Trennzeile entfällt | `table` |
| HTML-Tags (`<b>`, `<span …>`, `<div>`, Kommentare) | entfernt; `<br>` = Umbruch, `<u>`/`<ins>` = Unterstreichung, `<s>`/`<del>` = durchgestrichen | `html` |
| `###`+ | Überschrift Ebene 2 (wie bisher) | – |

Schutzregeln (Mathe und Listen bleiben heil): `__text__` bleibt Unterstreichung. `*`/`_` gelten nur an Wortgrenzen (Öffner nicht nach Buchstabe/Ziffer und nicht vor Leerzeichen, Schließer umgekehrt), der Inhalt braucht einen Buchstaben (`**` auch eine Ziffer). Deshalb bleiben `2*3*4`, `a * b * c`, `x_1`, `a_i_j`, `my_var_name`, `- * Liste` und auch `Haus**tür**` (intraword, bewusst konservativer als CommonMark) stehen. In `$…$` und Code-Spans wird nichts erkannt. HTML nur mit bekannten Tag-Namen; `<b>` ohne Attribute braucht `</b>` in derselben Zeile und darf nicht zwischen Buchstaben stehen (`a<b>c` bleibt). Tabellen nur mit Trennzeile (`|x| = 3` bleibt Betrag). Escapes erhalten die Zeichen; neu maskierbar sind `[ ] \` | !`.

## 4. Mathe

### 4.1 Einfache Notation (automatisch erkannt)
Die Erkennung läuft **nur** in Tokens, die wie ein Rechenausdruck aussehen: Ziffern, Variablen aus einem Buchstaben und Operatoren ohne Wortkontext. Fließtext wie „und/oder“ bleibt unverändert.

| Eingabe | Bedeutung | Handschrift |
|---|---|---|
| `3/4` | Bruch | gestapelt: 3 über Bruchstrich über 4 |
| `3 / 4` (mit Leerzeichen) | Division als Schrägstrich | `3 / 4` inline |
| `1 3/4` | gemischte Zahl | 1 plus gestapelter Bruch |
| `(a+b)/2` | Bruch mit Klammerzähler | Klammern entfallen im Zähler |
| `2^3`, `x^(n+1)` | Potenz | hochgestellt, Größe ×0,7 |
| `x_1`, `a_(n)` | Index | tiefgestellt, Größe ×0,7 |
| `sqrt(9)`, `√9` | Quadratwurzel | Wurzelhaken plus Überstrich |
| `root(3, 8)` | n-te Wurzel | kleine 3 im Haken |
| `*`, `·` | Malpunkt | `·` (deutsche Schulnotation) |
| `x` zwischen Ziffern (`3 x 4`) | Mal | `·` (einstellbar: `·` oder `×`) |
| `:` zwischen Ziffern | geteilt | `:` |
| `-` zwischen Zahlen | Minus | `−` (längerer Strich) |
| `<=`, `>=`, `!=`, `~=` | Relationen | `≤ ≥ ≠ ≈` |
| `->`, `=>` | Pfeile | `→ ⇒` |
| `pi` (alleinstehend in Mathe) | Pi | `π` |
| `12,5` | Dezimalkomma | Komma als Glyphe, keine Tausendertrennung |
| `5 %`, `3 €`, `90°` | Einheiten | mit passendem Abstand |

**Erkennungsregel (REQ-MKP-010, MUSS, 2):** Ein Token-Cluster gilt als Mathe, wenn er (a) mindestens einen Operator aus `/ ^ _ = + − * · : < > √` **und** (b) mindestens eine Ziffer oder Variable aus einem Buchstaben enthält **und** (c) keine Buchstabenfolge mit 2 oder mehr Zeichen außer `sqrt|root|pi|sin|cos|tan|log|ln` vorkommt. Uneindeutige Fälle bleiben Text. Über `$…$` lässt sich Mathe erzwingen, mit `\` ein einzelnes Zeichen davon ausnehmen.

### 4.2 LaTeX-Teilmenge (`$…$`, `$$…$$`)
- **REQ-MKP-011 (MUSS, 2):** Unterstützt werden:
  - `\frac{}{}` und `\dfrac`
  - `^`, `_` mit `{}`
  - `\sqrt{}` und `\sqrt[n]{}`
  - `\cdot \times \div \pm \mp`
  - `\le \ge \ne \approx \equiv`
  - `\rightarrow \Rightarrow`
  - `\pi \alpha … \omega`, `\Delta \Sigma \Omega`
  - `\sum \int \infty`
  - `\left( \right)`
  - `\text{}`
  - `\overline{}` und `\underline{}`
  - `\angle \perp \parallel \degree`
  - Matrizen/`aligned` **nicht** im MVP
- **REQ-MKP-012 (MUSS, 2):** Nicht unterstützte Befehle führen zu einer Warnung mit der Position. Der Ausdruck wird dann als Text gerendert, nicht stumm verworfen.
- Die Konvertierung übernimmt `mathjax-full` (TeX-Input → interner MathML-Baum). Das Layout beschreibt [04 §6](04-render-engine.md#6-mathe-layout). Die einfache Notation aus §4.1 wird **vor** dem Parsing nach LaTeX übersetzt, sodass nur ein Mathe-Pfad existiert.

### 4.3 Schriftliches Rechnen (```` ```rechnen ````)
Ein Block enthält **eine** Rechnung in einer der folgenden Formen. Die Engine setzt das Layout auf ein **5-mm-Kästchenraster**, also eine Ziffer pro Kästchen, auch auf liniertem Papier.

**Addition / Subtraktion (untereinander)**
```rechnen
  345
+ 128
-----
  473
```
- Zeilen mit Operator am Anfang (`+`, `-`). `-----` zeichnet den Ergebnisstrich (doppelt mit `=====`).
- Überträge: eine Zeile, die mit `ü` beginnt, z. B. `ü  1`. Sie steht direkt über dem Ergebnisstrich, in kleiner Schrift (×0,6).
- Alternativ: `345 + 128 = 473` in einer Zeile mit `auto`-Flag (```` ```rechnen auto ````). Dann berechnet der Parser **nur das Layout** (Ausrichtung rechtsbündig, Ergebnisstrich) und übernimmt das eingegebene Ergebnis. **Es wird nichts selbst berechnet** (REQ-MKP-013).

**Multiplikation (deutsche Schulform)**
```rechnen
 123 · 45
 ────────
    492
    615
 ────────
   5535
```
- Kopfzeile `a · b`, dann Teilprodukte als eingegebene Zeilen (rechtsbündig mit Stellenversatz wie eingegeben), Ergebnisstrich, Ergebnis.

**Division (deutsche Schulform)**
```rechnen
 156 : 12 = 13
-12
 ──
  36
 -36
 ───
   0
```
- Kopfzeile `a : b = c`, darunter die Zwischenschritte mit ihrer Einrückung, wie eingegeben.

**Regeln:** Die Spaltenausrichtung folgt den Leerzeichen der Eingabe (Monospace-Denkmodell: 1 Zeichen = 1 Kästchen). Linien `─`, `-` (3 oder mehr) und `=` (3 oder mehr) werden zu handgezogenen Strichen über die belegten Spalten.

## 5. AST (Ausgabe von `packages/markup`)
```ts
type Block =
  | { type: "paragraph"; inlines: Inline[] }
  | { type: "heading"; level: 1 | 2; inlines: Inline[] }
  | { type: "list"; ordered: boolean; items: { marker: string; inlines: Inline[] }[] }
  | { type: "task"; label: string; blocks: Block[] }
  | { type: "math"; display: true; tex: string }
  | { type: "arithmetic"; rows: ArithRow[] }
  | { type: "rule" } | { type: "newpage" };

type Inline =
  | { type: "text"; text: string; marks?: ("underline" | "strike")[] }
  | { type: "math"; tex: string }
  | { type: "break" };

type ArithRow =
  | { kind: "digits"; cells: (string | null)[]; op?: "+" | "-" | "·" | ":"; small?: boolean }
  | { kind: "line"; from: number; to: number; double?: boolean };

interface ParseResult { blocks: Block[]; warnings: Warning[]; sourceMap: SourceSpan[] }
```
- **REQ-MKP-014 (MUSS, 1):** Jedes AST-Element trägt einen `SourceSpan`. Damit kann die UI Warnungen und Klicks in der Vorschau auf die Textstelle abbilden (bidirektionales Highlighting, SOLL).
- **REQ-MKP-015 (MUSS, 1):** Der Parser ist rein funktional, deterministisch und braucht weniger als 5 ms für 5.000 Zeichen.

### 5.1 Umsetzung Phase 1 (2026-11-27)
`packages/markup` exportiert `normalize(text)`, `parse(text): Document` und `htmlToText(html)` (ohne DOM). Der AST-Vertrag (`src/ast.ts`) ist unverändert; `Document.source` ist der normalisierte Text, auf den sich alle Spans beziehen. Entscheidungen:
- `…` und `–` ersetzt **nicht** der Parser, sondern die Engine als Glyphen-Fallback, weil nur sie die Bibliothek kennt (REQ-MKP-002). Das gerade `"` wird nach Zeilenanfang, Leerzeichen oder `( [ {` zu `„`, sonst zu `“`.
- Ein Absatz endet auch ohne Leerzeile an einer Zeile, die eine Überschrift, Liste, Aufgabe, `---`, `>>`, einen Fence oder `$$` beginnt. Folge: `3. Mai …` am Zeilenanfang wird zur Liste.
- Listen sind flach (eingerückte Marker = weiteres Item). Aufgaben nur mit `a)`, nicht `a.`.
- `$…$` und `$$…$$` werden schon als `math`-Knoten mit rohem TeX ausgegeben (keine Validierung). ```` ```rechnen ```` bleibt bis Phase 2 ein Absatz mit dem wörtlichen Inhalt und der Warnung `unknown`.
- Gemessen: `parse()` 0,16 ms Median für 5.000 Zeichen (Limit 5 ms, REQ-MKP-015).
- `htmlToText` wurde nur mit selbstgebautem, Word-ähnlichem HTML getestet, nicht mit echter Zwischenablage.

### 5.2 Umsetzungsstand und Abweichungen Phase 2 (2026-11-27)
Neue Exporte von `@gng/markup`: `parse(text, options?: ParseOptions)` (`timesSign: "·" | "×"`, Default `·`), `simpleToTex(expr, options?)`, `validateTex(tex): TexIssue[]` (`{offset, length, command, message}`), `findMathRegions(text, options?): MathRegion[]` (`{start, end, kind: "latex"|"display"|"rechnen"|"auto", colons}` für die Editor-Hervorhebung, Offsets im **Originaltext**) und `normalizeWithMap(text)`. AST-Erweiterungen (abwärtskompatibel): Inline-`math` hat `notation?: "tex" | "simple"`, `ArithRow` hat `span?`.
- **Alltagsnotation (REQ-MKP-010):** wird pro Textlauf als `math`-Knoten mit `notation: "simple"` und nach TeX übersetzt ausgegeben. Entscheidungen: `/` ist nur ohne Leerzeichen ein Bruch; `:` gilt nur als „geteilt“ zwischen Operanden mit Leerzeichen (`12 : 3`) oder in einem Cluster mit `=`; ein Cluster mit einem anderen `:` (z. B. `12:30 - 14:00`) bleibt ganz Text. Satzzeichen am Cluster-Ende und unpaarige Randklammern gehören nicht dazu. Einzelnes `_`/`~` trennt keinen Textlauf mehr (sonst würde `x_1` zerrissen). Mathe in `__…__` verliert die Unterstreichung. ~~**Bekannte Fehltreffer:** `m/s`, Telefonnummern wie `0171-123` werden Mathe (Einheiten nicht modelliert).~~ Nachgebessert (Folgeauftrag 2026-11-27):
  - Implizites Mal ohne Leerzeichen gehört zum Cluster: `3(x - 2) = 2x + 5`, `(a+b)(a-b)`, `2x`.
  - Konservative Kontextregeln, der Fall bleibt Text: kein Cluster ohne Ziffer und ohne Relation (`m/s`, `km/h`, `a/b`; mit `$…$` erzwingbar); nur `-` ohne Leerzeichen und ohne `=` (`0171-123456`, `2019-2020`, `S. 3-4`); Zahl mit führender Null und ≥ 3 Ziffern (`0171/123456`).
  - Escape: Auch die Rechenzeichen `: / ^ = + < > · × ÷ √` lassen sich mit `\` maskieren; `12 \: 3` bleibt Text.
  - `validateTex` meldet Steuerzeichen (z. B. `\f` aus einem JS-String `"\frac"` ohne doppelten Backslash) als `unsupported_tex`.
- **TeX (REQ-MKP-011/012):** Allowlist-Prüfung im Parser; jede Abweichung (z. B. `\begin`) ergibt eine Warnung `unsupported_tex` mit Span auf den Befehl, der Knoten bleibt erhalten und die Engine setzt ihn als Text. Auto-erkannte Alltagsnotation wird nicht geprüft (sie erzeugt nur erlaubte Befehle).
- **```` ```rechnen ```` (§4.3):** `cells` enthalten **alle** sichtbaren Zeichen der Zeile inklusive Operatoren an ihrer Spalte (`op` ist nur Zusatzinformation); `*` wird `·`; die `ü`-Markierung wird `null`. Gemeinsamer Einzug aller Zeilen wird entfernt. Wörter im Block → Warnung `unknown`. `rechnen auto` nur für `+`/`−` mit ganzen oder Dezimalzahlen, sonst Warnung und normale Auswertung. Es wird nichts berechnet (REQ-MKP-013).
- Gemessen: `parse()` 5.000 Zeichen Median 0,18 ms (Phase-1-Text) bzw. 0,62 ms (mathe-haltig) – Limit 5 ms.
- Die Editor-Hervorhebung in `apps/web` (`math-regions.ts`) nutzt `findMathRegions` automatisch; das Zusammenspiel ist nicht gegengetestet.

### 5.3 Umsetzungsstand Markdown-Aufräumer (2026-11-27, Branch `feature/document-layout`)
- `packages/markup/src/markdown.ts` (Matcher, Zitat-/Tabellen-Erkennung), eingebunden in `parse.ts`. Neue AST-Typen `MarkdownConversion { kind: MarkdownConversionKind; span }` und `Document.conversions?` (von `parse()` immer gesetzt, sortiert nach `span.start`). Spans von Text-Inlines umfassen die Marker (wie bei `__…__`).
- Zeilen, die durch das Aufräumen leer werden (z. B. nur `<div>`), fallen samt Umbruch weg; ein ganz leerer Absatz entsteht nicht.
- Tabellen-Zellen werden durch drei Leerzeichen getrennt; die Engine setzt daraus **einen** Wortabstand (mehrere Leerzeichen werden nicht breiter). [U] ob das reicht, zeigt erst der Gerätetest.
- Einschränkung: Innerhalb eines Zitats geht die Einrückung verloren (Listen-Fortsetzungszeilen im Zitat werden eigene Absätze). Referenz-Links `[a][1]`, Setext-Überschriften und HTML-Entities im Markdown werden nicht behandelt.
- Tests: `packages/markup/test/markdown.test.ts` (Grenzfälle, Mathe-Korpus unverändert).

## 6. Fehlende Glyphen
- **REQ-MKP-020 (MUSS, 1):** Vor dem Rendern ermittelt die Engine, welche Zeichen im Text keine Glyphe im Profil haben. Das Ergebnis geht als Warnung an die UI mit Liste, Positionen und Direktsprung zum Recorder.
- **REQ-MKP-021 (MUSS, 1):** Die Ersatzstrategie für fehlende Zeichen läuft in dieser Reihenfolge:
  1. Bekannte Abbildung, z. B. `Ä` als `A` plus Trema aus den Strichen von `ä`, oder `ẞ` als `SS`, oder `×` als gedrehtes `+`
  2. Groß- bzw. Kleinbuchstabe, skaliert (Warnung)
  3. Platzhalter: grauer Kringel in der Vorschau. **Im Export** wird er weggelassen, und der Export-Dialog warnt.

## 7. Text auf Felder verteilen (Arbeitsblatt, Phase 3)
Gehört zu [05 REQ-PAP-032](05-seiten-und-arbeitsblaetter.md#6-feldeditor) (SOLL). Umsetzung: reine Funktion `distributeFieldTexts(text, orderedFieldIds)` in `@gng/markup` (`src/distribute.ts`, Stand 2026-11-28). Sie läuft live im Client, das Ergebnis geht per `PATCH /documents/:id` in `fieldTexts`.
- **Nummern-Zeilen:** `1: Text` und `1) Text` gelten gleich („colon“), `1. Text` ist die zweite Schreibweise („dot“). Nummer n gehört zum n-ten Feld in Lesereihenfolge (1-basiert, ohne abgelehnte Felder), höchstens dreistellig.
- **Folgezeilen** ohne Nummer gehören zur vorherigen Nummer. Absätze und Markup bleiben erhalten, Leerzeilen am Rand fallen weg. Text vor der ersten Nummer wird verworfen und als `ignoredPrefix` angezeigt.
- **Kein Nummern-Fehlalarm:**
  - Direkt nach `:` oder `)` darf keine Ziffer folgen. `12:30 Uhr` und `1:2` sind also Inhalt, `1: 2 Äpfel` zählt als Nummer.
  - Nach `.` muss Leerraum oder das Zeilenende folgen, `1.5 kg` ist Inhalt.
- **Listen in Antworten:** Die erste Nummern-Zeile legt die Schreibweise fest.
  - Bei „colon“ sind `1.`-Zeilen Inhalt, die Nummern dürfen in beliebiger Reihenfolge kommen.
  - Bei „dot“ zählt eine Zeile nur als neue Nummer, wenn sie größer als die vorige ist. Eine Liste `1. … 2. …` innerhalb von Antwort 3 bleibt so Inhalt.
- **Grenzfälle:**
  - Nummern ohne Feld (auch 0) landen in `unmatchedNumbers`.
  - Doppelte Nummern werden mit Zeilenumbruch angehängt (`duplicateNumbers`).
  - `3:` ohne Text ergibt `""` und leert das Feld.
  - Felder ohne Zuordnung stehen in `unassignedFieldIds`.
- Das Ergebnis ist eine Obermenge von `distributeFieldTexts` aus `@gng/api-contract` (`texts`, `unmatchedNumbers`, `ignoredPrefix`). Die Fassung in `@gng/api-contract` ist entfernt, `@gng/markup` ist kanonisch.

## Akzeptanzkriterien
- [x] `3/4 + 1/4 = 1` ergibt einen Inline-Mathe-Knoten mit zwei gestapelten Brüchen. `und/oder` bleibt Text. (Phase 2, `packages/markup/test/math.test.ts`)
- [x] `$\frac{x^2}{\sqrt{y}}$` wird ohne Warnung geparst. `$\begin{matrix}…$` erzeugt eine Warnung mit Position.
- [x] Ein ```` ```rechnen ````-Block mit Addition und Übertragszeile ergibt `ArithRow`s mit korrekten Spaltenindizes (Golden-Test).
- [ ] Beim Einfügen von Word-HTML mit Überschrift und Liste entstehen `heading`- und `list`-Blöcke.
- [ ] Bei 5.000 Zeichen dauert `parse()` unter 5 ms (Median über 50 Läufe, `bun test --bench`).
- [ ] Ein Text mit `Ω` in einem Profil ohne `Ω` liefert die Warnung `missing_glyph` mit Position.

## Offene Fragen
- Soll `x` als Malzeichen standardmäßig `·` sein (Grundschule) oder je Klassenstufe einstellbar?
- Braucht es Tabellen (z. B. Wertetabellen) als Block-Typ? Dann käme `|a|b|`-Syntax in Phase 2 oder 3.
- Soll es ein Markup für Lücken- und Antwortfelder im Fließtext geben (`[[Antwort]]`), oder bleibt das dem Arbeitsblatt-Modus vorbehalten?
