# 01 – UX/UI-Spezifikation

> **Status:** Entwurf, Phase 1 und Frontend-Teil Phase 2 (Mathe), Admin-Bereich, Schrift & Layout pro Dokument und Frontend-Teil Phase 3 (Arbeitsblätter) umgesetzt · **Stand:** 2026-12-30 (Startseite auch englisch unter `/en`, ADR-0027; davor 2026-11-29: Landingpage und Demo, ADR-0025, inkl. öffentliche Konfiguration, vorgerenderte Datenschutzseite und Seitentitel; Einladung als Formular mit Passkey, ADR-0024; Konto/Admin auf ADR-0022 umgestellt: keine Mitglieder, keine Rollen; davor 2026-11-28: §5.5 Arbeitsblatt-Modus neu) · **Verwandt:** [ADR-0022](../architecture/decisions/ADR-0022-ein-nutzer-ein-konto.md) · [ADR-0024](../architecture/decisions/ADR-0024-einladung-ohne-anmeldung.md) · [Produkt](00-produkt.md) · [Handschriftproben](02-handschriftproben.md) · [Seiten & Arbeitsblätter](05-seiten-und-arbeitsblaetter.md) · [Export](06-export.md) · [ADR-0002 React/Vite/shadcn](../architecture/decisions/ADR-0002-react-vite-shadcn.md) · [Recherche 03 Erfassung](../research/03-erfassung-im-browser.md)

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
/settings                 Konto, Datenschutz (Export/Löschung), KI-Assistenten, Darstellung
/connect                  Freigabe für einen KI-Assistenten (Vollbild, ADR-0026)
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
Der Modus ist ums **Ausfüllen** gebaut, nicht ums Bearbeiten von Feldern. Ein Umschalter in der Kopfzeile trennt zwei Modi (Stand 2026-11-28, Wunsch des Inhabers nach dem iPad-Test).
```
Kopfzeile: [←] Titel  [↶][↷]  [Ausfüllen | Felder anpassen]  ✓ Gespeichert  [⋯]  [Exportieren]
┌───────────────────────────────────────────────────────────────────────┐
│ 3 von 12 Feldern ausgefüllt ▬▬▬▬░░░░  [Text für mehrere Felder einfügen] │
│ ┌──────────────────────────────────────────┐                           │
│ │ 1. Hauptstadt von Frankreich: [①_Paris__]│                           │
│ │ 2. Rechne: 12 · 4 = [②]                   │                           │
│ └──────────────────────────────────────────┘                           │
├───────────────────────────────────────────────────────────────────────┤
│ [‹ Vorheriges]  Feld 1 von 12 (Eine Zeile)  [Nächstes ›]      [Fertig] │
│ Dein Text …                                                             │
└───────────────────────────────────────────────────────────────────────┘
```
**„Ausfüllen“ (Standard)**
- Felder sind dezent nummeriert, leere gestrichelt und hell, ausgefüllte zeigen die Live-Handschrift. Verschieben und Größe ändern gibt es hier bewusst nicht (kein Verrutschen).
- **Ein Tipp auf ein Feld öffnet sofort die Texteingabe** (Sheet von unten, keine Zwischenleiste). Die Seite scrollt das Feld ins Bild und hebt es hervor. Das Textfeld hat Autofokus (iPad-Tastatur).
- „‹ Vorheriges“ / „Nächstes ›“ gehen in Lesereihenfolge über alle Seiten, die Seite wechselt mit. In einzeiligen Feldern (Eine Zeile, Lücke im Text) springt **Enter** zum nächsten Feld (am letzten schließt es), in mehrzeiligen bleibt Enter ein Zeilenumbruch. „Fertig“ schließt das Sheet.
- Fortschritt: „3 von 12 Feldern ausgefüllt“ mit Balken.
- Überlauf (REQ-PAP-034): Das Feld ist auf der Seite rot, im Sheet steht „Der Text ist zu lang für dieses Feld“ mit „Kleiner schreiben (x mm)“ und „Feld größer machen“.
- „Text für mehrere Felder einfügen“ (früher „Text verteilen“, REQ-PAP-032): Dialog mit Erklärung und Beispiel (`1: Paris`, `2: 48`) und einer Vorschau, welches Feld was bekommt.
- Hinweis über dem Blatt beim ersten Besuch: „Tippe auf ein Feld und schreib los. Fehlt ein Feld? Dann geh zu Felder anpassen.“ Wegklicken wird in `localStorage` gemerkt.
- **Exportieren** ist der Hauptknopf der Kopfzeile. Foto entzerren und Zusatzseiten liegen im „⋯“-Menü.

