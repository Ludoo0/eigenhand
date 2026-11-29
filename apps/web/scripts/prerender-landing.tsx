/**
 * Gibt vorgerendertes Body-HTML auf stdout aus (aufgerufen vom Vite-Plugin, läuft unter Bun).
 * Argument: `landing` (Standard) oder `privacy`.
 */
import { renderLandingBody } from "../src/features/landing/prerender";
import { renderPrivacyBody } from "../src/features/privacy/prerender";

const which = process.argv[2] ?? "landing";
process.stdout.write(which === "privacy" ? renderPrivacyBody() : renderLandingBody());
