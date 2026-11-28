# 01 – UX/UI-Spezifikation

> **Status:** Entwurf, Phase 1 und Frontend-Teil Phase 2 (Mathe), Admin-Bereich und Schrift & Layout pro Dokument umgesetzt · **Stand:** 2026-11-27 · **Verwandt:** [Produkt](00-produkt.md) · [Handschriftproben](02-handschriftproben.md) · [Seiten & Arbeitsblätter](05-seiten-und-arbeitsblaetter.md) · [Export](06-export.md) · [ADR-0002 React/Vite/shadcn](../architecture/decisions/ADR-0002-react-vite-shadcn.md) · [Recherche 03 Erfassung](../research/03-erfassung-im-browser.md)

## 1. Designprinzipien
1. **Die Seite ist der Star.** Die Live-Vorschau der handgeschriebenen Seite steht im Mittelpunkt, die Bedienelemente treten zurück.
2. **Ruhig und klar.** Viel Weißraum, eine Akzentfarbe, keine Deko. Die Handschrift bringt genug Persönlichkeit mit.
3. **iPad-first, Pencil-aware.** Zielgeräte sind iPad und Safari im Hoch- und Querformat. Desktop wird voll unterstützt, das Smartphone nur zum Ansehen und Herunterladen.
4. **Sofortiges Feedback.** Jede Eingabe aktualisiert die Vorschau in unter 150 ms. Exporte zeigen ihren Fortschritt.
5. **Fehlertolerant.** Fehlende Glyphen, ein fehlgeschlagener Export oder ein schlechtes Foto führen immer zu einem klaren nächsten Schritt.
6. **Light und Dark.** Folgt `prefers-color-scheme`, manuell umschaltbar. Die Papiervorschau bleibt in beiden Modi „Papier“, also hell.

## 2. Technische Basis
- Komponenten: **shadcn/ui** (Radix-Primitives) und **Tailwind CSS v4**. Icons: **lucide-react**.
- Die Tokens liegen als CSS-Variablen in `apps/web/src/styles/tokens.css` und sind im Tailwind-Theme referenziert. Komponenten verwenden keine Roh-Hexwerte.
- Animationen über CSS-Transitions und `motion` (Framer Motion) nur für Panel- und Seitenwechsel. `prefers-reduced-motion` wird respektiert.

## 3. Design-Tokens

### 3.1 Farben
| Token | Light | Dark | Verwendung |
|---|---|---|---|
| `--bg` | `#FAFAF9` | `#0C0C0E` | App-Hintergrund |
| `--surface` | `#FFFFFF` | `#16161A` | Panels, Karten |
| `--surface-2` | `#F4F4F2` | `#1E1E23` | Eingabefelder, Hover |
| `--border` | `#E7E5E4` | `#2A2A31` | Trennlinien |
| `--text` | `#1C1917` | `#F5F5F4` | Primärtext |
| `--text-muted` | `#78716C` | `#A1A1AA` | Sekundärtext |
| `--accent` | `#4F46E5` | `#818CF8` | Primäraktionen, Fokus |
| `--accent-fg` | `#FFFFFF` | `#0C0C0E` | Text auf Akzent |
| `--success` | `#16A34A` | `#4ADE80` | Export ok, Abdeckung vollständig |
| `--warning` | `#D97706` | `#FBBF24` | Fehlende Glyphen, PDF-Fallback |
| `--danger` | `#DC2626` | `#F87171` | Löschen, Fehler |
| `--paper` | `#FFFFFF` | `#FFFFFF` | Papier in der Vorschau (immer hell) |
| `--paper-line` | `#C7D2FE` | `#C7D2FE` | Lineatur-Vorschau |
| `--ink-default` | `#1E3A8A` | `#1E3A8A` | Standard-Tintenfarbe (Königsblau) |

Kontrast: Text auf Fläche mindestens **4,5:1** (WCAG AA), große Texte und Icons mindestens 3:1.

### 3.2 Typografie
- Schrift: **Inter** (variable, selbst gehostet), Ziffern mit `font-feature-settings: "tnum"` in Tabellen. Monospace (Markup-Editor): **JetBrains Mono**.

| Token | Größe / Zeilenhöhe | Gewicht | Verwendung |
|---|---|---|---|
| `text-display` | 32 / 40 px | 600 | Onboarding-Titel |
| `text-h1` | 24 / 32 px | 600 | Seitentitel |
| `text-h2` | 18 / 28 px | 600 | Panel-Titel |
| `text-body` | 15 / 24 px | 400 | Standardtext |
| `text-small` | 13 / 20 px | 400 | Hilfetexte, Labels |
| `text-mono` | 14 / 22 px | 400 | Markup-Editor |

