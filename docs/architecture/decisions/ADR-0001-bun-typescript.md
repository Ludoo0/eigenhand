# ADR-0001 – Bun + TypeScript, getrennte Frontend- und Backend-Apps im Monorepo

> **Status:** Beschlossen · **Datum:** 2026-11-26

## Kontext
Der Projektinhaber möchte durchgängig TypeScript mit Bun, Frontend und Backend getrennt. Kernlogik (Markup, Engine, Papier) soll im Browser (Live-Vorschau) und auf dem Server (Export) laufen.

## Entscheidung
- **Bun** ist Runtime, Paketmanager, Test-Runner (`bun test`) und Workspace-Tool.
- **TypeScript strict** überall.
- Monorepo mit Bun Workspaces: `apps/web`, `apps/api`, `apps/worker` und geteilte `packages/*`.
- Frontend und Backend werden getrennt gebaut und deployt. Die API ist der einzige Kontaktpunkt.

## Folgen
- + Eine Sprache, geteilte Typen und zod-Schemas, isomorphe Engine.
- + Schnelle Tests und Installation.
- − Einige Libs (pdf.js-Server-Rendering, opencv-js) müssen unter Bun verifiziert werden (Phase 0).
- − Die Python-Referenzimplementierungen (goodnotes-codec) werden portiert, nicht genutzt.
