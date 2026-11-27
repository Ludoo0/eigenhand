/**
 * Papiervorlagen (Spec 05). Aufteilung:
 * - `./geometry.ts`: Geometrie, Farb-Konstanten (ohne pdf-lib, auch über `@gng/paper/geometry` nutzbar)
 * - `./pdf.ts`: Vektor-PDF (Seitenhintergrund) mit pdf-lib
 * Dieser Einstieg re-exportiert alles, bestehende Importe aus `@gng/paper` bleiben gültig.
 */
export * from "./geometry.ts";
export * from "./pdf.ts";
