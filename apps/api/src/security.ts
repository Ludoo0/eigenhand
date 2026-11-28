import { secureHeaders } from "hono/secure-headers";

/**
 * Content-Security-Policy der Web-App (Vite-Build, ausgeliefert von Caddy/Vite). Die API setzt sie nicht
 * selbst auf JSON-Antworten (dort gilt `API_CSP`); Caddy übernimmt diese Konstante.
 * `style-src 'unsafe-inline'` ist nötig, weil React/Tailwind/shadcn Inline-Styles setzen
 * (Skripte bleiben strikt `'self'`). `blob:` für Canvas-/PDF-Vorschau und Downloads.
 */
export const WEB_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Die API liefert nur JSON/Binärdaten: nichts darf geladen oder eingebettet werden. */
export const API_CSP =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/** Sicherheits-Header für alle API-Antworten (Hono `secure-headers`, REQ-API-042 / NFR). */
export const securityHeaders = () =>
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"],
    },
    strictTransportSecurity: "max-age=31536000; includeSubDomains",
    xContentTypeOptions: "nosniff",
    xFrameOptions: "DENY",
    referrerPolicy: "no-referrer",
    crossOriginResourcePolicy: "same-origin",
    crossOriginOpenerPolicy: "same-origin",
    permissionsPolicy: {
      camera: ["self"],
      microphone: [],
      geolocation: [],
      payment: [],
    },
  });
