import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { landingPrerender } from "./scripts/landing-plugin.ts";

// HTTPS ist nötig: getCoalescedEvents() gibt es nur im Secure Context.
export default defineConfig({
  plugins: [react(), tailwindcss(), basicSsl(), landingPrerender()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  // MathJax liest seine Version sonst per `eval("require")` aus der package.json (nur in Node möglich).
  define: { PACKAGE_VERSION: JSON.stringify("3.2.1") },
  // MathJax (CJS) wird von der Engine per dynamischem Import geladen. Der Dev-Server findet diese Tiefenimporte
  // nicht von selbst (Paket liegt außerhalb des Web-Roots); darum werden sie hier vorgebündelt.
  optimizeDeps: {
    include: [
      "adaptors/liteAdaptor.js",
      "handlers/html.js",
      "input/tex.js",
      "mathjax.js",
      "output/svg.js",
      "input/tex/base/BaseConfiguration.js",
      "input/tex/ams/AmsConfiguration.js",
      "input/tex/gensymb/GensymbConfiguration.js",
    ].map((m) => `@gng/handwriting-engine > mathjax-full/js/${m}`),
  },
  // Weitere HTML-Einstiege: vorgerenderte Start- und Datenschutzseite, deutsch und englisch (ADR-0025, ADR-0027).
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        landing: fileURLToPath(new URL("./landing.html", import.meta.url)),
        "landing-en": fileURLToPath(new URL("./landing-en.html", import.meta.url)),
        privacy: fileURLToPath(new URL("./privacy.html", import.meta.url)),
        "privacy-en": fileURLToPath(new URL("./privacy-en.html", import.meta.url)),
      },
    },
  },
  server: {
    host: true,
    port: Number(process.env.VITE_PORT ?? 5173),
    strictPort: true,
    // API, dazu MCP-Endpunkt und OAuth-Metadaten (ADR-0026)
    proxy: Object.fromEntries(
      ["/api", "^/mcp$", "/.well-known/oauth-"].map((path) => [
        path,
        {
          target: process.env.API_TARGET ?? "http://localhost:3000",
          changeOrigin: true,
          // echte Client-IP für das Rate Limit der API
          xfwd: true,
        },
      ]),
    ),
  },
});