**„Felder anpassen“**
- Felder zeichnen („Feld zeichnen“, Rechteck mit Finger oder Pencil), antippen, verschieben, über Eckgriffe (44 px) skalieren, löschen. Snap (2 mm), Undo/Redo und Zoom wie bisher. Eine Leiste erklärt kurz, was hier geht.
- Feldliste (rechts, im schmalen Layout unter dem Tab „Felder“) mit Reihenfolge per Auf/Ab, „Gelöschte Felder“ mit „Zurückholen“ und **„Felder neu erkennen“** (mit Rückfrage: Felder, die der Nutzer gezeichnet, verändert oder mit Text gefüllt hat, bleiben, alle anderen werden ersetzt).
- Die **Feldart** steckt im „⋯“-Menü der Auswahlleiste: Eine Zeile (`line`), Lücke im Text (`gap`), Kasten (mehrzeilig) (`box`), Freie Fläche (`free`), Kästchenraster (`grid_area`). Wirkung: Zeile und Lücke schreiben genau eine Zeile, Kasten und Freie Fläche mehrzeilig (passt nur eine Zeile, steht sie mittig), Kästchenraster folgt dem erkannten Raster.
- „Bestätigen“ gibt es nicht mehr. Für den Export zählen alle Felder außer den gelöschten. Wer ein erkanntes Feld ändert, setzt es intern auf `confirmed`, damit „Felder neu erkennen“ es behält. Niedrige Erkennungssicherheit (unter 0,5) zeigt nur ein gestrichelter Rahmen.

**Leerzustände**
- Analyse läuft: „Wir suchen die Schreibfelder auf deinem Blatt …“. Analyse fehlgeschlagen: Fehlertext, „Du kannst die Felder auch selbst einzeichnen“ und ein Knopf „Felder anpassen“.
- Keine Felder erkannt (Analyse fertig): Der Editor öffnet gleich „Felder anpassen“ mit aktivem Zeichenmodus und dem Hinweis „Zieh mit Finger oder Stift ein Rechteck dort auf, wo du schreiben willst.“
- Zusatzseite: Sie bleibt in dieser App leer (Felder gibt es nur auf Blattseiten), wird mit exportiert, und in GoodNotes schreibt man darauf weiter. Der Hinweis sagt das ehrlich.

**Foto-Import und Entzerren**
- Ein PDF oder genau ein Foto aus der Dateiauswahl startet den Upload sofort. Mehrere Dateien und Kamera-Fotos landen in einer Liste mit „Weitere Seite fotografieren“ bzw. „Weiteres Foto oder weitere Datei“ und „Weiter“. Fortschrittstexte zum Beispiel „Wir suchen die Schreibfelder auf deinem Blatt …“.
- 4-Punkt-Entzerrung mit Lupe: „Zieh die vier Punkte auf die Ecken des Blatts.“ Bei mehreren Fotos steht „Seite 2 von 3“ groß darüber. Das Format steht auf **Automatisch**, A4 hoch/quer und Scan-Look („Macht den Hintergrund weiß wie ein Scan“) liegen unter „Weitere Optionen“. Hauptknopf „Passt so – weiter“, daneben der Link „Foto unverändert verwenden“ (im Editor: „Abbrechen“).

### 5.6 Export-Dialog
- Format: **GoodNotes (empfohlen)** oder PDF. Dazu der Dateiname (Vorschlag: `<Dokumenttitel> – <Datum>`).
- Fortschritt in Schritten: Rendern, Paketieren, Prüfen. Danach **„Teilen / In GoodNotes öffnen“** (Web Share API, falls verfügbar) und **„Herunterladen“**.
- Beim Fallback zeigt ein gelber Hinweis: „Als PDF exportiert, Striche sind nicht bearbeitbar“. Dazu ein Link zu Details.

