# ADR-0025 – Demo-Modus mit Landingpage

> **Status:** Beschlossen (Entscheidung des Inhabers vom 2026-11-29) · **Datum:** 2026-11-29 · **Verwandt:** [ADR-0004](ADR-0004-keine-ki.md), [ADR-0005](ADR-0005-glyphen-bibliothek.md), [ADR-0008](ADR-0008-isomorphe-engine-seed.md), [ADR-0009](ADR-0009-betrieb-engerer-kreis-open-source.md), [ADR-0019](ADR-0019-veroeffentlichung-repo.md), [ADR-0020](ADR-0020-produktion-docker-dokploy.md)

## Kontext
- Die Produktion zeigt Besuchern ohne Anmeldung nur die Login-Seite. Der Inhaber möchte eine öffentliche Landingpage mit einer Demo, die zeigt, was Eigenhand macht.
- Randbedingungen:
  - Die Produktion enthält echte, verschlüsselte Handschriftproben (ADR-0017). Eine Demo darf daran nichts ändern und nichts speichern.
  - Handschrift ist personenbezogen. Eine öffentliche Demo darf keine echte Schrift einer Person zeigen und keine fremde Schrift entgegennehmen.
  - Die Registrierung bleibt geschlossen (ADR-0009, ADR-0016).
- Vorhanden:
  - Die synthetische Demo-Bibliothek `createDemoLibrary` (`packages/handwriting-engine/src/demo.ts`): deterministisch aus Code erzeugte Druckschrift, keine Daten einer Person, schon heute der Rückfall, wenn ein Profil keine Bibliothek hat [V].
  - Die Engine ist isomorph und läuft im Browser (ADR-0008) [V].
  - `packages/pdf-export` nutzt nur `pdf-lib` und `perfect-freehand`, keine `node:`-Module [V]. Dass `renderInkPdf` im Browser läuft, ist ungetestet [U] und wird zu Beginn geprüft.
- Entscheidungen des Inhabers (2026-11-29): nur „Stufe 1“ (keine Sandbox mit eigenen Konten), Demo-Schrift = die vorhandene Demo-Bibliothek, Download nur als PDF, Kontakt und Impressum per Umgebungsvariable; fehlt ein Wert, entfällt der jeweilige Teil der Seite ohne Warnung. Die Landingpage soll gefunden werden und SEO-optimiert sein.
- Die Web-App ist eine Single-Page-App (nginx hinter Caddy). Was Suchmaschinen zuverlässig lesen sollen, muss als fertiges HTML ausgeliefert werden, nicht erst per JavaScript.

## Entscheidung
**`DEMO_MODE=showcase` zeigt Besuchern ohne Anmeldung unter `/` eine Landingpage mit Live-Demo. Die Demo läuft vollständig im Browser und speichert nichts.**

### Verhalten
- **Ohne Anmeldung, `DEMO_MODE=showcase`:** `/` zeigt die Landingpage statt der Weiterleitung zum Login. Angemeldete Nutzer landen wie bisher in der App. `/login`, `/invitations/<token>`, `/privacy` bleiben unverändert.
- **`DEMO_MODE=off` (Standard):** alles wie heute. Keine Landingpage, kein Demo-Code wird geladen.
- **Landingpage**, Abschnitte:
  1. Kopf mit Zeichen, Wortmarke, „Anmelden“ (→ `/login`).
  2. Einstieg: worum es geht, Knöpfe „Demo ausprobieren“ und, nur wenn konfiguriert, „Zugang anfragen“.
  3. So funktioniert's in drei Schritten (Schrift aufnehmen, Text tippen, als Goodnotes-Datei exportieren).
  4. **Live-Demo** (unten).
  5. Datenschutz und Grundsätze (keine KI, verschlüsselt, nur auf Einladung, löschbar).
  6. Fuß mit Datenschutz, Impressum (wenn konfiguriert), optional Kontakt.
- **Live-Demo:**
  - Textfeld (Standard höchstens 600 Zeichen, `DEMO_MAX_CHARS`), Papier „Blanko / Liniert / Kariert“, Vorschau beim Tippen.
  - Engine im Browser mit `createDemoLibrary` und festem Seed. Eine Seite DIN A5, Text, der nicht passt, wird abgeschnitten und angezeigt („passt nicht mehr auf die Seite“).
  - „Als PDF herunterladen“: PDF wird im Browser mit `renderInkPdf` erzeugt. Kein `.goodnotes` in der Demo.
  - Hinweis: „Die Demo nutzt eine synthetische Beispielschrift, nicht die Handschrift einer Person. Dein Text verlässt deinen Browser nicht.“
  - Kein Recorder, keine Mathe- und Arbeitsblatt-Funktionen (bleiben der App vorbehalten).
  - Engine, Demo-Bibliothek und `pdf-lib` werden erst geladen, wenn die Demo sichtbar wird (Code-Splitting), damit die Seite schnell bleibt.
  - **Rückfall:** Läuft `renderInkPdf` nicht im Browser, kommt ein zustandsloser Endpunkt `POST /api/v1/public/demo-pdf` (Text und Papier rein, PDF raus, nichts gespeichert, Textlänge begrenzt, Rate-Limit je IP). Nur dann.

