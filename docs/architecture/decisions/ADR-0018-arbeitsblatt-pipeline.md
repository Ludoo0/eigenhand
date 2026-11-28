# ADR-0018 – Arbeitsblatt-Pipeline: Analyse im Worker, Sandbox, Verschlüsselung

> **Status:** Beschlossen (Hypervisor auf Basis des Spikes vom 2026-11-28, Entscheidungen des Inhabers zur Verschlüsselung und zu den SOLL-Punkten) · **Datum:** 2026-11-28 · **Verwandt:** [ADR-0017](ADR-0017-crypto-shredding-aufbewahrung.md), [Spec 05 §4–7](../../specs/05-seiten-und-arbeitsblaetter.md), [Spec 10 REQ-NFR-014/022](../../specs/10-nichtfunktional.md)

## Kontext
Phase 3 importiert Arbeitsblätter als PDF oder Foto, schlägt Felder vor, entzerrt Fotos und exportiert auf das Original-Blatt. Spec 05 ließ offen, ob opencv.js unter Bun stabil läuft oder ob die Analyse im Browser stattfinden muss.

Der Spike (`packages/worksheet/spike/`) hat das unter Bun 1.4.4 auf Windows und Linux (`oven/bun:1.4.4-slim`) gemessen:
- **pdfjs-dist 6.5.438 (Legacy-Build):** Die Operatorliste kommt ohne Canvas aus, sie braucht ~15 ms pro Seite. Die Rasterung mit 300 dpi über `@napi-rs/canvas` dauert 13–100 ms.
- **@techstark/opencv-js 5.0.0-release.1:** Die WASM-Initialisierung braucht 0,5–0,7 s pro Prozess. Die Kette auf A4 mit 300 dpi (Binarisierung, Opening, Konturen, warpPerspective) liegt bei ~0,85 s Median. Mit `.delete()` bleibt der Speicher stabil bei ~250 MB RSS.
- **sharp 0.35.5:** JPEG, PNG und WebP gehen, ebenso EXIF-Rotation und das Entfernen der Metadaten. **HEIC geht nicht**: Die mitgelieferte libheif kann nur AVIF.
- **Gesamtzeit pro Seite:** Vektor-PDF ~0,2 s, Scan-PDF ~1 s, Foto mit 12 MP ~1,1 s (max. 1,17 s). Ziel war < 4 s.

## Entscheidung
- **Analyse, Rasterung und Entzerrung laufen im Worker** (`packages/worksheet`, reine Funktionen auf Bytes). Der Browser zeigt nur die Seitenbilder (WebP vom Server) und korrigiert Ecken und Felder. Im Web gibt es weder pdfjs noch opencv. Der Grund: Auf dem iPad 9 wären 13 MB opencv.js und Mats von ~250 MB zu langsam und riskant für die Speichergrenzen von Safari.
- **Worker:**
  - opencv wird einmal pro Prozess initialisiert und warm gehalten.
  - Höchstens 1–2 parallele Worksheet-Jobs.
  - 60 s Timeout pro Seite.
- **Sandbox (REQ-NFR-022):**
  - Jeder Upload landet zuerst unter `worksheets/<accountId>/<worksheetId>/quarantine/`.
  - Die API prüft nur Größe und Magic Bytes und parst nichts.
  - Geparst wird ausschließlich im Worker. Im Docker-Betrieb läuft dafür ein eigener Container `worksheet-worker`: ohne Netz außer Postgres und MinIO, mit cgroup-Limits, ohne Root, read-only.
  - PDFs werden normalisiert. JavaScript, Formulare und Anhänge fallen weg.
- **HEIC:**
  - Der Server lehnt HEIC/HEIF per Magic Bytes mit 415 und eigenem Fehlercode ab.
  - Der Browser wandelt HEIC vor dem Upload in JPEG um (`createImageBitmap` → Canvas → JPEG; auf iOS liefert die Kamera mit `accept` meist schon JPEG). [T] Ob das in Safari klappt, prüft der iPad-Test.
  - Ein HEIC-Decoder im Worker (WASM, LGPL/Patente) wäre ein eigener ADR.
- **Verschlüsselung (Entscheidung des Inhabers):** Original, Quarantäne, normalisiertes PDF und Seitenbilder liegen mit dem Datenschlüssel des Kontos verschlüsselt in MinIO (`sealObject`, AAD `obj:<storageKey>`, ADR-0017). Seitenbilder werden beim Abruf entschlüsselt. `crypto:migrate` und `plaintextRows` berücksichtigen `worksheets/`.
- **Versionen** von pdfjs-dist, opencv-js und `@napi-rs/canvas` sind exakt gepinnt. Die Struktur von `constructPath` hat sich in pdfjs 5/6 geändert, Tests sichern sie ab.

## Folgen
- + Eine Implementierung für alle Clients, gut testbar unter Bun, gemessen weit unter dem Zeitziel.
- + Fremde Dateien werden nie im API-Prozess geparst.
- − Ein Worker mit opencv belegt ~350–510 MB RSS, die Parallelität ist begrenzt.
- − HEIC hängt am Browser. Schlägt die Umwandlung fehl, sieht man eine Meldung statt des Imports.
- − opencv-js ist eine Vorabversion (`5.0.0-release.1`) und ein großes Bundle. Es ist gepinnt, ein Update braucht Regressionstests.
