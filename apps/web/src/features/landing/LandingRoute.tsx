import { useEffect, useMemo } from "react";
import { usePublicConfig } from "@/lib/public-config";
import { readLandingConfig } from "./config";
import { LandingPage } from "./LandingPage";
import { makeSampleSheets } from "./samples";
import { type Lang, landingTexts } from "./texts";

/**
 * Landingpage in der SPA (Dev-Server/E2E, abgelaufener Cookie); in Produktion liefert das Gateway `landing.html`.
 * Kontakt und Impressum kommen aus `GET /api/v1/public/config`, `VITE_`-Werte sind nur der Rückfall.
 */
export default function LandingRoute({ lang }: { lang: Lang }): React.JSX.Element {
  const { config } = usePublicConfig();
  // Die Sprache der Startseite hängt an der Adresse, nicht an der Einstellung der App.
  useEffect(() => {
    const before = document.documentElement.lang;
    document.documentElement.lang = lang;
    return () => {
      document.documentElement.lang = before;
    };
  }, [lang]);
  const demoMaxChars = useMemo(() => readLandingConfig().demoMaxChars, []);
  const sheets = useMemo(() => makeSampleSheets(lang), [lang]);
  return (
    <LandingPage
      lang={lang}
      origin={window.location.origin}
      contactUrl={config.contactUrl ?? undefined}
      contactLabel={landingTexts(lang).contact ?? config.contactLabel}
      imprintUrl={config.imprintUrl ?? undefined}
      demoMaxChars={demoMaxChars}
      sheets={sheets}
    />
  );
}