### Konfiguration (Umgebungsvariablen)
| Variable | Standard | Bedeutung |
|---|---|---|
| `DEMO_MODE` | `off` | `off` oder `showcase`. Andere Werte: Startfehler. |
| `DEMO_MAX_CHARS` | `600` | Höchstlänge des Demo-Textes (100–2000). |
| `LANDING_CONTACT_URL` | leer | `mailto:…` oder `https://…`. Gesetzt: Knopf „Zugang anfragen“ und Kontakt im Fuß. Leer: beides entfällt, die Seite sagt „Ein Zugang ist nur mit Einladung möglich.“ |
| `LANDING_CONTACT_LABEL` | „Zugang anfragen“ | Beschriftung des Knopfes. |
| `LEGAL_IMPRINT_URL` | leer | Link „Impressum“ im Fuß (Landingpage, Login, Datenschutz). Leer: der Link entfällt, keine Warnung. |

- Die Werte gelten für den Web-Container (Auslieferung der Landingpage) und die API (Prüfung, Datenschutzseite). URLs nur `https:` oder `mailto:`, sonst Startfehler.
- `.env.production.example` und `docs/process/deploy.md` erklären die Variablen.

### Auslieferung und SEO
- **Fertiges HTML:** Die Landingpage-Komponente wird beim Bauen des Web-Images zu statischem HTML vorgerendert (React `renderToString`). Beim Start des Web-Containers füllt ein kleines Start-Skript die Laufzeitwerte ein (Domain aus `APP_ORIGIN`/`EIGENHAND_DOMAIN`, Kontakt, Impressum) und lässt nicht gesetzte Teile weg. Die Demo ist eine JavaScript-Insel, die erst bei Sichtbarkeit lädt; ohne JavaScript bleibt die Seite vollständig lesbar.
- **Wer was sieht:** nginx liefert bei `/` die Landingpage, wenn kein Session-Cookie gesetzt ist, sonst die App. Ist ein Cookie abgelaufen, leitet die App wie heute zum Login.
- **Kopfdaten:** `<title>` und `meta description` auf Deutsch, `link rel=canonical` (absolute URL der Domain), Open Graph und Twitter Card mit dem vorhandenen Bild (`assets/brand/og-light.png`), `lang="de"`, strukturierte Daten als JSON-LD (`WebApplication` mit Name, Beschreibung, Sprache, kostenlos/auf Einladung).
- **robots.txt und sitemap.xml** (beim Start erzeugt): `showcase` erlaubt `/` und `/privacy`, sperrt `/api/` und die App-Routen; die Sitemap nennt `/` und `/privacy`. Alle App-Seiten senden `X-Robots-Tag: noindex`. `DEMO_MODE=off`: wie heute privat, `Disallow: /` und `noindex` überall.
- **Inhalt und Struktur:** eine `h1`, sinnvolle `h2`/`h3`, sprechende Linktexte, Alternativtexte, Inhalte zu den Suchbegriffen, die die Seite wirklich bedient (Handschrift, Goodnotes, iPad, Apple Pencil, Arbeitsblätter), ohne Keyword-Stopfen.
- **Tempo:** statisches HTML, Schriften selbst gehostet und vorgeladen, keine externen Skripte, kein Layout-Springen (feste Maße für Vorschau und Bild), Demo-Code erst bei Bedarf. **Abnahme:** Lighthouse (mobil) mindestens 95 in Performance, Barrierefreiheit, Best Practices und SEO.

### Weiteres
- **Datenschutzinfo:** neuer Abschnitt „Demo auf der Startseite“: Eingaben bleiben im Browser, keine Speicherung, kein Logging von Texten, keine Cookies für Besucher, kein Tracking.
- **Marke (ADR-0019):** kein Goodnotes-Logo; Kompatibilität nur sachlich im Text („Export als .goodnotes-Datei“).
- **Sicherheit:** Die Landingpage ist statisch und ohne Formulare an den Server (außer im Rückfall). CSP bleibt wie bisher. Keine externen Schriften oder Skripte.
- **Tests:** Unit-Tests für Konfiguration, Vorrendern und Start-Skript (Teile entfallen ohne Wert), E2E (Chromium + WebKit/iPad): `off` zeigt Login, `showcase` zeigt Landingpage auch ohne JavaScript, Demo rendert, PDF-Download liefert eine gültige PDF, Knopf und Impressum erscheinen nur mit Variable, angemeldete Nutzer sehen die App, `robots.txt`/`sitemap.xml`/Kopfdaten stimmen je Modus, Lighthouse-Lauf im Gate.

