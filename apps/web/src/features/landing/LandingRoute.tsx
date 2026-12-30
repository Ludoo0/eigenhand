import { useEffect, useMemo } from "react";
import { usePublicConfig } from "@/lib/public-config";
import { readLandingConfig } from "./config";
import { LandingPage } from "./LandingPage";
import { makeSampleSheets } from "./samples";

/**
 * Landingpage in der SPA (Dev-Server/E2E, abgelaufener Cookie); in Produktion liefert das Gateway `landing.html`.
 * Kontakt und Impressum kommen aus `GET /api/v1/public/config`, `VITE_`-Werte sind nur der Rückfall.
 */
export default function LandingRoute(): React.JSX.Element {
  const { config } = usePublicConfig();
  // Die Startseite gibt es nur auf Deutsch, auch wenn die App englisch eingestellt ist.
  useEffect(() => {
    const before = document.documentElement.lang;
    document.documentElement.lang = "de";
    return () => {
      document.documentElement.lang = before;
    };
  }, []);
  const demoMaxChars = useMemo(() => readLandingConfig().demoMaxChars, []);
  const sheets = useMemo(() => makeSampleSheets(), []);
  return (
    <LandingPage
      origin={window.location.origin}
      contactUrl={config.contactUrl ?? undefined}
      contactLabel={config.contactLabel}
      imprintUrl={config.imprintUrl ?? undefined}
      demoMaxChars={demoMaxChars}
      sheets={sheets}
    />
  );
}
