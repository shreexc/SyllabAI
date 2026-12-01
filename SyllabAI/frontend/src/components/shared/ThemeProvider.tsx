"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Toaster } from "sonner";

export type Theme = "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("light");

  useEffect(() => {
    const saved = window.localStorage.getItem("syllabai-theme");
    const resolved: Theme = saved === "dark" ? "dark" : "light";
    setThemeState(resolved);
    document.documentElement.dataset.theme = resolved;
  }, []);

  const setTheme = useCallback((nextTheme: Theme) => {
    setThemeState(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem("syllabai-theme", nextTheme);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [setTheme, theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
      <Toaster
        position="top-right"
        theme={theme}
        richColors
        closeButton
        expand
        visibleToasts={4}
        duration={2500}
      />
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    return {
      theme: "light" as Theme,
      setTheme: () => undefined,
      toggleTheme: () => undefined,
    };
  }
  return context;
}
