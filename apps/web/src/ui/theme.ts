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

/** The dark brown of the chefs' noses. A colour of the scene only: no stylesheet uses it. */
export const INK_800 = "#2E1F16";

/** `--kc-chef-fallback`: a chef whose id has no colour. */
export const CHEF_FALLBACK_COLOR = "#C9CED6";

export const MAP_COLORS: Readonly<Record<string, string>> = {
  floor: "#4A3328",
  wall: "#8B5E3C",
  water: "#4FA9D6",
  gangplank: "#B07B48",
  road: "#6E6A70",
  gate: "#D8B45A",
  plank: "#C9925A",
  counter: MAP_FALLBACK_COLOR,
  crate: "#A8743F",
  board: "#E8C690",
  stove: "#5B5F66",
  grill: "#3D3A3A",
  sink: "#7FB8D8",
  // The rack is of the sink's steel: the two stand side by side and are one washing place.
  "dish-rack": "#7FB8D8",
  "plate-stack": "#F4F1EA",
  "bowl-stack": "#EFE6D6",
  "dirty-return": "#9C8E7A",
  "serving-window": "#E2483B",
  trash: "#6B7A5A",
};

/**
 * Mini-map palette overrides by level theme. The floor is the dark one of MAP_COLORS in every kitchen, so
 * that the map lies in its plate and the stations are what is seen.
 */
export const LEVEL_MAP_THEMES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  // Its counters are blue, so its sink and rack are the pale steel they are made of, not the blue of the others.
  "starter-kitchen": {
    wall: "#E9D8BA",
    counter: "#7CA3C0",
    crate: "#B7773F",
    sink: "#CDD5DB",
    "dish-rack": "#CDD5DB",
  },
  "night-market": {
    wall: "#5E3A2A",
    counter: "#3E8B84",
    crate: "#7A5238",
    stove: "#A83B2E",
    grill: "#2A242E",
  },
  "floating-restaurant": {
    wall: "#7B4F2C",
    water: "#2A85A6",
    gangplank: "#D29B5E",
    counter: "#8CC4CC",
    crate: "#9E6B3B",
  },
  // The floor stays dark here too, so the road is the pale grey of the arrows painted on it. The
  // planters of the walls show their green, the gates the yellow band of the bollards.
  "busy-street": {
    wall: "#5D9470",
    road: "#9AA1AD",
    gate: "#F0D27A",
    counter: "#5E84A6",
    crate: "#B7773F",
  },
  // In these two the "water" of the grid is the open sky and the lava.
  "sky-balloons": { water: "#A9D6F0" },
  "volcano-rim": { water: "#E8741E" },
};

export const MOTION_MS = { fast: 120, base: 180, story: 450 } as const;

/**
 * The HUD's margins at 1280x720 (the band at the top is the order cards' bottom edge; hudLayout.ts
 * scales them with the window). tokens.css mirrors these.
 */
export const HUD_SAFE_AREA = { top: 140, bottom: 24, side: 24 } as const;

/** The colour of a player slot (0..3). */
export function slotColor(slot: number): string {
  const name = SLOT_COLOR_NAMES[slot];
  if (!Number.isInteger(slot) || name === undefined) {
    throw new RangeError(`Slot must be an integer from 0 to 3, got ${slot}`);
  }
  return SLOT_COLORS[name];
}