### 5.7 Einstellungen
Konto (die eigene E-Mail, Passkeys; „Konto“ meint nur den eigenen Zugang, ADR-0022), Datenschutz (Daten exportieren, Profil oder Konto löschen, Einwilligungen ansehen und widerrufen; jede Person für sich, Löschung bestätigt man mit der eigenen E-Mail-Adresse), Darstellung (Hell/Dunkel/System), Standardwerte (Papier, Stiftfarbe).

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
  - Passkeys, Datenschutz-Export/-Löschung: siehe „Umsetzungsstand Phase 4“.
  - Papier/Format laufen über `PATCH /documents/:id/pages/:pageId`, weil `PatchDocumentBody` sie nicht kennt (Änderungswunsch an api-contract).
  - Lineaturen L1–L3 sind im Editor deaktiviert, bis `@gng/paper` sie kennt.

## Umsetzungsstand Phase 4 (Frontend, Konto und Einstellungen, 2026-11-27) und Abweichungen
Gebaut in `apps/web`, bisher **nur per Unit-Tests, Typecheck, Lint und `vite build` geprüft** (nicht im Browser, nicht auf dem iPad, nicht mit einem echten Passkey, nicht gegen die echte API).
- **Einstellungen** (`/settings`) als Kartenliste: Konto, Darstellung, Passkeys, Angemeldete Geräte, Einwilligungen, Kontingente (Profile, Dokumente, Speicher), Deine Daten (Datenexport mit Status-Polling und Download, Kontolöschung mit Karenzzeit, Bestätigung durch Eingabe der eigenen E-Mail-Adresse, `data-testid` `deletion-confirm-email`, und Abbrechen), Verwaltung (nur `Me.isAdmin`, Link nach `/admin`). **Seit ADR-0022 (2026-11-29):** keine Mitgliederkarte, keine Mitglieder-Hinweise, keine Rollenabfragen; alle Bereiche sieht jede Person für sich (die API prüft unabhängig).
- **Login:** „Mit Passkey anmelden“ zusätzlich zum Magic Link. Ohne Secure Context oder WebAuthn wird die Schaltfläche (und die Passkey-Verwaltung) ausgeblendet.
- **Frische Authentifizierung:** `withReauth()` (`src/lib/reauth.ts`) öffnet bei `auth.reauth_required` einen Dialog (Passkey oder Magic Link) und wiederholt die Aktion einmal. Gleichzeitige Anfragen teilen sich einen Dialog.
- **Fehlermeldungen:** `quota.exceeded` (mit Ressource, Stand, Limit) und `rate_limited` (mit Wartezeit aus `retryAfterSeconds`) sowie `account.disabled`, `invitation.*`, Export-/Löschkonflikte werden im Klartext angezeigt. `consent.required` führt automatisch auf `/consent`.
- **Einladungslink** `/invitations/<token>`: Der Token wird über die Anmeldung hinweg in `localStorage` gemerkt und nach dem Login wieder angesteuert.
- **Datenschutzinfo und Nutzungsregeln** (`/privacy`, ohne Anmeldung erreichbar) (Text vom Inhaber am 2026-11-28 freigegeben, Entwurfs-Hinweis entfernt), verlinkt von Login, Einladung, Einstellungen und Einwilligungsseite.
- **Händigkeit** (links, rechts, keine Angabe) im Onboarding und auf der Profil-Detailseite.
- **Smartphone:** Unter 640 px steht die Navigation als untere Leiste, ab 640 px bleibt es die Rail. Der Editor und der Recorder blieben unberührt (Vollflächen-Ansichten ohne Leiste).
- **Abweichungen:**
  - ~~Der Admin-Bereich ist eine Karte in den Einstellungen statt einer eigenen Route.~~ (ersetzt, siehe „Umsetzungsstand Admin-Bereich“)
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
- **Route `/admin`** (nur für `Me.isAdmin`, sonst „Kein Zugriff“; Navigationseintrag „Verwaltung“ nur für Admins). Tabs **Nutzer** und **Einladungen** (der Tab „Konten“ entfiel mit ADR-0022). Die Karte „Verwaltung“ in den Einstellungen verlinkt nur noch dorthin (ersetzt die Abweichung „Admin-Bereich als Karte“ weiter oben).
- **Einladungen** (ADR-0022): Formular „Neuen Nutzer einladen“ (E-Mail optional, „zusätzlich per Mail“), der Link erscheint einmalig mit „Link kopieren“. Keine Ziel-/Kontoauswahl mehr. Liste aller offenen Einladungen mit Widerrufen. Der Owner-Einmal-Link in der Mitgliederkarte entfällt.
- **Nutzer** (übernimmt die Funktionen des früheren Tabs „Konten“, ADR-0022): je Nutzer Profile, Dokumente, Speicher, Status (Aktiv/Gesperrt/Löschung angefordert, mit Datum), Suche und Statusfilter (`admin-users-status`). Aktionen: Sperren/Entsperren, „Abmelden erzwingen“ (Dialog mit Option „Passkeys zurücksetzen“), „Anmelde-Code“ (Dialog zeigt Code und Link einmalig), **Löschen** mit Karenzzeit (Dialog, Bestätigung mit der E-Mail-Adresse des Nutzers, frische Anmeldung) bzw. „Löschung abbrechen“. Für die eigene Zeile gibt es keine Aktionen.
- **Login:** „Code eingeben“ (auch per Link `/login?code=…` vorbefüllt); mit Einladungstoken wird die Adresse vorgegeben und der Token an die Magic-Link-Anfrage gehängt; ungültige Einladungen werden mit Hinweis verworfen. Nach dem Senden steht die neutrale Meldung („Falls ein Konto oder eine Einladung besteht …“).
- **Annahmeseite** `/invitations/<token>`: ohne Mitglieder-Zweig und ohne Kontonamen, die Antwort ist `{ok: true}`; Erfolgsmeldung „Dein Zugang ist angelegt“. Der Login-Hinweis zur Einladung nennt kein Konto mehr. **Einwilligungen:** jede Person sieht und bestätigt alle ihre Einwilligungen selbst (`/consent` und Einstellungen).
- Stabile `data-testid`s: `page-admin`, `nav-admin`, `admin-tab-users`, `admin-tab-invitations`, `admin-invite-*` (ohne `admin-invite-target-*` und `admin-invite-account`), `admin-user-*` (neu: `admin-user-delete-<id>`, `admin-user-cancel-delete-<id>`, `admin-user-stats-<id>`), `admin-users-status`, `admin-delete-dialog`, `admin-delete-email`, `admin-code-*`, `login-code-*`. Entfallen (ADR-0022): `admin-tab-accounts`, `admin-accounts*`, `admin-account-*`, `admin-enable-*`, `admin-disable-*`, `admin-delete-name`, `members-card`, `member-*`, `invite-*`, `invitation-*` (Owner-Einladungen), `quota-members`, `member-notice`; `deletion-confirm-name` heißt jetzt `deletion-confirm-email`.

