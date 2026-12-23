// The only file in game-core that imports @kc/game-content at run time. Every other module reads
// game data through content(), tuning(), ticks() and transitionFor(); tests install fixture data
// with setContentSource(). Production code never calls setContentSource.
import {
  MAP_SYMBOLS,
  STATION_TYPES,
  TUNING,
  getCookware,
  getIngredient,
  getRecipe,
} from "@kc/game-content";
import type {
  CookwareDef,
  CookwareId,
  IngredientDef,
  MapSymbolDef,
  RecipeDef,
  StationType,
  StationTypeDef,
  Tuning,
} from "@kc/game-content";
import { TICK_RATE } from "@kc/shared";

export interface ContentSource {
  readonly tuning: Readonly<Tuning>;
  readonly mapSymbols: Readonly<Record<string, MapSymbolDef>>;
  readonly stationTypes: Readonly<Record<StationType, StationTypeDef>>;
  /** Throws Error("unknown ingredient: <id>"). */
  ingredient(id: string): IngredientDef;
  /** Throws Error("unknown recipe: <id>"). */
  recipe(id: string): RecipeDef;
  /** Throws Error("unknown cookware: <id>"). */
  cookware(id: CookwareId): CookwareDef;
}

let installed: ContentSource | null = null;
let defaultSource: ContentSource | null = null;

/** The installed source, else the default built from @kc/game-content (created on first use). */
export function content(): ContentSource {
  if (installed !== null) return installed;
  defaultSource ??= {
    tuning: TUNING,
    mapSymbols: MAP_SYMBOLS,
    stationTypes: STATION_TYPES,
    ingredient: getIngredient,
    recipe: getRecipe,
    cookware: getCookware,
  };
  return defaultSource;
}

/** Installs a source (tests only); null restores the default. */
export function setContentSource(source: ContentSource | null): void {
  installed = source;
}

export function tuning(): Readonly<Tuning> {
  return content().tuning;
}

/** Seconds to whole ticks: Math.round(seconds * TICK_RATE). */
export function ticks(seconds: number): number {
  return Math.round(seconds * TICK_RATE);
}

/** The box of each vehicle seen from above, in tiles: length along its lane, width across it. */
export { VEHICLES } from "@kc/game-content";

/** The transition whose from and via both match, else undefined. */
export { findTransition as transitionFor } from "@kc/game-content";
