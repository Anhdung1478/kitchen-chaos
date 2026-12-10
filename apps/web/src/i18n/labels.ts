import type { Params, T } from "./types";

type State = "raw" | "chopped" | "cooked" | "burnt";
type Method = "boil" | "fry" | "grill" | "steam";

const FIELD_LIMITS = {
  username: { min: 3, max: 20 },
  email: { min: 0, max: 254 },
  password: { min: 8, max: 128 },
  displayName: { min: 2, max: 24 },
} as const;

/** Text for a key by name; the key itself when the catalogue has no such text. */
function text(t: T, key: string, params?: Params): string {
  return t.has(key) ? t(key, params) : key;
}

/** Display name of an item definition id in an optional state and cooking method. */
export function itemLabel(t: T, def: string, state?: State | null, method?: Method | null): string {
  if (t.has(`equipment.${def}`)) return text(t, `equipment.${def}`);
  if (!t.has(`ingredient.${def}`)) return def;
  const name = text(t, `ingredient.${def}`);
  if (!state || state === "raw") return name;
  if (method && t.has(`ingredientAs.${def}.${state}-${method}`)) {
    return text(t, `ingredientAs.${def}.${state}-${method}`);
  }
  if (t.has(`ingredientAs.${def}.${state}`)) return text(t, `ingredientAs.${def}.${state}`);
  if (!t.has(`stateAdj.${state}`)) return name;
  return text(t, "item.withState", { state: text(t, `stateAdj.${state}`), name });
}

/** Text for a server or network error code. */
export function errorMessage(t: T, code: string): string {
  return t.has(`error.${code}`) ? text(t, `error.${code}`) : text(t, "error.unknown");
}

/** Text for a field-level validation code, with the field's limits filled in. */
export function fieldErrorMessage(
  t: T,
  code: string,
  field: "username" | "email" | "password" | "displayName",
): string {
  if (!t.has(`fieldError.${code}`)) return text(t, "error.unknown");
  return text(t, `fieldError.${code}`, FIELD_LIMITS[field]);
}