## Umsetzungsstand Einladung ohne Anmeldung (Frontend, 2026-11-29, ADR-0024)

- **Seite `/invitations/<token>`** (ohne Anmeldung erreichbar, ohne Navigationsleiste) ist ein Formular „Willkommen bei Eigenhand – lege deinen Zugang an“. Ungültig/abgelaufen: Meldung mit „Zur Startseite“. Bereits angemeldet: „Du bist schon angemeldet“ mit Link zur Startseite.
- **Felder:** E-Mail (bei Einladung mit Adresse vorbefüllt und gesperrt; sonst Eingabe, „Code senden“, 6-stelliger Code mit `inputMode=numeric` und `autocomplete=one-time-code`, Hinweis „10 Minuten gültig“, „Code erneut senden“ nach 30 s Sperre; andere Adresse setzt den Code-Zustand zurück), Name (optional), Häkchen Nutzungsbedingungen, Datenschutz (Links auf `/privacy`) und „Ich bin mindestens 18 Jahre alt“.
- **Ablauf:** „Zugang anlegen“ (aktiv erst bei gültigen Angaben) ruft `register`. Danach folgt ein zweiter Schritt „Letzter Schritt: Passkey anlegen“ mit „Passkey anlegen“ (ruft `passkey.addPasskey()` direkt im Klick-Handler auf, weil Safari eine frische Nutzergeste verlangt) und „Später in den Einstellungen“. Erfolg: Toast „Passkey angelegt“, weiter zur Startseite. Fehler/Abbruch beim Klick: „Dein Zugang ist angelegt und du bist angemeldet. Der Passkey hat nicht geklappt.“ mit „Nochmal versuchen“ und „Später in den Einstellungen“.
- **Ohne Passkey-Unterstützung:** Hinweis und „Per E-Mail-Link fortfahren“ (Einladungstoken bleibt gemerkt, Weg über Login/Magic Link, danach Annahme per `POST /invitations/:token/accept` mit Knopf „Einladung annehmen“).
- **Fehler:** `invitation.code_invalid`, `invitation.email_mismatch`, `invitation.already_member` (mit Link zur Anmeldung) als Klartext in einem `role=alert`-Block, der den Fokus bekommt.
- Stabile `data-testid`s: `page-invitation`, `invite-form`, `invite-email`, `invite-send-code`, `invite-code`, `invite-code-sent`, `invite-name`, `invite-accept-terms`, `invite-accept-privacy`, `invite-adult`, `invite-submit`, `invite-error`, `invite-passkey-step`, `invite-passkey-create`, `invite-passkey-failed`, `invite-passkey-retry`, `invite-passkey-later`, `invite-fallback-email`, `invite-unsupported`, `invite-signed-in`; Fallback-Weg und Fehlerseite: `invitation-accept`, `invitation-success`, `invitation-continue`, `invitation-error`, `invitation-dismiss`, `invitation-kind`.

