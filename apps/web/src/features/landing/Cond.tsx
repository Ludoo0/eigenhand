export const MARKER_ATTR = "data-landing-marker";

/**
 * Bedingter Bereich: normal wird `show` ausgewertet, im Vorlagenmodus (nur Vorrendern, ADR-0025) kommen Marker
 * um den Inhalt, die das Build-Skript in `<!--LANDING:IF:…-->`-Kommentare umwandelt.
 */
export function Cond({
  name,
  show,
  template,
  children,
}: {
  name: "CONTACT" | "NOCONTACT" | "IMPRINT";
  show: boolean;
  template?: boolean;
  children: React.ReactNode;
}) {
  if (template)
    return (
      <>
        <span hidden {...{ [MARKER_ATTR]: `IF:${name}` }} />
        {children}
        <span hidden {...{ [MARKER_ATTR]: `ENDIF:${name}` }} />
      </>
    );
  return show ? <>{children}</> : null;
}