## Folgen
- + Öffentliche Vorstellung ohne Risiko für echte Daten: Der Server speichert und verarbeitet für die Demo nichts.
- + Keine Kosten pro Besucher auf dem Server (Rechnen im Browser), kein Missbrauchspotenzial für Speicher oder Worker.
- + Abschaltbar per Variable, Standard bleibt wie heute.
- − Die Demo-Schrift ist eine einfache synthetische Druckschrift und zeigt nicht, wie echt eine aufgenommene Schrift wirkt. Später ersetzbar (z. B. `DEMO_LIBRARY` mit einer eingewilligten Schrift), nicht Teil dieses ADR.
- − Engine und PDF im Browser vergrößern das Bundle der Landingpage. Gemildert durch Laden erst bei Bedarf.
- − Eine öffentliche Seite zieht Bots an. Für den Login gelten die bestehenden Rate-Limits.
- − Vorrendern und Start-Skript machen den Web-Container etwas komplexer (heute reines nginx mit statischen Dateien).
- Umsetzung (nach Freigabe): Platform (Web-Image, Start-Skript, nginx-Regeln, robots/sitemap, Env, Doku, E2E, Lighthouse), Frontend (Landingpage-Komponente, Vorrendern, Demo-Insel), Backend nur für Start-Prüfung und den Rückfall-Endpunkt, Engine-Lead nur falls `renderInkPdf`/Engine im Browser angepasst werden müssen.

## Schnittstelle Frontend ↔ Platform (vom Hypervisor festgelegt, 2026-11-29)
- Das Frontend erzeugt beim `vite build` zusätzlich `apps/web/dist/landing.html`: vollständiges, vorgerendertes Dokument mit allen Kopfdaten und Verweisen auf die gebauten Assets (Demo-Insel als eigener Chunk).
- Laufzeitwerte stehen darin nur als neutrale Platzhalter, nie als Werte:
  - Text: `__LANDING_ORIGIN__` (z. B. `https://eigenhand.example.org`, ohne Schrägstrich am Ende), `__LANDING_CONTACT_URL__`, `__LANDING_CONTACT_LABEL__`, `__LANDING_IMPRINT_URL__`, `__DEMO_MAX_CHARS__`.
  - Blöcke: `<!--LANDING:IF:CONTACT-->…<!--LANDING:ENDIF:CONTACT-->`, `<!--LANDING:IF:NOCONTACT-->…<!--LANDING:ENDIF:NOCONTACT-->`, `<!--LANDING:IF:IMPRINT-->…<!--LANDING:ENDIF:IMPRINT-->`.
- Platform füllt die Platzhalter zur Laufzeit (Weg nach eigener Wahl, z. B. Caddy-`templates` im Gateway oder ein Start-Skript), HTML-escaped alle Werte, lässt nur `https:`/`mailto:` zu (sonst wie „nicht gesetzt“), entfernt Blöcke ohne Wert und liefert `/` ohne Session-Cookie als Landingpage, mit Cookie als App aus; dazu `robots.txt`, `sitemap.xml`, `X-Robots-Tag`.
- Im Vite-Dev-Server (und für E2E auf :5180) rendert die SPA dieselbe Komponente unter `/` für nicht angemeldete Besucher, Werte aus `VITE_DEMO_MODE` usw.

## Ergänzung (2026-11-29, Inhaber): Impressum in der App und Datenschutzseite für Suchmaschinen
- **Öffentliche Konfiguration:** `GET /api/v1/public/config` (ohne Anmeldung, nur nicht geheime Werte, `Cache-Control: public, max-age=300`) liefert `{ demoMode: "off" | "showcase", imprintUrl: string | null, contactUrl: string | null, contactLabel: string }`. Gleiche Prüfregeln wie im Gateway (nur `https:`/`mailto:`, sonst `null`). Die SPA liest daraus zur Laufzeit den Impressum-Link (Login, Datenschutz, Fuß), `VITE_`-Werte bleiben nur Rückfall für die Entwicklung. Schema im Vertrag (`packages/api-contract`), Ausnahme vom Runbook: Der Backend-Lead pflegt diesen einen Vertragseintrag mit, weil er sonst eine eigene Platform-Runde bräuchte.
- **Datenschutzseite vorgerendert:** Wie die Landingpage erzeugt das Frontend beim Build `apps/web/dist/privacy.html` (vollständiges Dokument, eigener `<title>` und `meta description`, `canonical` `__LANDING_ORIGIN__/privacy`, Open Graph, Platzhalter `__LANDING_ORIGIN__`, `__LANDING_IMPRINT_URL__`, Block `<!--LANDING:IF:IMPRINT-->…<!--LANDING:ENDIF:IMPRINT-->`). Das Gateway liefert sie bei `DEMO_MODE=showcase` für `/privacy` ohne Session-Cookie aus, befüllt sie wie die Landingpage; mit Cookie die App. Bei `off` unverändert.
- **Seitentitel in der App:** Jede SPA-Route setzt einen eigenen `document.title` („Anmelden – Eigenhand“ usw.).