## Umsetzungsstand Phase 3 (Frontend, Arbeitsblätter, 2026-11-28) und Abweichungen
Umgesetzt (REQ-UX-008, REQ-PAP-011/012/021/030–034/041). Code unter `apps/web/src/features/worksheet/`, Route `/documents/:id/worksheet` (lazy, eigener Chunk ~75 kB). **Auf dem iPad nicht getestet** (Pencil, Kamera, HEIC, Pinch/Zwei-Finger-Snap).
- **Import** (`NewWorksheetFlow`, Startseite „Neues Arbeitsblatt“): Datei (PDF/Bilder, mehrere) oder Kamera (`capture="environment"`), Vorprüfung gegen `UPLOAD_LIMITS`, HEIC → JPEG per `createImageBitmap` → Canvas → `toBlob(0,9)`, Upload mit Fortschritt (XHR), Analyse-Job-Polling, danach Entzerren (Fotos), Dokument anlegen, Arbeitsblatt-Modus öffnen. Fehlercodes 413/415/422 und `worksheet.in_use` mit deutschen Texten (`lib/problem-messages.ts`).
- **Entzerren** (`RectifyEditor`): vier 44-px-Griffe, Lupe (3-fach, Canvas), Startwerte aus `pages[].suggestedCorners`, Ziel A4/A4 quer/auto, Scan-Look, `POST rectify` normiert 0–1, danach neue Analyse. Im Arbeitsblatt-Modus erneut über „Foto entzerren“ (nur bei `isPhoto`).
- **Arbeitsblatt-Modus**: Seitenbild (`?w=` nach Breite × devicePixelRatio, auf 256 gerundet), SVG-Overlay in mm, Nummern, gestrichelt bei `confidence < 0,5` oder Status „Vorschlag“, Feldliste mit Reihenfolge per Auf/Ab-Knöpfen, Zeichnen/Verschieben/Eckgriffe (44 px)/Art ändern/Löschen/Bestätigen, Undo/Redo (100 Schritte), Snap 2 mm (Alt oder zweiter Finger schaltet ab), Zoom (Pinch, Knöpfe), Seitenwechsel, Zusatzseiten (liniert/kariert).
- **Text je Feld**: Sheet von unten mit dem normalen Markup-Editor, Live-Vorschau der Handschrift im Overlay, Überlauf rot mit „Kleiner schreiben“ (`fitFieldXHeight`, ≥ 2,2 mm) und „Feld vergrößern“ (`estimateFieldSize`), „Text verteilen“ (`distributeFieldTexts` aus `@gng/markup`) mit Vorschau. Speichern über den Autosave (`fieldTexts`, `fieldOptions` als Ganzes).
- **Export**: bestehender Dialog, neu mit Hinweisliste und „Zum Feld“ bei Warnungen mit `fieldId`.
- **Abweichungen:** (1) „Löschen“ setzt `status = rejected` (umkehrbar, Liste „Gelöschte Felder“) statt `DELETE`, weil Undo sonst neue IDs erzeugen würde. (2) Reihenfolge nur per Knöpfen, kein Drag-and-drop. (3) „Vorschläge neu“ ruft `POST /worksheets/:id/analyze` auf, wartet auf den Job und lädt die Felder neu. (4) Überlauf: Meldung mit Zeichenzahl und rote Markierung der `fieldOverflows[].spans` im Text (Hervorhebungsschicht des Editors). (5) Dokumentliste: Abzeichen „Arbeitsblatt“ über `DocumentSummary.worksheetId`; das Öffnen leitet Arbeitsblatt-Dokumente immer in den Arbeitsblatt-Modus.
- **data-testid** (E2E): Import `new-worksheet`, `new-worksheet-flow`, `ws-pick-file`, `ws-pick-camera`, `ws-input-file`, `ws-input-camera`, `ws-selected`, `ws-issues`, `ws-upload`, `ws-progress`, `ws-error`, `ws-error-back`, `ws-flow-close`; Entzerren `rectify-editor`, `rectify-image`, `rectify-corner-0..3`, `rectify-loupe`, `rectify-target-a4|a4_landscape|auto`, `rectify-scanlook`, `rectify-apply`, `rectify-skip`, `rectify-error`; Modus `worksheet-editor`, `ws-title`, `ws-undo`, `ws-redo`, `ws-export`, `ws-extra-page`, `ws-extra-ruled|squared`, `ws-save-status`, `ws-analyzing`, `ws-analysis-failed`, `ws-rectify-open`, `ws-page-prev|next|label`; Seite `ws-canvas-scroll`, `ws-page-image`, `ws-overlay`, `ws-field-<id>` (Attribute `data-selected`, `data-low-confidence`, `data-overflow`, `data-status`), `ws-handle-nw|ne|se|sw`, `ws-draw-surface`, `ws-draft`, `ws-ink`, `ws-zoom-in|out|reset`, `ws-snap-state`; Liste `ws-field-list`, `ws-fields`, `ws-row-<id>`, `ws-up-<id>`, `ws-down-<id>`, `ws-draw-toggle`, `ws-reload`, `ws-distribute`, `ws-confirm-all`, `ws-rejected`, `ws-restore-<id>`, `ws-selection-bar`, `ws-kind`, `ws-edit-text`, `ws-confirm`, `ws-delete`; Text `ws-text-sheet`, `ws-text-pane`, `ws-text-close`, `ws-overflow`, `ws-shrink`, `ws-enlarge`, `ws-xheight-badge`, `ws-xheight-reset`; Verteilen `ws-distribute-dialog`, `ws-distribute-input`, `ws-distribute-preview`, `ws-distribute-apply`; Export `export-warnings`, `export-warning-<fieldId>`, `export-warning-jump`; Liste `worksheet-list`, `worksheet-<id>`, `worksheet-delete-<id>`, `document-worksheet-badge-<id>`.
- **Bundle (2026-11-28):** Editor, Recorder, Admin, Einstellungen, Profildetail und Arbeitsblatt-Modus sind lazy geladene Routen (Engine, Markup, Editor-Code nicht mehr im Start-Chunk). Haupt-Chunk 899 kB auf 665 kB. Seitenbilder: `?w=` nur 512/1024/2048 (Server-Stufen, ETag/304). Analysefehler (`analysisStatus=failed` + `analysisError`) und `worksheet.busy` werden deutsch angezeigt; das Dokument wird erst nach `analysisStatus=done` angelegt.

