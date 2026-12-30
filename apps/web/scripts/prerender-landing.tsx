/**
 * Gibt vorgerendertes Body-HTML auf stdout aus (aufgerufen vom Vite-Plugin, läuft unter Bun).
 * Argumente: Seite `landing` (Standard) oder `privacy`, Sprache `de` (Standard) oder `en`.
 */
import { renderLandingBody } from "../src/features/landing/prerender";
import { renderPrivacyBody } from "../src/features/privacy/prerender";

const which = process.argv[2] ?? "landing";
const lang = process.argv[3] === "en" ? "en" : "de";
process.stdout.write(which === "privacy" ? renderPrivacyBody(lang) : renderLandingBody(lang));
