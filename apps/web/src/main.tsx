import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/manrope/wght.css";
import "./styles.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { lang } from "@/i18n";
import { queryClient } from "@/lib/query";
import { router } from "@/router";
import { applyTheme, useUiStore } from "@/stores/ui";

document.documentElement.lang = lang;
applyTheme(useUiStore.getState().theme);

const container = document.getElementById("root");
if (!container) throw new Error("#root fehlt");

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
