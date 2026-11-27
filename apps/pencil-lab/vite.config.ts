import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// HTTPS ist nötig: getCoalescedEvents() gibt es nur im Secure Context (Recherche 03).
export default defineConfig({
  plugins: [react(), basicSsl()],
  server: { host: true, port: 5173 },
});
