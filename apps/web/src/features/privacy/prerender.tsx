/** Vorrendern der Datenschutzseite (ADR-0025): Body-HTML mit Platzhalter und IMPRINT-Block. Läuft unter Bun und in Tests. */
import { renderToString } from "react-dom/server";
import { markersToComments } from "@/features/landing/prerender";
import type { Lang } from "@/features/landing/texts";
import { PrivacyStaticPage } from "./PrivacyStaticPage";

export function renderPrivacyBody(lang: Lang = "de"): string {
  return markersToComments(
    renderToString(<PrivacyStaticPage lang={lang} template imprintUrl="x" />),
  );
}