### 3.3 Abstände, Radius, Schatten, Bewegung
- **Spacing:** 4-px-Skala: `1=4, 2=8, 3=12, 4=16, 5=20, 6=24, 8=32, 10=40, 12=48, 16=64`.
- **Radius:** `sm=6px` (Badges), `md=10px` (Inputs, Buttons), `lg=14px` (Karten, Panels), `full` (Avatare, Pills).
- **Schatten:** `shadow-sm: 0 1px 2px rgb(0 0 0 / .05)`, `shadow-md: 0 4px 16px rgb(0 0 0 / .08)`. Im Dark Mode erzeugen Border statt Schatten die Tiefe. Das Papier bekommt `shadow-md`.
- **Bewegung:** `fast=120ms`, `base=200ms`, `slow=320ms`, Easing `cubic-bezier(.2,.8,.2,1)`.
- **Touch-Ziele:** mindestens **44 × 44 px**.

## 4. Informationsarchitektur
```
/login                    Anmeldung (Passkey, Magic Link)
/onboarding               Willkommen → erstes Profil → Einwilligung → Recorder
/                         Start: Dokumente (zuletzt), Profile, „Neues Dokument“
/profiles                 Profilübersicht
/profiles/:id             Profil: Abdeckung, Stil-Parameter, Proben verwalten
/profiles/:id/record      Proben-Recorder (Vollbild)
/documents/:id            Editor (Text ↔ Seite)
/documents/:id/worksheet  Arbeitsblatt-Modus (Felder)
/settings                 Konto, Mitglieder, Datenschutz (Export/Löschung), Darstellung
```
Navigation: eine schmale linke **Rail** (Dokumente, Profile, Einstellungen). Im Hochformat auf dem iPad klappt sie zu Icons ein. Recorder und Editor laufen als fokussierte Vollflächen-Ansichten.

## 5. Screens

### 5.1 Onboarding
Drei Schritte mit Fortschrittspunkten: (1) Was die App macht, mit einer kurzen Animation „getippt → handgeschrieben“; (2) Profil anlegen (Name, optional Klassenstufe für die Standard-Lineatur, Händigkeit); (3) Einwilligung zur Speicherung der Handschrift ([09](09-konten-und-datenschutz.md)); dann weiter zum Recorder.

### 5.2 Proben-Recorder
```
┌──────────────────────────────────────────────────────────────┐
│ ←  Profil „Max“ · Basis-Set               ▓▓▓▓▓▓░░░░  62 %   │
├──────────────────────────────────────────────────────────────┤
│   Schreibe bitte:   a                   Variante 2 von 4      │
│                                                              │
│   ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐        │
│   │ ‾‾‾‾‾‾‾‾ │ │ ‾‾‾‾‾‾‾‾ │ │          │ │          │        │
│   │ ──a───── │ │ ──a───── │ │ ──────── │ │ ──────── │  ← Hilfslinien
│   │ ________ │ │ ________ │ │ ________ │ │ ________ │     (Ober-/Mittel-/Grundlinie)
│   └──────────┘ └──────────┘ └──────────┘ └──────────┘        │
│                                                              │
│   [↺ Feld leeren]   [↶ Rückgängig]          [Weiter  →]      │
├──────────────────────────────────────────────────────────────┤
│  a b c d e f g h i j k l m … ä ö ü ß   ● fertig ○ offen       │  ← Zeichenleiste
└──────────────────────────────────────────────────────────────┘
```
- Pro Schritt ein Zeichen (oder Bigramm/Satz) mit 3–5 Feldern. Das aktive Feld ist hervorgehoben, nach dem Absetzen springt der Fokus automatisch weiter (Verzögerung 600 ms nach dem letzten `pointerup`).
- Die Zeichenleiste zeigt den Status und erlaubt Springen. Sätze bekommen ein breites einzeiliges Feld.
- **Pencil-Interaktion:**
  - Es zählen nur `pointerType === "pen"`. Finger scrollen und tippen auf Buttons, zeichnen aber nicht (Palm Rejection).
  - Ein Doppeltipp mit dem Finger auf ein Feld leert es.
  - Hover-Vorschau eines Punkts bei Pencil-Hover (falls unterstützt).
  - Ein Hinweisbanner erscheint, falls „Kritzeln“ (Scribble) stört.
