import { createRoot } from "react-dom/client";
import { DemoWidget } from "./DemoWidget";
import { parseMaxChars } from "./demo-logic";
import { parseLang } from "./texts";

/** Ersetzt den statischen Platzhalter durch die Demo; `demoMaxChars` kommt aus `data-demo-max-chars`, die Sprache aus `data-lang`. */
export function mountDemo(el: HTMLElement): void {
  const maxChars = parseMaxChars(el.dataset.demoMaxChars);
  createRoot(el).render(<DemoWidget lang={parseLang(el.dataset.lang)} maxChars={maxChars} />);
}
