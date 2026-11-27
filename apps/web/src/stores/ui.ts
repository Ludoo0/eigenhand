import { create } from "zustand";

export type Theme = "system" | "light" | "dark";

const STORAGE_KEY = "gng.theme";

function readTheme(): Theme {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {
    // localStorage nicht verfügbar (privater Modus o. Ä.)
  }
  return "system";
}

/** Setzt data-theme am html-Element; "system" entfernt das Attribut (prefers-color-scheme gilt). */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}

interface UiState {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

export const useUiStore = create<UiState>((set) => ({
  theme: readTheme(),
  setTheme: (theme) => {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignorieren
    }
    applyTheme(theme);
    set({ theme });
  },
}));
