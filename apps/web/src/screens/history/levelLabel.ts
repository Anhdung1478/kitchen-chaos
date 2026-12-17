import type { T } from "../../i18n/types";

/** The kitchen's name, or its id when the catalogue has none. */
export function levelLabel(t: T, levelId: string): string {
  const key = `level.${levelId}`;
  return t.has(key) ? t(key) : levelId;
}
