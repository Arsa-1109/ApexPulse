"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import { FluidIslandNav } from "@/components/FluidIslandNav";
import type { RaceStrategyCreatePayload } from "@/lib/api";

const ApexAiDrawer = dynamic(
  () => import("@/components/ApexAiDrawer").then((mod) => mod.ApexAiDrawer),
  { ssr: false }
);
const StrategyCrudDrawer = dynamic(
  () => import("@/components/StrategyCrudDrawer").then((mod) => mod.StrategyCrudDrawer),
  { ssr: false }
);
const CommandPalette = dynamic(
  () => import("@/components/CommandPalette").then((mod) => mod.CommandPalette),
  { ssr: false }
);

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
/* Drawers + active page context (ref-backed, zero render stringify)   */
/* ------------------------------------------------------------------ */
export interface PageContextPayload {
  route: string;
  label: string;
  summary: Record<string, unknown>;
  chips: string[];
}

export interface StrategyDraft extends Partial<RaceStrategyCreatePayload> {
  nonce?: number;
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
  openAi: (prompt?: string) => void;
  closeAi: () => void;
  openCrud: (draft?: StrategyDraft) => void;
  closeCrud: () => void;
}

const AppUiContext = createContext<AppUiValue | null>(null);
const PageContextRefContext = createContext<React.MutableRefObject<PageContextPayload | null> | null>(
  null
);
const PageContextStateContext = createContext<PageContextPayload | null>(null);

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within <AppProviders>");
  return ctx;
}

export function useAppUi(): AppUiValue {
  const ctx = useContext(AppUiContext);
  if (!ctx) throw new Error("useAppUi must be used within <AppProviders>");
  return ctx;
}

export function usePageContext(): PageContextPayload | null {
  return useContext(PageContextStateContext);
}

/** Zero-cost ref-based page context registration (no render-time JSON.stringify). */
export function useRegisterPageContext(payload: PageContextPayload): void {
  const ref = useContext(PageContextRefContext);
  if (ref) {
    ref.current = payload;
  }
  useEffect(() => {
    if (!ref) return;
    ref.current = payload;
    return () => {
      if (ref.current === payload) {
        ref.current = null;
      }
    };
  }, [ref, payload]);
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeChoice>("system");
  const [systemDark, setSystemDark] = useState(true);

  const [aiOpen, setAiOpen] = useState(false);
  const [crudOpen, setCrudOpen] = useState(false);
  const [hasOpenedAi, setHasOpenedAi] = useState(false);
  const [hasOpenedCrud, setHasOpenedCrud] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [hasOpenedCmd, setHasOpenedCmd] = useState(false);
  const [aiPrompt, setAiPrompt] = useState<{ text: string; nonce: number } | null>(null);
  const [crudDraft, setCrudDraft] = useState<StrategyDraft | null>(null);
  const pageContextRef = useRef<PageContextPayload | null>(null);
  const [aiPageContext, setAiPageContext] = useState<PageContextPayload | null>(null);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setHasOpenedCmd(true);
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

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

  const openAi = useCallback((prompt?: string) => {
    setAiPageContext(pageContextRef.current);
    setHasOpenedAi(true);
    if (prompt) setAiPrompt({ text: prompt, nonce: Date.now() });
    setCrudOpen(false);
    setAiOpen(true);
  }, []);
  const closeAi = useCallback(() => setAiOpen(false), []);
  const openCrud = useCallback((draft?: StrategyDraft) => {
    setHasOpenedCrud(true);
    setCrudDraft(draft ? { ...draft, nonce: Date.now() } : null);
    setAiOpen(false);
    setCrudOpen(true);
  }, []);
  const closeCrud = useCallback(() => {
    setCrudOpen(false);
    setCrudDraft(null);
  }, []);

  const uiValue = useMemo<AppUiValue>(
    () => ({
      aiOpen,
      crudOpen,
      aiPrompt,
      crudDraft,
      openAi,
      closeAi,
      openCrud,
      closeCrud,
    }),
    [aiOpen, crudOpen, aiPrompt, crudDraft, openAi, closeAi, openCrud, closeCrud]
  );

  return (
    <ThemeContext.Provider value={themeValue}>
      <PageContextRefContext.Provider value={pageContextRef}>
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
          {hasOpenedAi && (
            <PageContextStateContext.Provider value={aiPageContext}>
              <ApexAiDrawer />
            </PageContextStateContext.Provider>
          )}
          {hasOpenedCrud && <StrategyCrudDrawer />}
          {hasOpenedCmd && (
            <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
          )}
        </AppUiContext.Provider>
      </PageContextRefContext.Provider>
    </ThemeContext.Provider>
  );
}

function applyThemeAttribute(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
}
