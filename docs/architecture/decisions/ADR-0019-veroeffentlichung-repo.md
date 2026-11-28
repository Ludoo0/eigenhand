# ADR-0019 – Veröffentlichung des Repositorys (Goodnotes-AGB, Marke)

> **Status:** Beschlossen (Bewertung durch den Hypervisor, vom Inhaber beauftragt; keine Rechtsberatung) · **Datum:** 2026-11-28 · **Verwandt:** [ADR-0009](ADR-0009-betrieb-engerer-kreis-open-source.md), [Recherche 01 §6](../../research/01-goodnotes-dateiformat.md)

## Kontext
ADR-0009 verlangt, vor einer Veröffentlichung das Risiko eines öffentlichen `.goodnotes`-Writers einmal zu bewerten. Die Goodnotes-AGB verbieten Reverse Engineering der „Goodnotes Services“. Das Repo kommt zunächst als **privates** GitHub-Repo, später eventuell öffentlich.

## Bewertung
**Was wir getan haben:**
- Wir haben **eigene Exporte** aus Goodnotes 7.1.36 analysiert (`packages/goodnotes/scripts/dump.ts`) und öffentliche Doku von MIT-Projekten gelesen (goodnotes-codec, parser-for-goodnotes, natural-ink).
- Wir haben die App weder dekompiliert noch disassembliert. Wir haben auch keine Feldnamen aus dem WASM-Kern der Web-App gezogen.
- Kein Code aus diesen Projekten oder von Goodnotes ist übernommen. Der Writer ist eine eigene TypeScript-Implementierung.

**AGB:**
- Die General Terms (Abschnitt 3.4) verbieten „decompile, decode, reverse engineer, disassemble … the Goodnotes Services“. **[V]** ([AGB](https://goodnotes.com/terms-and-conditions))
- Ob es unter „Services“ fällt, die eigenen Dateien eines Nutzers zu lesen, ist offen. Gemeint sind vor allem App und Cloud. **[U]**

**Urheberrecht (EU/DE):**
- Dateiformate und Funktionalität eines Programms sind nicht urheberrechtlich geschützt (EuGH C-406/10 *SAS Institute*, 2. Mai 2012). **[V]** ([LTO](https://www.lto.de/recht/nachrichten/n/urheberrechtsfaehigkeit-von-computerprogrammen))
- Das Beobachten, Untersuchen und Testen eines Programms (§ 69d Abs. 3 UrhG) und die Dekompilierung zur Interoperabilität (§ 69e UrhG) lassen sich vertraglich nicht ausschließen. Widersprechende Vertragsklauseln sind nichtig (§ 69g Abs. 2 UrhG). **[V]** ([§ 69g](https://www.gesetze-im-internet.de/urhg/__69g.html), [§ 69e](https://www.gesetze-im-internet.de/urhg/__69e.html))
- Ziel des Projekts ist Interoperabilität: Eigene Handschrift soll in ein Format für Goodnotes gelangen.

**Marke:**
- „Goodnotes“ ist eine Marke. Erlaubt ist eine beschreibende Nennung, um die Kompatibilität anzugeben, solange sie den anständigen Gepflogenheiten entspricht (§ 23 MarkenG, Art. 14 UMV). Das heißt: keine Logos und kein Anschein einer Verbindung. **[T]**
- Der Repo-Name `goodnotes-generator` führt die Marke im Namen. Bei einem öffentlichen Repo ist das der deutlichste Angriffspunkt. **[T]**

**Inhalte von Goodnotes:**
- Im Repo liegen keine Goodnotes-Exporte, -Vorlagen oder -Papiere. Das Papier erzeugen wir selbst, und `fixtures/private/` ist in `.gitignore`.
- Das eingebettete Vorschaubild ist ein schlichtes weißes JPEG ohne Metadaten und hat keine Schöpfungshöhe.

**Praxis:**
- Vergleichbare MIT-Projekte mit Writer sind öffentlich auf GitHub. Von Takedowns gegen sie ist uns nichts bekannt. **[U]**
- Das realistische Worst Case ist eine DMCA- oder Markenbeschwerde mit Sperrung des Repos, kein Schadensersatz für ein nicht-kommerzielles Projekt. **[T]**

**Ergebnis:**
- **Privates Repo:** kein relevantes Risiko, weil nichts veröffentlicht wird.
- **Öffentliches Repo:** geringes Risiko, wenn die Bedingungen unten eingehalten werden.

## Entscheidung
- Das Repo wird jetzt **privat** auf GitHub angelegt.
- **Bedingungen für eine spätere Veröffentlichung:**
  1. Der README-Hinweis „inoffiziell, nicht mit Goodnotes Ltd. verbunden“ und der `NOTICE` bleiben. Keine Logos und keine Screenshots der Goodnotes-Oberfläche.
  2. Repo und Projekt werden vorher in einen **neutralen Namen** umbenannt. „Goodnotes“ steht dann nur noch beschreibend in der README, etwa „Export für Goodnotes“. GitHub leitet alte URLs weiter.
  3. Keine Goodnotes-Exporte, -Vorlagen oder Golden Files im Repo, auch nicht in der Historie. Geprüft am 2026-11-28.
  4. Das Format wird nur aus eigenen Exporten und veröffentlichter Community-Doku erschlossen. Keine Dekompilierung von App oder WASM.
  5. Kein kommerzielles Angebot. Bei einer Beschwerde von Goodnotes wird das Repo auf privat gestellt und neu bewertet.

- **Umgesetzt am 2026-11-28 (Punkt 2):**
  - Das Projekt heißt jetzt **Eigenhand**. Repo `eigenhand`, App-Titel, Passkey-Name, Mails, Datenexport und der PDF-Producer `eigenhand` sind umgestellt.
  - Das interne Kürzel `@gng/*` für Pakete, DB und Container bleibt, es ist nach außen nicht sichtbar.

## Folgen
- + Alle Bedingungen sind erfüllt.
- − Ein Restrisiko (AGB-Auslegung, Markenbeschwerde) bleibt. Das ist keine Rechtsberatung. Für ein kommerzielles Angebot bräuchte es eine anwaltliche Prüfung.
