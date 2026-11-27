# ADR-0002 – React + Vite + Tailwind + shadcn/ui

> **Status:** Beschlossen · **Datum:** 2026-11-26

## Kontext
Die UI soll clean und modern wirken und auf dem iPad (Safari) erstklassig laufen. Gebraucht werden Canvas/SVG-Editoren und viele Standardkomponenten (Dialoge, Menüs, Formulare).

## Entscheidung
- **React 19 + Vite** (gebaut mit Bun) als SPA bzw. installierbare PWA.
- **Tailwind CSS v4** mit Design-Tokens als CSS-Variablen und **shadcn/ui** (Radix-basiert, Code liegt im Repo).
- **TanStack Router** (typisierte Routen) und **TanStack Query** (Server-State), **Zustand** für den Editor-State.
- Icons: **lucide-react**. Animationen sparsam über CSS bzw. `motion`.

## Folgen
- + Großes Ökosystem, barrierearme Primitives, volle Kontrolle über das Design ([Spec 01](../../specs/01-ux-ui.md)).
- + Kein SSR nötig, die App ist nach dem Login vollständig clientseitig.
- − SEO irrelevant, Landingpage ggf. separat statisch.
