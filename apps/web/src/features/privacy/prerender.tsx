/** Vorrendern der Datenschutzseite (ADR-0025): Body-HTML mit Platzhalter und IMPRINT-Block. Läuft unter Bun und in Tests. */
import { renderToString } from "react-dom/server";
import { markersToComments } from "@/features/landing/prerender";
import { PrivacyStaticPage } from "./PrivacyStaticPage";

export function renderPrivacyBody(): string {
  return markersToComments(renderToString(<PrivacyStaticPage template imprintUrl="x" />));
}
