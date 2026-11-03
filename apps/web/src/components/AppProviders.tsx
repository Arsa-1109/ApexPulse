"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { FluidIslandNav } from "@/components/FluidIslandNav";
import { ApexAiDrawer } from "@/components/ApexAiDrawer";
import { StrategyCrudDrawer } from "@/components/StrategyCrudDrawer";
import type { RaceStrategyCreatePayload } from "@/lib/api";

/* ------------------------------------------------------------------ */
/* Theme (System / Dark / Light) — persisted under `apexpulse-theme`    */
/* ------------------------------------------------------------------ */
export type ThemeChoice = "system" | "dark" | "light";
export type ResolvedTheme = "dark" | "light";

const THEME_KEY = "apexpulse-theme";

interface ThemeContextValue {
  theme: ThemeChoice;
  resolvedTheme: ResolvedTheme;
  setTheme: (next: ThemeChoice) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readStoredTheme(): ThemeChoice {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    return raw === "dark" || raw === "light" ? raw : "system";
  } catch {
    return "system";
  }
}

/* ------------------------------------------------------------------ */
/* Under the Hood (evaluator mode) — OFF by default                     */
/* ------------------------------------------------------------------ */
interface UnderTheHoodValue {
  underTheHood: boolean;
  setUnderTheHood: (next: boolean) => void;
}

const UnderTheHoodContext = createContext<UnderTheHoodValue | null>(null);

/* ------------------------------------------------------------------ */
/* Drawers + active page context (grounds ApexAI on the current page)   */
/* ------------------------------------------------------------------ */
export interface PageContextPayload {
  route: string;
  label: string;
  /** Plain-JSON summary of the active view; sent to ApexAI as grounding. */
  summary: Record<string, unknown>;
  /** One-click prompt chips relevant to this page. */
  chips: string[];
}

export interface StrategyDraft extends Partial<RaceStrategyCreatePayload> {
  defaultTab?: "strategies" | "bookmarks";
  bookmarkCorner?: string;
  bookmarkDriver1?: string;
  bookmarkDriver2?: string;
  bookmarkSession?: string;
  bookmarkNotes?: string;
}

interface AppUiValue {
  aiOpen: boolean;
  crudOpen: boolean;
  aiPrompt: { text: string; nonce: number } | null;
  crudDraft: StrategyDraft | null;
  pageContext: PageContextPayload | null;
  openAi: (prompt?: string) => void;
  closeAi: () => void;
  openCrud: (draft?: StrategyDraft) => void;
  closeCrud: () => void;
  setPageContext: (ctx: PageContextPayload | null) => void;
}

const AppUiContext = createContext<AppUiValue | null>(null);

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within <AppProviders>");
  return ctx;
}

export function useUnderTheHood(): UnderTheHoodValue {
  const ctx = useContext(UnderTheHoodContext);
  if (!ctx) throw new Error("useUnderTheHood must be used within <AppProviders>");
  return ctx;
}

export function useAppUi(): AppUiValue {
  const ctx = useContext(AppUiContext);
  if (!ctx) throw new Error("useAppUi must be used within <AppProviders>");
  return ctx;
}

/** Registers the active page's grounding context for the ApexAI drawer. */
export function useRegisterPageContext(payload: PageContextPayload): void {
  const { setPageContext } = useAppUi();
  const serialized = JSON.stringify(payload);

  useEffect(() => {
    setPageContext(JSON.parse(serialized) as PageContextPayload);
  }, [serialized, setPageContext]);

  useEffect(() => {
    return () => setPageContext(null);
  }, [setPageContext]);
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeChoice>("system");
  const [systemDark, setSystemDark] = useState(true);
  const [underTheHood, setUnderTheHood] = useState(false);

  const [aiOpen, setAiOpen] = useState(false);
  const [crudOpen, setCrudOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState<{ text: string; nonce: number } | null>(null);
  const [crudDraft, setCrudDraft] = useState<StrategyDraft | null>(null);
  const [pageContext, setPageContext] = useState<PageContextPayload | null>(null);

  // Hydrate the stored theme and follow OS changes / other tabs.
  useEffect(() => {
    setThemeState(readStoredTheme());

    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemDark(mql.matches);
    const onMedia = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_KEY || e.key === null) {
        const next = readStoredTheme();
        setThemeState(next);
        applyThemeAttribute(next);
      }
    };
    mql.addEventListener("change", onMedia);
    window.addEventListener("storage", onStorage);
    return () => {
      mql.removeEventListener("change", onMedia);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const setTheme = useCallback((next: ThemeChoice) => {
    setThemeState(next);
    applyThemeAttribute(next);
    try {
      if (next === "system") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {
      // Storage blocked: the theme still applies for this session.
    }
  }, []);

  const resolvedTheme: ResolvedTheme =
    theme === "system" ? (systemDark ? "dark" : "light") : theme;

  const themeValue = useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, setTheme }),
    [theme, resolvedTheme, setTheme]
  );

  const hoodValue = useMemo<UnderTheHoodValue>(
    () => ({ underTheHood, setUnderTheHood }),
    [underTheHood]
  );

  const openAi = useCallback((prompt?: string) => {
    if (prompt) setAiPrompt({ text: prompt, nonce: Date.now() });
    setCrudOpen(false);
    setAiOpen(true);
  }, []);
  const closeAi = useCallback(() => setAiOpen(false), []);
  const openCrud = useCallback((draft?: StrategyDraft) => {
    setCrudDraft(draft ?? null);
    setAiOpen(false);
    setCrudOpen(true);
  }, []);
  const closeCrud = useCallback(() => setCrudOpen(false), []);

  const uiValue = useMemo<AppUiValue>(
    () => ({
      aiOpen,
      crudOpen,
      aiPrompt,
      crudDraft,
      pageContext,
      openAi,
      closeAi,
      openCrud,
      closeCrud,
      setPageContext,
    }),
    [aiOpen, crudOpen, aiPrompt, crudDraft, pageContext, openAi, closeAi, openCrud, closeCrud]
  );

  return (
    <ThemeContext.Provider value={themeValue}>
      <UnderTheHoodContext.Provider value={hoodValue}>
        <AppUiContext.Provider value={uiValue}>
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-tour focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-white"
          >
            Skip to main content
          </a>
          <FluidIslandNav />
          <main id="main-content" className="relative min-h-[100dvh] pt-24">
            {children}
          </main>
          <ApexAiDrawer />
          <StrategyCrudDrawer />
        </AppUiContext.Provider>
      </UnderTheHoodContext.Provider>
    </ThemeContext.Provider>
  );
}

function applyThemeAttribute(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
}
