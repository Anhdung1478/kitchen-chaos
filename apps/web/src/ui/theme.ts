/** Tokens that 3D and canvas code need; a test keeps them equal to tokens.css. */
export type SlotColorName = "coral" | "sky" | "lime" | "sun";

export const SLOT_COLOR_NAMES: readonly SlotColorName[] = ["coral", "sky", "lime", "sun"];

export const SLOT_COLORS: Readonly<Record<SlotColorName, string>> = {
  coral: "#FF7A66",
  sky: "#4DB2F0",
  lime: "#9ED24A",
  sun: "#FFC933",
};

export const CHEF_COLORS: Readonly<Record<string, string>> = {
  tomato: "#E2483B",
  basil: "#4FA34A",
  blueberry: "#4C6FD8",
  mango: "#F4B728",
  taro: "#9A6BC9",
  peach: "#F59A62",
};

/** The colour of a map piece whose key has no entry in MAP_COLORS. */
export const MAP_FALLBACK_COLOR = "#C99A63";

/** `--kc-ink-800`. */
export const INK_800 = "#3B2A1E";

/** `--kc-chef-fallback`: a chef whose id has no colour. */
export const CHEF_FALLBACK_COLOR = "#C9CED6";

export const MAP_COLORS: Readonly<Record<string, string>> = {
  floor: "#F3E6CC",
  wall: "#8B5E3C",
  water: "#4FA9D6",
  gangplank: "#B07B48",
  counter: MAP_FALLBACK_COLOR,
  crate: "#A8743F",
  board: "#E8C690",
  stove: "#5B5F66",
  grill: "#3D3A3A",
  sink: "#7FB8D8",
  "plate-stack": "#F4F1EA",
  "bowl-stack": "#EFE6D6",
  "dirty-return": "#9C8E7A",
  "serving-window": "#E2483B",
  trash: "#6B7A5A",
};

export const MOTION_MS = { instant: 80, fast: 140, base: 220, slow: 360, pop: 480 } as const;

/**
 * The normal-size HUD's margins (the band at the top is the order cards' bottom edge; see
 * hudLayout.ts, which also has the small-window values). tokens.css mirrors these.
 */
export const HUD_SAFE_AREA = { top: 152, bottom: 24, side: 24 } as const;

/** The colour of a player slot (0..3). */
export function slotColor(slot: number): string {
  const name = SLOT_COLOR_NAMES[slot];
  if (!Number.isInteger(slot) || name === undefined) {
    throw new RangeError(`Slot must be an integer from 0 to 3, got ${slot}`);
  }
  return SLOT_COLORS[name];
}
