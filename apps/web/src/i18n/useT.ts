import { useMemo } from "react";
import { useLanguage } from "./language";
import { createT } from "./translate";
import type { T } from "./types";

/** The translator for the current language; re-renders only when the language changes, and is the same function until then. */
export function useT(): T {
  const lang = useLanguage((s) => s.lang);
  return useMemo(() => createT(lang), [lang]);
}
