/** Beispielseiten der Landingpage: Engine + Demo-Bibliothek, fester Seed (ADR-0025). */

import type { SampleSheets } from "./DemoPlaceholder";
import { DEMO_PEN, type DemoPaperId, paperSpec, renderDemo } from "./demo-logic";
import { SheetSvg } from "./SheetSvg";

export const HERO_TEXT =
  "Einkauf für Samstag:\n\nÄpfel und Birnen\n\nBrot vom Bäcker\n\nGeschenk für Oma\n\nMathe: 12 + 7 = 19";
export const DEMO_SAMPLE_TEXT =
  "Liebe Oma,\ndanke für das schöne Geschenk!\nBis Sonntag, deine Lena";

function sheet(text: string, paper: DemoPaperId, label: string): React.JSX.Element {
  const r = renderDemo(text, paper);
  return (
    <SheetSvg
      page={r.page}
      paper={paperSpec(paper)}
      penColor={DEMO_PEN.color}
      penWidthMm={DEMO_PEN.widthMm}
      label={label}
    />
  );
}

export function makeSampleSheets(): SampleSheets {
  return {
    hero: sheet(HERO_TEXT, "lined", "Beispielseite: Einkaufszettel in synthetischer Handschrift"),
    demo: sheet(
      DEMO_SAMPLE_TEXT,
      "lined",
      "Beispielseite: Brief an Oma in synthetischer Handschrift",
    ),
  };
}
