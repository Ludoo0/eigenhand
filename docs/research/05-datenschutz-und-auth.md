# Recherche 05 – Datenschutz (DSGVO) & Authentifizierung

> **Status:** Abgeschlossen (Recherche, keine Rechtsberatung) · **Stand:** 2026-11-26 · **Verwandt:** [Spec 09 Konten & Datenschutz](../specs/09-konten-und-datenschutz.md), [Spec 10 Nichtfunktional](../specs/10-nichtfunktional.md)

Legende: **[V]** geprüft · **[U]** unsicher, juristisch prüfen.

## Fazit
- Handschrift-Strichdaten (mit Druck und Timing) sind **personenbezogen und hochsensibel**, weil man mit ihnen Schrift fälschen kann. Sie werden geschützt, als wären sie Art.-9-Daten.
- Das einfachste Modell ist ein **Elternkonto als Vertragspartner**. Kinder sind nur Profile ohne eigenen Login.
- Alles läuft self-hosted in der EU. **Keine Drittanbieter** bekommen Handschriftdaten, es gibt keine KI- oder Cloud-APIs ([ADR-0004](../architecture/decisions/ADR-0004-keine-ki.md)).
- Login über **Passkeys** mit E-Mail-Magic-Link als Fallback (better-auth, self-hosted).

## 1. DSGVO / Minderjährige (Deutschland)
- **Biometrie?** Biometrisch werden Daten erst durch eine „spezifische technische Verarbeitung“ *zur eindeutigen Identifizierung* (Art. 4 Nr. 14). Reine Stil-Synthese verfolgt keinen Identifizierungszweck, ist also wohl kein Art.-9-Datum. Dynamische Handschrift ist aber ein anerkanntes biometrisches Merkmal. **[U]** → höchstes Schutzniveau.
- **Einwilligung von Kindern (Art. 8):** In DE gilt die Grenze **16 Jahre** **[V aus Normkenntnis, aktuellen Stand prüfen]**. Darunter willigen die Eltern ein. Lösung: Das Elternkonto willigt pro Kinderprofil ein, die Einwilligung wird protokolliert.
- **DSFA (Art. 35)** wird empfohlen: Es geht um Minderjährige, neue Technologie und Fälschungspotenzial. Ohne KI und ohne Drittlandtransfer ist das Risiko deutlich kleiner als in der ursprünglichen Planung.
- **Datenminimierung:**
  - Nur die Proben, die man für die Glyphen braucht.
  - Keine Klarnamen-Pflicht für Profile (Anzeigename frei wählbar).
  - Kein Tracking.
- **Betroffenenrechte:**
  - Löschung (Art. 17) inkl. Backups mit definierter Frist.
  - Export (Art. 20) als InkML/JSON plus erzeugte Dokumente.
  - Widerruf der Einwilligung → Proben und abgeleitete Glyphenbibliothek löschen.
- **Speicherung:**
  - EU-Hosting, Verschlüsselung at rest.
  - Kein Zugriff durch andere Konten, Audit-Log.
  - Löschung inaktiver Konten (z. B. nach 12 Monaten mit Vorwarnung).
- **TDDDG:** nur technisch notwendige Cookies (Session). Keine Analytics ohne Einwilligung.
- **Missbrauch (Fälschung):**
  - Proben nur live im Recorder, kein Bild-Upload fremder Schrift.
  - Keine Unterschriften-Funktion.
  - Die AGB untersagen das Nachahmen fremder Handschrift.

## 2. Authentifizierung

| Option | Vorteile | Nachteile |
|---|---|---|
| **better-auth** (TS, self-hosted) mit Passkey- und Magic-Link-Plugin | Passt nativ zu Bun/Hono/Drizzle, keine Drittanbieter, Passkeys mit Face/Touch ID auf dem iPad | Selbst verantwortlich für Sicherheit, Updates einspielen |
| Self-hosted IdP (Keycloak, Zitadel, Authentik) | Ausgereift | Eigener Dienst, mehr Betrieb |
| OAuth Apple/Google | Schnell | US-Anbieter, für Kinderkonten ungeeignet |
| Managed (Auth0 EU, Supabase EU) | Wenig Aufwand | AVV, Abhängigkeit |

**Entscheidung:** better-auth mit Passkeys und Magic Link, E-Mail-Versand über einen EU-SMTP-Dienst bzw. eigenes SMTP. Rollen siehe [Spec 09](../specs/09-konten-und-datenschutz.md).

## Quellen
- Biometrische Daten Art. 4 Nr. 14 (Kommentar): https://www.thomashelbing.com/en/wissen/dsgvo-hub/begriffe-und-definitionen/1.2.14-biometrische-daten
- dr-datenschutz zu biometrischen Daten: https://www.dr-datenschutz.de/biometrische-daten-einsatzfaelle-risiken-und-datenschutz/
- DSGVO-Text (Art. 8, 9, 35): https://eur-lex.europa.eu/eli/reg/2016/679/oj
- better-auth: https://www.better-auth.com/
- W3C InkML (Exportformat): https://www.w3.org/TR/InkML/
