import { create } from "zustand";
import type { Lang } from "./types";

const STORAGE_KEY = "kc.lang";

/** The saved language, else English. */
export function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "vi") return saved;
  } catch {
    // storage unavailable: fall through to the default
  }
  return "en";
}

export interface LanguageState {
  lang: Lang;
  setLang: (lang: Lang) => void;
}

function applyToDocument(lang: Lang): void {
  if (typeof document !== "undefined") document.documentElement.lang = lang;
}

export const useLanguage = create<LanguageState>()((set) => {
  const lang = initialLang();
  applyToDocument(lang);
  return {
    lang,
    setLang: (next) => {
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // storage unavailable: the choice lasts for this session only
      }
      applyToDocument(next);
      set({ lang: next });
    },
  };
});