- Mehrere Sitzungen: „Später weitermachen“ speichert den Fortschritt sofort.
- **Vorlagen-Sets (Phase 2):** Der Recorder zeigt jedes Set der API (`?set=basis|mathe|griechisch|…`). „Mathe“ (Rechenzeichen, Relationen, Symbole, je 3 Varianten) ist ein Pflicht-Set, „Griechisch & Extra“ ist optional. Die Felder haben Karo-Hilfslinien. Im Übungsmodus (`?demo=1`) stammen die Zellen aus denselben Engine-Vorlagen.

### 5.3 Profil-Detail
- Kopf: Name, Avatar (Initiale in Handschrift des Profils), Abdeckung in Prozent je Set (Basis, Mathe, Verbindungen, Sätze).
- **Abdeckungs-Raster:** Alle Zeichen als Kacheln mit gerenderter Variante 1. Rot heißt fehlt, gelb heißt weniger als 3 Varianten, grün heißt vollständig. Tippen öffnet die Varianten mit „Neu schreiben“ und „Löschen“.
- **Stil-Regler:** Ordentlichkeit (Variation), Größe, Neigung, Wortabstand, Zeilen-Drift. Darüber eine Vorschau mit einem Beispielsatz (Profil-Bibliothek, aktuelle Regler; ohne Bibliothek Demo-Schrift mit Hinweis).
- **Proben-Sets (Phase 2):** Karte mit allen Vorlagen-Sets (Basis, Verbindungen, Sätze, Mathe, Griechisch), Abdeckung je Set und Sprung in den Recorder für genau dieses Set. Lücken-Kacheln führen in das Set, zu dem das Zeichen gehört.

### 5.4 Editor (Kernansicht)
```
┌────────┬─────────────────────────────┬──────────────────────────────────┐
│ Rail   │  Text                        │  Vorschau                        │
│        │ ┌─────────────────────────┐ │ ┌─ Toolbar ─────────────────────┐│
│  ▣ Dok │ │ # Aufgabe 1             │ │ │Profil▾ Papier▾ A4▾ Stift● ⟳ ⤓ ││
│  ☺ Prof│ │ a) 3/4 + 1/4 = 1        │ │ └───────────────────────────────┘│
│  ⚙     │ │                         │ │   ┌────────────────────────┐     │
│        │ │ ```rechnen              │ │   │ ┼┼┼┼┼┼┼┼┼┼┼┼┼┼┼┼┼┼┼┼┼┼ │     │
│        │ │   345                   │ │   │  Aufgabe 1             │     │
│        │ │ + 128                   │ │   │  a) ¾ + ¼ = 1          │     │
│        │ │ ```                     │ │   │      345               │     │
│        │ └─────────────────────────┘ │   │    + 128 …             │     │
│        │ ⚠ 2 Zeichen fehlen: Ω, ∑    │   └────────────────────────┘     │
│        │                              │   ‹ Seite 1 / 2 ›   − 100 % +   │
└────────┴─────────────────────────────┴──────────────────────────────────┘
```
- **Querformat:** Text links (40 %), Vorschau rechts (60 %), der Teiler lässt sich verschieben. **Hochformat:** Tabs „Text“ und „Vorschau“ plus ein schwebender Button zum Umschalten.
- **Toolbar:**
  - Profilwahl
  - Papier: leer, liniert (Lineatur), kariert, gepunktet, Arbeitsblatt
  - Format: A4/A5, Hoch/Quer
  - Stift: Farbe aus 6 Presets plus eigene, Breite S/M/L
  - **Neu würfeln** (⟳)
  - **Schrift & Layout** (Regler-Symbol, öffnet das Panel, siehe unten)
  - **Export** (⤓)