### Überarbeitung Arbeitsblatt-UX (2026-11-28, nach dem iPad-Test)
Neues Bedienkonzept siehe §5.5 (Ausfüllen / Felder anpassen). Abweichend vom Umsetzungsstand oben gilt jetzt:
- Entfallen: „Bestätigen“, „Alle bestätigen“, Anzeige Vorschlag/Bestätigt/unsicher (`ws-confirm`, `ws-confirm-all`), „Vorschläge neu“ (heißt „Felder neu erkennen“, mit Rückfrage `ws-reload-dialog`), Art-Auswahl als Dropdown (`ws-kind`, jetzt Menü `ws-kind-menu` mit `ws-kind-<art>`), Knopf „Text“ der Auswahlleiste (`ws-edit-text`), Kopfzeilenknopf `ws-extra-page` (Zusatzseiten jetzt im Menü `ws-more`).
- Neu (data-testid): `ws-mode`, `ws-mode-fill|edit`, `ws-more`, `ws-progress-count`, `ws-fill-bar`, `ws-first-hint`, `ws-first-hint-close`, `ws-hint-to-edit`, `ws-no-fields`, `ws-analysis-to-edit`, `ws-edit-bar`, `ws-edit-hint`, `ws-draw-hint`, `ws-text-title`, `ws-text-prev`, `ws-text-next`, `ws-text-progress`, `ws-reload-dialog`, `ws-reload-confirm`, `ws-reload-cancel`, `ws-distribute-example`, `ws-selected-title`, `rectify-step`, `rectify-options`. `ws-draw-toggle`, `ws-view-page|list` und `ws-field-list` gibt es nur im Modus „Felder anpassen“. `ws-text-close` heißt „Fertig“. `ws-upload` ist jetzt „Weiter“ in der Dateiliste (nur bei mehreren Dateien oder Kamera).
- `ws-field-<id>` hat zusätzlich `data-filled`. Im Ausfüllen-Modus gibt es keine Griffe und keinen Drag.
- Code: `fill-nav.ts` (Fortschritt, Nachbarfeld, gemerkter Hinweis), `field-kind.ts` (Namen der Feldarten, `isSingleLineKind`). Auf dem iPad mit Safari **ungetestet**: Autofokus und Tastatur (Enter-Weitersprung), Mitführen des Editors mit der sichtbaren Fläche bei offener Tastatur (`visualViewport`), Scrollen zum Feld.

