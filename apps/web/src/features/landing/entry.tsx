/**
 * Einstieg der vorgerenderten Landingpage (`landing.html`): lädt nur Schriften/CSS und mountet die Demo-Insel,
 * sobald `#demo-root` sichtbar wird oder den Fokus bekommt. Kein Router, kein Query-Client.
 */
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope/wght.css";
import "../../styles.css";
import { onceVisible } from "./visibility";

const root = document.getElementById("demo-root");
if (root) {
  onceVisible(root, () => {
    void import("./mount-demo").then((m) => m.mountDemo(root));
  });
}
