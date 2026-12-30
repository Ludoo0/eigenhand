/** Beispielseiten der Landingpage: Engine + Demo-Bibliothek, fester Seed (ADR-0025). */

import type { SampleSheets } from "./DemoPlaceholder";
import { DEMO_PEN, type DemoPaperId, paperSpec, renderDemo } from "./demo-logic";
import { SheetSvg } from "./SheetSvg";
import { type Lang, landingTexts } from "./texts";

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

export function makeSampleSheets(lang: Lang): SampleSheets {
  const t = landingTexts(lang);
  return {
    hero: sheet(t.heroSample, "lined", t.heroSampleLabel),
    demo: sheet(t.demoSample, "lined", t.demoSampleLabel),
  };
}
