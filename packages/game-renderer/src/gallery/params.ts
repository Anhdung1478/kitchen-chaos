import {
  COOK_METHODS,
  LEVEL_THEMES,
  parseModelKey,
  type IngredientLook,
  type LevelTheme,
  type ModelFamily,
  type ModelKey,
} from "../keys";
import type { QualityLevel } from "../types";

export interface GalleryParams {
  /** Name of a registered view; an unknown name is resolved to the grid by the page. */
  view: string;
  family: ModelFamily | "all";
  /** Ingredient looks to show: "all", or the listed ones (a look matches exactly: "cooked" is not "cooked:fry"). */
  looks: readonly IngredientLook[] | "all";
  /** An explicit list of keys, in order. Overrides family and looks. */
  keys: readonly ModelKey[] | null;
  theme: LevelTheme;
  quality: QualityLevel;
  /** Pixels per tile; null fits the content to the canvas with the game's HUD margins. */
  px: number | null;
  /** Seconds of frozen animation time. The page animates continuously only when the query has no `t` at all. */
  t: number;
  onCounter: boolean;
  /** For views that show a whole level. */
  level: LevelTheme | null;
}

export const DEFAULT_GALLERY_PARAMS: GalleryParams = Object.freeze({
  view: "grid",
  family: "all",
  looks: "all",
  keys: null,
  theme: "starter-kitchen",
  quality: "high",
  px: null,
  t: 0,
  onCounter: false,
  level: null,
});

export const GALLERY_FAMILIES: readonly ModelFamily[] = [
  "chef",
  "ingredient",
  "filled-bread",
  "plated-bread",
  "cookware",
  "container",
  "item",
  "dish",
  "station",
  "tile",
  "walker",
  "vehicle",
  "hazard",
  "prop",
  "env",
];
/** Every look an ingredient can have (the IngredientLook type), in display order. */
export const GALLERY_LOOKS: readonly IngredientLook[] = [
  "raw",
  "chopped",
  "cooked",
  ...COOK_METHODS.map((method): IngredientLook => `cooked:${method}`),
  "burnt",
];
export const GALLERY_QUALITIES: readonly QualityLevel[] = ["low", "medium", "high"];

/** Every query parameter the parser knows. */
export const GALLERY_PARAM_KEYS: readonly string[] = [
  "view",
  "family",
  "looks",
  "keys",
  "theme",
  "quality",
  "px",
  "t",
  "onCounter",
  "level",
];

export const PX_MIN = 10;
export const PX_MAX = 240;
export const T_MAX = 60;
const MAX_KEYS = 200;
const VIEW_PATTERN = /^[a-z0-9-]{1,32}$/;

function oneOf<T extends string>(list: readonly T[], value: string | null, fallback: T): T {
  return value !== null && (list as readonly string[]).includes(value) ? (value as T) : fallback;
}

function number(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const n = Number(value);
  return Number.isNaN(n) ? null : n;
}

function list(value: string | null): string[] {
  if (value === null) return [];
  return [...new Set(value.split(",").filter((part) => part !== ""))];
}

function params(search: string): URLSearchParams {
  try {
    return new URLSearchParams(search);
  } catch {
    return new URLSearchParams();
  }
}

/** Never throws: every unknown or absurd value falls back to its default (numbers are clamped into range). */
export function parseGalleryParams(search: string): GalleryParams {
  const q = params(search);
  const d = DEFAULT_GALLERY_PARAMS;

  const view = q.get("view") ?? "";
  const looks = list(q.get("looks")).filter((look): look is IngredientLook =>
    (GALLERY_LOOKS as readonly string[]).includes(look),
  );
  const keys = list(q.get("keys"))
    .filter((key) => parseModelKey(key) !== null)
    .slice(0, MAX_KEYS);

  const px = number(q.get("px"));
  const t = number(q.get("t"));
  const level = q.get("level");

  return {
    view: VIEW_PATTERN.test(view) ? view : d.view,
    family: oneOf(GALLERY_FAMILIES, q.get("family"), "all" as ModelFamily | "all"),
    looks: looks.length > 0 ? looks : d.looks,
    keys: keys.length > 0 ? keys : d.keys,
    theme: oneOf(LEVEL_THEMES, q.get("theme"), d.theme),
    quality: oneOf(GALLERY_QUALITIES, q.get("quality"), d.quality),
    px: px === null ? d.px : Math.min(Math.max(px, PX_MIN), PX_MAX),
    t: t === null ? d.t : Math.min(Math.max(t, 0), T_MAX),
    onCounter: q.get("onCounter") === "1" || q.get("onCounter") === "true",
    level:
      level !== null && (LEVEL_THEMES as readonly string[]).includes(level)
        ? (level as LevelTheme)
        : d.level,
  };
}

/** True when the query names a time, which freezes animation at that time. */
export function hasTimeParam(search: string): boolean {
  return params(search).has("t");
}

export interface FormatOptions {
  /** Parameters written even when they equal their default (a preset names its view and freezes its time). */
  readonly always?: readonly ("view" | "t")[];
}

/**
 * "?a=b&c=d" with only the values that differ from the defaults (plus `options.always`), in a fixed order, values
 * percent-encoded; "" when there are none.
 */
export function formatGalleryParams(
  p: Partial<GalleryParams>,
  options: FormatOptions = {},
): string {
  const d = DEFAULT_GALLERY_PARAMS;
  const always = options.always ?? [];
  const out: string[] = [];
  const add = (name: string, value: string): void => {
    out.push(`${name}=${value}`);
  };
  const encode = (list: readonly string[]): string => list.map(encodeURIComponent).join(",");
  const view = p.view ?? d.view;
  if (view !== d.view || always.includes("view")) add("view", encodeURIComponent(view));
  if (p.family !== undefined && p.family !== d.family) add("family", p.family);
  if (p.looks !== undefined && p.looks !== "all") add("looks", encode(p.looks));
  if (p.keys !== undefined && p.keys !== null) add("keys", encode(p.keys));
  if (p.theme !== undefined && p.theme !== d.theme) add("theme", p.theme);
  if (p.quality !== undefined && p.quality !== d.quality) add("quality", p.quality);
  if (p.px !== undefined && p.px !== null) add("px", String(p.px));
  const t = p.t ?? d.t;
  if (t !== d.t || always.includes("t")) add("t", String(t));
  if (p.onCounter === true) add("onCounter", "1");
  if (p.level !== undefined && p.level !== null) add("level", p.level);
  return out.length > 0 ? `?${out.join("&")}` : "";
}