## Landingpage und Demo (ADR-0025)
Nur bei `DEMO_MODE=showcase` (SPA: `VITE_DEMO_MODE=showcase`); sonst unverändert. Besucher ohne Anmeldung sehen unter `/` (deutsch) und `/en` (englisch, ADR-0027) die Landingpage, Angemeldete die App. Code: `apps/web/src/features/landing/`.
- **Aufbau:** Kopf (Zeichen, Wortmarke, Anker-Navigation, „Anmelden“ → `/login`), Einstieg (h1 „Getippter Text. In deiner Handschrift.“, Badge, „Demo ausprobieren“, optional Kontakt-Knopf, sonst „Ein Zugang ist nur mit Einladung möglich.“, Beispielblatt), „So funktioniert's“ (3 Karten), „Probier es aus“ (Demo), „Deine Handschrift gehört dir“ (dunkel), Fuß (Kontakt?, Datenschutz, Impressum?). Eine `h1`, Anker-IDs `top`, `so-gehts`, `demo`, `grundsaetze`, `kontakt`; Touch-Ziele ≥ 44 px, 360 px bis Desktop, kein externer Font oder Skript.
- **Beispielblätter:** SVG aus der Engine mit `createDemoLibrary`, Seed 1, zur Build-Zeit vorgerendert (kein JS nötig).
- **Demo-Insel (`DemoWidget`, eigener Chunk):** lädt per IntersectionObserver (300 px Vorlauf) oder Fokus. Textfeld (`maxLength` = `demoMaxChars`, 100–2000, Standard 600) mit Zähler, Papier Blanko/Liniert/Kariert (`aria-pressed`), Vorschau DIN A5 in fester Proportion, Hinweis bei Überlauf (Rest wird abgeschnitten, nur Seite 1), PDF im Browser (`renderInkPdf`, `eigenhand-demo.pdf`). Hinweise: „synthetische Beispielschrift“, „Dein Text verlässt deinen Browser nicht“. Ohne JavaScript: statischer Platzhalter mit Beispielvorschau und Hinweis „Die Demo braucht JavaScript“.
- **Auslieferung:** `vite build` erzeugt zusätzlich `dist/landing.html` (vorgerendert, Platzhalter `__LANDING_ORIGIN__`, `__LANDING_CONTACT_URL__`, `__LANDING_CONTACT_LABEL__`, `__LANDING_IMPRINT_URL__`, `__DEMO_MAX_CHARS__`, Blöcke `<!--LANDING:IF|ENDIF:CONTACT|NOCONTACT|IMPRINT-->`).
- **Öffentliche Konfiguration:** `GET /api/v1/public/config` → `{ demoMode, imprintUrl, contactUrl, contactLabel }` (ohne Anmeldung). Hook `usePublicConfig()` (`src/lib/public-config.ts`, TanStack Query, `staleTime` 5 min, kein Retry, eigener `fetch` ohne Fehler-Toast). Bei Fehler oder vor der Antwort gilt der Rückfall aus `VITE_DEMO_MODE`, `VITE_LANDING_CONTACT_URL`, `VITE_LANDING_CONTACT_LABEL`, `VITE_LEGAL_IMPRINT_URL` (nur Dev/E2E; sonst „nicht gesetzt“). Der Shell zeigt die SPA-Landingpage, wenn `demoMode === "showcase"`, nicht angemeldet und Pfad `/`; bis die Antwort da ist, wird nicht zum Login geleitet. Der Meta-Tag `eigenhand-imprint` entfällt.
- **Impressum:** `ImprintLink` (Login, Datenschutz, SPA-Landingpage) zeigt den Link nur, wenn `imprintUrl` eine `https:`/`mailto:`-URL ist.
- **Datenschutzseite vorgerendert:** `vite build` erzeugt zusätzlich `dist/privacy.html` (vollständiges Dokument, `lang="de"`, `<title>` „Datenschutz – Eigenhand“, `meta description`, `canonical` `__LANDING_ORIGIN__/privacy`, Open Graph/Twitter, Kopf mit Zeichen, Wortmarke, „Startseite“, „Anmelden“, Fuß mit Datenschutz und Impressum). Platzhalter nur `__LANDING_ORIGIN__`, `__LANDING_IMPRINT_URL__` und der Block `<!--LANDING:IF:IMPRINT-->…<!--LANDING:ENDIF:IMPRINT-->`. Ohne JavaScript lesbar (nur CSS). Inhalt: gemeinsame Komponente `features/privacy/PrivacyContent.tsx` für `routes/privacy.tsx` und die statische Seite.
- **Seitentitel:** Jede SPA-Route setzt `document.title` zentral im Shell (`lib/page-title.ts`): Anmelden, Anmeldung, Datenschutz, Einwilligung, Willkommen, Einladung, Profile, Profil, Handschrift aufnehmen, Dokument, Arbeitsblatt, Einstellungen, Verwaltung jeweils „… – Eigenhand“; Startseite der App „Eigenhand“; SPA-Landingpage wie `landing.html`.
- **Datenschutzinfo:** Abschnitt „Demo auf der Startseite“.
- **data-testid:** `landing`, `landing-cta-demo`, `landing-cta-contact`, `landing-login`, `landing-imprint`, `landing-privacy`, `landing-no-contact`, `demo-text`, `demo-count`, `demo-paper-blank|lined|grid`, `demo-preview`, `demo-overflow` (nur bei Überlauf), `demo-download`, `demo-noscript`; Login/Datenschutz: `login-imprint`, `privacy-imprint`.