- Die Markup-Hilfe öffnet sich als Popover (`?`) mit Beispielen aus [03](03-texteingabe-und-markup.md).
- **Mathe-Hilfe (Phase 2):**
  - Der Popover erklärt Alltagsnotation (`3/4`, `2^3`, `x_1`, `sqrt(9)`, `12 : 4`, `<=`), `$…$`/`$$…$$` und ```` ```rechnen ````.
  - Über dem Textfeld sitzt eine Einfüge-Leiste (Bruch, Potenz, Index, Wurzel, Malpunkt, Geteilt, ≤, ≥, `$…$`, Rechnen). Das Snippet landet am Cursor, Tippflächen ≥ 44 px.
  - Erkannte Mathe-Stellen sind im Textfeld blau hinterlegt (Hervorhebungsschicht hinter der Textarea). Ein Doppelpunkt, der als „geteilt“ gelesen wird (Kontextregel), ist gelb markiert, dazu ein Hinweis: Nur `12 : 4` mit Leerzeichen gilt als „geteilt“, `12:30` bleibt Text. Ein Ausnahme-Escape `\:` gibt es im Parser nicht (Spec 03 sieht `\` vor Sonderzeichen vor, offen).
  - Die Vorschau rendert Mathe über `layout()` der Engine und nutzt die Stil-Regler des Profils (wie der Export).
- **Schrift & Layout (pro Dokument):**
  - Im Querformat liegt das Panel über der Textspalte (mindestens 320 px breit), die Vorschau behält ihre Größe (Wunsch des Inhabers nach dem iPad-Test, 2026-11-28). Im Hochformat ist es ein Blatt am unteren Rand. Es ist nicht modal, die Vorschau bleibt sichtbar und aktualisiert sich beim Ziehen (150 ms Debounce).
  - Gruppen: **Schrift & Zeilen** (je Papiertyp: leer/gepunktet x-Höhe + Zeilenabstand; kariert „Schrift über 1/2 Kästchen“ + „jede/jede zweite Zeile“; liniert nur „jede/jede zweite Zeile“ mit Hinweis „Größe gibt die Lineatur vor“), **Abstände** (Wort, Buchstabe, Absatz), **Ränder** (oben/unten/links/rechts, Erstzeilen-Einzug), **Stil** (Ordentlichkeit, Neigung, verbundene Schrift).
  - Jedes Zahlenfeld hat Regler und Zahleneingabe mit Einheit (Komma erlaubt, 44-px-Flächen). Nicht gesetzte Felder zeigen den geerbten Wert („Profil: 4,0 mm“ bzw. „Standard: …“); gesetzte Felder haben „zurücksetzen“. Global: „Auf Profil-Standard zurücksetzen“. Ein Punkt am Toolbar-Knopf zeigt ein angepasstes Layout.
  - Gespeichert wird über den bestehenden Autosave (`PATCH layout`, ersetzt als Ganzes; leeres Layout = `null`). Vorschau und Export nutzen dieselbe Misch-Funktion `resolveLayoutOptions` der Engine. Felder, die für das Papier nicht gelten, sind ausgeblendet; gesetzte, aber wirkungslose Werte meldet das Panel („… werden ignoriert“), zu große Ränder ebenfalls.
- **Markdown-Hinweis:** Meldet der Parser Umwandlungen (`**fett**`, Link, Tabelle …), steht unter dem Textfeld „3 Markdown-Formatierungen wurden umgewandelt: fett, Link, Tabelle“, die Stellen sind gelb hinterlegt (gleiche Hervorhebungsschicht wie Mathe; Mathe hat Vorrang bei Überlappung).
- Warnbereich unter dem Editor: fehlende Glyphen (anklickbar, führt direkt in den Recorder für genau diese Zeichen) und Text, der über die Seite läuft.
- Die Vorschau unterstützt Pinch-Zoom und Doppeltipp für 100 % bzw. Seitenbreite.

### 5.5 Arbeitsblatt-Modus
```
┌────────────────────────────────────────────────┬───────────────────┐
│  Arbeitsblatt (Seite 1/2)                       │ Felder            │
│  ┌──────────────────────────────────────────┐  │ ① Linie  „Paris“  │
│  │ 1. Hauptstadt von Frankreich: [①______]  │  │ ② Kasten  (leer)  │
│  │ 2. Rechne: 12 · 4 = [②]                   │  │ ③ Bereich „…“     │
│  │ 3. Begründe: ┌────────────③──────────┐   │  │                   │
│  │              └───────────────────────┘   │  │ [+ Feld zeichnen] │
│  └──────────────────────────────────────────┘  │ [Vorschläge neu]  │
└────────────────────────────────────────────────┴───────────────────┘
```
- Nach dem Import erscheinen Feldvorschläge als halbtransparente Overlays mit Nummer. Tippen wählt ein Feld, dann folgen Text-Eingabe (Sheet von unten), Verschieben, Größe ändern über Eckgriffe und Löschen.
- „+ Feld“: Rechteck aufziehen (Finger oder Pencil). Typen: Linie (eine Zeile), Kasten, Bereich (mehrzeilig).
- Foto-Import: erst eine **4-Punkt-Entzerrung** mit Lupe an den Eckgriffen, dann die Felder.

### 5.6 Export-Dialog
- Format: **GoodNotes (empfohlen)** oder PDF. Dazu der Dateiname (Vorschlag: `<Dokumenttitel> – <Datum>`).
- Fortschritt in Schritten: Rendern, Paketieren, Prüfen. Danach **„Teilen / In GoodNotes öffnen“** (Web Share API, falls verfügbar) und **„Herunterladen“**.
- Beim Fallback zeigt ein gelber Hinweis: „Als PDF exportiert, Striche sind nicht bearbeitbar“. Dazu ein Link zu Details.

### 5.7 Einstellungen
Konto (E-Mail, Passkeys), Mitglieder (Phase 4), Datenschutz (Daten exportieren, Profil oder Konto löschen, Einwilligungen ansehen und widerrufen), Darstellung (Hell/Dunkel/System), Standardwerte (Papier, Stiftfarbe).

## 6. Zustände
| Zustand | Darstellung |
|---|---|
| Leer (keine Dokumente/Profile) | Illustration in Handschrift-Optik plus eine Primäraktion |
| Laden | Skeletons in Kartenform, kein Vollbild-Spinner |
| Vorschau rendert | Die alte Vorschau bleibt sichtbar, ein dezenter Fortschrittsbalken oben |
| Fehlende Glyphen | Warnchip plus Platzhalterglyphe (graue Tinte) in der Vorschau |
| Offline | Banner „Offline – Änderungen werden gespeichert, sobald du wieder online bist“ |
| Fehler | Toast mit Klartext und Aktion („Erneut versuchen“), technische Details aufklappbar |

## 7. Barrierefreiheit & Qualität
- WCAG 2.2 AA: Fokus-Ringe (`--accent`, 2 px), vollständige Tastaturbedienung auf dem Desktop, `aria-live` für den Export-Status.
- Der Recorder hat eine alternative Eingabe „Maus/Finger erlauben“ (für Desktop-Tests), standardmäßig aus.
- Sprache und Microcopy: Du-Form, kurz und freundlich, keine Fachbegriffe („Probe“ statt „Sample“, „Strich“ statt „Stroke“).

## 8. Anforderungen
| ID | Anforderung | Prio | Phase |
|---|---|---|---|
| REQ-UX-001 | Design-Tokens gemäß §3 als CSS-Variablen; keine Roh-Hexwerte in Komponenten. | MUSS | 1 |
| REQ-UX-002 | Light- und Dark-Mode, Papier immer hell. | MUSS | 1 |
| REQ-UX-003 | Editor mit geteilter Ansicht (quer) bzw. Tabs (hoch), Live-Vorschau ≤ 150 ms nach Eingabe-Pause von 150 ms. | MUSS | 1 |
| REQ-UX-004 | Recorder akzeptiert standardmäßig nur Pencil; Finger scrollt/bedient. | MUSS | 1 |
| REQ-UX-005 | Abdeckungs-Raster je Profil mit Ampel-Status und Direktsprung in den Recorder. | MUSS | 1 |
| REQ-UX-006 | Warnungen für fehlende Glyphen mit Direktsprung zur Erfassung genau dieser Zeichen. | MUSS | 1 |
| REQ-UX-007 | Export-Dialog mit Schritt-Fortschritt, Teilen/Herunterladen und Fallback-Hinweis. | MUSS | 1 |
| REQ-UX-008 | Arbeitsblatt-Modus mit Feld-Overlays, Feldeditor und 4-Punkt-Entzerrung. | MUSS | 3 |
| REQ-UX-009 | Touch-Ziele ≥ 44 px, WCAG 2.2 AA. | MUSS | 1 |
| REQ-UX-010 | PWA-Manifest und „Zum Home-Bildschirm“, Offline-Bearbeitung von Text (Sync später). | SOLL | 4 |
| REQ-UX-011 | `prefers-reduced-motion` deaktiviert alle nicht-essentiellen Animationen. | MUSS | 1 |
| REQ-UX-012 | Recorder und Profil bieten die Vorlagen-Sets „Mathe“ und „Griechisch“ mit Abdeckung je Set an. | MUSS | 2 |
| REQ-UX-013 | Editor-Mathe-Hilfe: Syntax-Popover, Einfüge-Leiste, Hervorhebung erkannter Mathe-Stellen inklusive sichtbarer Doppelpunkt-Kontextregel. | MUSS | 2 |
| REQ-UX-014 | Profil-Detail zeigt eine Stil-Vorschau mit Beispielsatz; Editor-Vorschau und Export nutzen dieselben Stil-Regler. | MUSS | 2 |
| REQ-UX-015 | Editor-Panel „Schrift & Layout“ pro Dokument (Schrift & Zeilen, Abstände, Ränder, Stil) mit Platzhaltern aus dem Profil, Zurücksetzen je Feld und global; Vorschau und Export nutzen dieselbe Misch-Funktion. | MUSS | – |
| REQ-UX-016 | Hinweis mit Hervorhebung, wenn Markdown-Formatierungen in einfachen Text umgewandelt wurden. | SOLL | – |

## Akzeptanzkriterien
- [ ] **Gegeben** ein iPad (Querformat) in Safari, **wenn** im Editor getippt wird, **dann** aktualisiert sich die Vorschau sichtbar innerhalb von 300 ms nach der letzten Taste (150 ms Debounce + ≤ 150 ms Render).
- [ ] **Gegeben** der Recorder, **wenn** die Handfläche auf dem Display liegt und mit dem Pencil geschrieben wird, **dann** landen nur Pencil-Striche im Feld.
- [ ] Das Umschalten Hell/Dunkel ändert alle Flächen, das Papier bleibt weiß, und axe-core meldet keine Kontrastfehler.
- [ ] **Gegeben** ein Text mit einem fehlenden Zeichen, **dann** zeigt der Editor einen Warnchip. Ein Tippen darauf öffnet den Recorder mit genau diesem Zeichen.
- [ ] Alle interaktiven Elemente haben auf dem iPad eine Trefferfläche von mindestens 44 × 44 px (Playwright-Check mit iPad-Viewport).

## Offene Fragen
- Akzentfarbe Indigo oder eher ein wärmeres „Tinte“-Blau? Das wird beim ersten klickbaren Prototyp entschieden.
- Soll das Kind selbst einen vereinfachten Modus bekommen (nur Recorder), etwa als eigener Profil-Login per PIN?
- Ist die Web Share API mit `.goodnotes`-Dateien auf iPadOS zuverlässig? Das wird im Spike geprüft ([Roadmap Phase 0](11-roadmap.md)).

## Umsetzungsstand Phase 1 (Frontend, 2026-11-27) und Abweichungen
Gebaut in `apps/web`, bisher **nur per Unit-Tests, Typecheck und Lint geprüft** (nicht im Browser, nicht auf dem iPad, nicht gegen das echte Backend).
- Rail, Routen, Light/Dark/System, Offline-Banner, Lade-/Leer-/Fehlerzustände, Toasts, Login per Magic Link (`/login`, Rückkehr `/auth/callback`), Profilübersicht und -detail, Editor mit Export-Dialog, Einstellungen (Darstellung, Abmelden).
- **Abweichungen:**
  - Onboarding startet direkt beim Profil-Schritt (Intro ist über „Worum geht’s?“ erreichbar). Die Einwilligung ist ein Button statt einer Checkbox. Händigkeit wird seit Phase 4 abgefragt.
  - Profil-Detail: Abdeckung kommt von der API nur als Gesamtanteil plus Lücken, daher kein Prozentwert je Set und nur rote/gelbe Kacheln (keine gerenderte Variante 1). ~~Die Stil-Vorschau mit Beispielsatz fehlt noch.~~ Seit Phase 2 vorhanden (`StylePreview`).
  - Passkeys, Mitglieder, Datenschutz-Export/-Löschung: siehe „Umsetzungsstand Phase 4“.
  - Papier/Format laufen über `PATCH /documents/:id/pages/:pageId`, weil `PatchDocumentBody` sie nicht kennt (Änderungswunsch an api-contract).
  - Lineaturen L1–L3 sind im Editor deaktiviert, bis `@gng/paper` sie kennt.

## Umsetzungsstand Phase 4 (Frontend, Konto und Einstellungen, 2026-11-27) und Abweichungen
Gebaut in `apps/web`, bisher **nur per Unit-Tests, Typecheck, Lint und `vite build` geprüft** (nicht im Browser, nicht auf dem iPad, nicht mit einem echten Passkey, nicht gegen die echte API).
- **Einstellungen** (`/settings`) als Kartenliste: Konto, Darstellung, Passkeys, Angemeldete Geräte, Einwilligungen, Mitglieder (Einladen, Widerrufen, Entfernen, Inhaberschaft übertragen), Kontingente, Deine Daten (Datenexport mit Status-Polling und Download, Kontolöschung mit Karenzzeit, Namensbestätigung und Abbrechen), Verwaltung (nur `Me.isAdmin`: Konten einladen, deaktivieren, aktivieren). Inhaber-Bereiche sind für Mitglieder ausgeblendet (die API prüft unabhängig).
- **Login:** „Mit Passkey anmelden“ zusätzlich zum Magic Link. Ohne Secure Context oder WebAuthn wird die Schaltfläche (und die Passkey-Verwaltung) ausgeblendet.
- **Frische Authentifizierung:** `withReauth()` (`src/lib/reauth.ts`) öffnet bei `auth.reauth_required` einen Dialog (Passkey oder Magic Link) und wiederholt die Aktion einmal. Gleichzeitige Anfragen teilen sich einen Dialog.
- **Fehlermeldungen:** `quota.exceeded` (mit Ressource, Stand, Limit) und `rate_limited` (mit Wartezeit aus `retryAfterSeconds`) sowie `account.disabled`, `invitation.*`, Export-/Löschkonflikte werden im Klartext angezeigt. `consent.required` führt automatisch auf `/consent`.
- **Einladungslink** `/invitations/<token>`: Der Token wird über die Anmeldung hinweg in `localStorage` gemerkt und nach dem Login wieder angesteuert.
- **Datenschutzinfo und Nutzungsregeln** (`/privacy`, ohne Anmeldung erreichbar) (Text vom Inhaber am 2026-11-28 freigegeben, Entwurfs-Hinweis entfernt), verlinkt von Login, Einladung, Einstellungen und Einwilligungsseite.
- **Händigkeit** (links, rechts, keine Angabe) im Onboarding und auf der Profil-Detailseite.
- **Smartphone:** Unter 640 px steht die Navigation als untere Leiste, ab 640 px bleibt es die Rail. Der Editor und der Recorder blieben unberührt (Vollflächen-Ansichten ohne Leiste).
- **Abweichungen:**
  - Der Admin-Bereich ist eine Karte in den Einstellungen statt einer eigenen Route.
  - Die Session-Liste zeigt „Angemeldet seit“, denn die API liefert kein „zuletzt aktiv“.
  - Magic Link als Bestätigung führt den Nutzer weg von der Seite. Die Aktion wird danach nicht automatisch wiederholt, der Dialog weist darauf hin.
  - Passkeys werden über den better-auth-Client (`addPasskey`, `signIn.passkey`) und dessen Endpunkte `/passkey/list-user-passkeys`, `update-passkey`, `delete-passkey` verwaltet. Die Pfade sind aus den Typen des Pakets abgeleitet und ungetestet.
  - Die Einwilligungsversion im Onboarding ist weiterhin fest `"1"`; die aktuelle Version aus `GET /account/consents/current` wird nur in Einstellungen und `/consent` verwendet.
  - Barrierefreiheit (REQ-RMP-045): Labels, Fokusringe, Rollen (radiogroup, progressbar, alert/status) und Trefferflächen ≥ 44 px sind per Code-Durchsicht umgesetzt. axe-core und iPad-Test stehen aus.

## Umsetzungsstand Phase 2 (Frontend Mathe, 2026-11-27) und Abweichungen
Gebaut in `apps/web` (neue Dateien: `features/editor/{math-regions,MathHelp,MathSnippets}`, `features/profiles/{StylePreview,RecordSetsCard}`). Geprüft per Unit-Tests, Typecheck, Lint und `tests/e2e/math.spec.ts` (Chromium + WebKit/iPad, API gemockt, Demo-Bibliothek). **Nicht** geprüft: echtes iPad mit Pencil, echte Proben, echtes Backend (`e2e:flow`).
- **Abweichungen:**
  - Die Hervorhebung nutzt `findMathRegions` aus `@gng/markup` (gleiche Regeln wie der Parser). Die Anzeige liegt als Hervorhebungsschicht hinter der Textarea; bei sehr langen Texten und aktivem Zoom kann sie minimal gegen den Text verrutschen (nur auf dem iPad zu prüfen).
  - MathJax wird erst bei Bedarf nachgeladen (`ensureMathSupport`, eigener Chunk, ca. 1,6 MB bzw. 0,57 MB gzip), Texte ohne Formeln tragen es nicht. Im Dev-Server braucht das `define: PACKAGE_VERSION` und `optimizeDeps.include` in `apps/web/vite.config.ts`.
  - Fehlende Zeichen aus Mathe-Formeln kommen aus den Layout-Warnungen der Engine; der Direktsprung öffnet das passende Set (Basis/Mathe/Griechisch). Nicht unterstützte LaTeX-Befehle erscheinen als Warnung unter dem Textfeld.
  - Das Abdeckungs-Raster zeigt weiter nur Lücken (rot/gelb), nicht alle Zeichen. Abdeckung je Set kommt aus `coverage.bySet`; die API rechnet seit Phase 2 mit den Sets bis Phase 2 (`computeCoverage(…, 2)`).
  - ~~Stil-Regler „Wortabstand“ (`spacingScale`) wirkt weder in der Vorschau noch im Export.~~ Behoben: `spacingScale` skaliert jetzt `wordSpacingMm` (gemessen aus den Kontrollsätzen, sonst 1,1 · x-Höhe), in Vorschau und Export gleich.
  - Vorher ignorierte die Editor-Vorschau die Stil-Regler des Profils, der Export nutzte sie. Beides geht jetzt über dieselbe Abbildung (`toEngineParams`).

## Umsetzungsstand Schrift & Layout (Frontend, 2026-11-27)
Neu in `apps/web/src/features/editor`: `LayoutPanel.tsx`, `layout-fields.ts` (Felder, Sichtbarkeit je Papier, Reset/Patch-Logik), `markdown-hint.ts`; geändert: `Editor.tsx`, `Toolbar.tsx`, `TextPane.tsx`, `engine.ts` (`toEngineParams` entfällt, `renderPreview` ruft `resolveLayoutOptions`), `autosave.ts` (`layout` im Patch), `math-regions.ts` (Markdown-Bereiche). Geprüft per Unit-Tests, Typecheck, Lint und `tests/e2e/layout.spec.ts` (Chromium + WebKit/iPad; Mock-API plus Flow-Test mit echter API und `validateGoodnotes`). **Nicht** geprüft: echtes iPad mit Pencil/Touch-Bedienung der Regler.
- **Abweichungen:** Das Panel ist kein modaler Dialog, damit die Vorschau beim Einstellen sichtbar bleibt. Der Markdown-Hinweis liest die Umwandlungen über `extractConversions` (`ast.conversions` des Parsers), die Form hängt am Parser-Vertrag von `@gng/markup`.
- Stabile `data-testid`s: `toolbar-layout`, `layout-customized`, `layout-panel`, `layout-close`, `layout-reset-all`, `layout-group-<text|spacing|margins|style>`, `layout-field-<gruppe>.<schlüssel>`, `layout-input-/slider-/reset-/hint-<gruppe>-<schlüssel>`, `layout-karoCells-<1|2>`, `layout-lineStep-<1|2>`, `layout-connected-<on|off>`, `layout-text-hint`, `layout-ignored-note`, `markdown-hint`.

## Umsetzungsstand Admin-Bereich (Frontend, 2026-11-27)
Geprüft mit Unit-Tests, Typecheck, Lint und `tests/e2e/admin-flow.spec.ts` (Chromium + WebKit/iPad-Emulation, echte API). Nicht auf dem echten iPad und nicht mit einem echten Passkey geprüft.
- **Route `/admin`** (nur für `Me.isAdmin`, sonst „Kein Zugriff“; Navigationseintrag „Verwaltung“ nur für Admins). Tabs **Konten**, **Nutzer**, **Einladungen**. Die Karte „Verwaltung“ in den Einstellungen verlinkt nur noch dorthin (ersetzt die Abweichung „Admin-Bereich als Karte“ weiter oben).
- **Einladungen:** Formular (Ziel: neues eigenes Konto oder Mitglied in Konto X, E-Mail optional, „zusätzlich per Mail“), der Link erscheint einmalig mit „Link kopieren“. Liste aller offenen Einladungen mit Widerrufen. Der Owner hat in der Mitgliederkarte zusätzlich „Einmal-Link erzeugen“.
- **Nutzer:** Sperren/Entsperren, „Abmelden erzwingen“ (Dialog mit Option „Passkeys zurücksetzen“), „Anmelde-Code“ (Dialog zeigt Code und Link einmalig). **Konten:** Sperren/Entsperren, Löschen (Namensbestätigung) bzw. Löschung abbrechen, Suche und Statusfilter.
- **Login:** „Code eingeben“ (auch per Link `/login?code=…` vorbefüllt); mit Einladungstoken wird die Adresse vorgegeben und der Token an die Magic-Link-Anfrage gehängt; ungültige Einladungen werden mit Hinweis verworfen. Nach dem Senden steht die neutrale Meldung („Falls ein Konto oder eine Einladung besteht …“).
- **Annahmeseite** `/invitations/<token>` unterscheidet „eigenes Konto“ und „Mitglied“ (Rolle aus der Antwort). **Einwilligungen:** Mitglieder sehen und bestätigen ihre Rechtstexte selbst (`/consent` und Einstellungen), nicht mehr nur der Owner.
- Stabile `data-testid`s: `page-admin`, `nav-admin`, `admin-tab-*`, `admin-invite-*`, `admin-user-*`, `admin-code-*`, `login-code-*`.
