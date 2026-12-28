# ADR-0004 – Keine KI-Anbindung

> **Status:** Beschlossen · **Datum:** 2026-11-26 · **Ersetzt:** ursprüngliche Idee „Antworten per Claude erzeugen“ ([Archiv](../../archive/ki-anbindung.md)) · **Ergänzt durch:** [ADR-0026](ADR-0026-mcp-server.md) (MCP-Server erlaubt)

## Kontext
Ursprünglich sollten Antworten per Claude-API erzeugt und Arbeitsblätter per Vision analysiert werden. Dagegen sprachen:
- Anthropics Usage Policy: KI-gestützte Arbeiten ohne Kennzeichnung einreichen; Auflagen für Produkte mit Minderjährigen.
- Fehlendes EU-Processing.
- Kennzeichnungspflichten nach dem AI Act.
- Kosten und Komplexität.

## Entscheidung
- Die App erzeugt **keine Inhalte**. Der Nutzer **tippt oder fügt Text ein**, die App setzt ihn nur in seine eigene Handschrift um.
- Es gibt keine LLM-, Vision- oder Cloud-KI-Aufrufe.
- Antwortfelder auf Arbeitsblättern werden per klassischer Bild- und PDF-Analyse **vorgeschlagen** und vom Nutzer bestätigt ([Recherche 04](../../research/04-arbeitsblaetter.md)).

## Folgen
- + Einfacher, günstiger, datensparsam. Keine Drittlandtransfers.
- + Die Verantwortung für den Inhalt liegt beim Nutzer.
- − Kein automatisches Zuordnen von Aufgaben zu Feldern, das macht der Nutzer.
- Eine künftige optionale Erkennung wäre ein neuer ADR.
