import { useLanguage } from "./language";
import { createT } from "./translate";
import type { T } from "./types";

/** The translator for the current language; re-renders only when the language changes. */
export function useT(): T {
  return createT(useLanguage((s) => s.lang));
}
