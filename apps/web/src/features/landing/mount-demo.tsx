import { createRoot } from "react-dom/client";
import { DemoWidget } from "./DemoWidget";
import { parseMaxChars } from "./demo-logic";

/** Ersetzt den statischen Platzhalter durch die Demo; `demoMaxChars` kommt aus `data-demo-max-chars`. */
export function mountDemo(el: HTMLElement): void {
  const maxChars = parseMaxChars(el.dataset.demoMaxChars);
  createRoot(el).render(<DemoWidget maxChars={maxChars} />);
}
