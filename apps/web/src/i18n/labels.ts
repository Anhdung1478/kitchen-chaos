import {
  DISPLAY_NAME_MAX_LENGTH,
  DISPLAY_NAME_MIN_LENGTH,
  EMAIL_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from "@kc/shared";
import type { T } from "./types";

type State = "raw" | "chopped" | "cooked" | "burnt";
type Method = "boil" | "fry" | "grill" | "steam";

const FIELD_LIMITS = {
  username: { min: USERNAME_MIN_LENGTH, max: USERNAME_MAX_LENGTH },
  email: { min: 0, max: EMAIL_MAX_LENGTH },
  password: { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH },
  displayName: { min: DISPLAY_NAME_MIN_LENGTH, max: DISPLAY_NAME_MAX_LENGTH },
} as const;

/** Display name of an item definition id in an optional state and cooking method. */
export function itemLabel(t: T, def: string, state?: State | null, method?: Method | null): string {
  const equipment = `equipment.${def}`;
  if (t.has(equipment)) return t(equipment);
  const ingredient = `ingredient.${def}`;
  if (!t.has(ingredient)) return def;
  const name = t(ingredient);
  if (!state || state === "raw") return name;
  const withMethod = `ingredientAs.${def}.${state}-${method ?? ""}`;
  if (method && t.has(withMethod)) return t(withMethod);
  const asState = `ingredientAs.${def}.${state}`;
  if (t.has(asState)) return t(asState);
  return t("item.withState", { state: t(`stateAdj.${state}`), name });
}

/** Text for a server or network error code. */
export function errorMessage(t: T, code: string): string {
  const key = `error.${code}`;
  return t.has(key) ? t(key) : t("error.unknown");
}

/** Text for a field-level validation code, with the field's limits filled in. */
export function fieldErrorMessage(
  t: T,
  code: string,
  field: "username" | "email" | "password" | "displayName",
): string {
  const key =
    code === "invalid_chars" && field !== "username"
      ? "fieldError.invalid_chars_other"
      : `fieldError.${code}`;
  return t.has(key) ? t(key, FIELD_LIMITS[field]) : t("error.unknown");
}