## KI-Assistenten verbinden (2026-12-28, [ADR-0026](../architecture/decisions/ADR-0026-mcp-server.md))
- **Freigabeseite `/connect`** (ohne Rail): Name des Assistenten, angemeldete E-Mail, Ziel der Rückkehr, welche Daten er erhält, Auswahl „Lesen und schreiben“ oder „Nur lesen“, „Erlauben“ und „Ablehnen“. Fragt der Assistent nur Lesen an, fehlt die Schreib-Option.
- **Ohne Anmeldung** geht es erst zu `/login` und danach zurück zur Freigabe, auch über den Magic Link in einem neuen Tab und über `/consent` (gemerkt für 15 Minuten in `localStorage`). Abgelaufene Anfragen zeigen „Diese Anfrage gilt nicht mehr“.
- **Einstellungen, Karte „KI-Assistenten (MCP)“:** Befehl für Claude Code und Adresse zum Kopieren, Liste der Verbindungen mit Recht, Datum und letzter Nutzung, „Trennen“.
- **data-testid:** `page-connect`, `connect-title`, `connect-target`, `connect-scope-read|write`, `connect-allow`, `connect-deny`, `connect-invalid`, `connect-error`, `connect-done`, `mcp-card`, `mcp-list`, `mcp-empty`, `mcp-disconnect`.
