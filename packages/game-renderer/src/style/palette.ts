import {
  CHEF_IDS,
  INGREDIENT_IDS,
  type ChefId,
  type IngredientId,
  type LevelTheme,
} from "../keys.js";
import * as busyStreet from "../environments/busy-street/palette.js";
import * as skyBalloons from "../environments/sky-balloons/palette.js";
import * as volcanoRim from "../environments/volcano-rim/palette.js";

export const PALETTE = {
  ink: 0x2b2230,
  white: 0xfbf7ef,
  cream: 0xf3e6c8,
  steel: 0xc9ced6,
  steelDark: 0x3a3f47,
  /** The inside of the pan: a mid steel, so burnt food (near black) reads in it and the pan does not. */
  panSteel: 0x7a828d,
  wood: 0xb7773f,
  woodDark: 0x8b5a2b,
  red: 0xe53935,
  gold: 0xe0b43a,
  glow: 0xffcf7a,
  charred: 0x2a211d,
  ember: 0x5a3a2a,
  /** The hot orange specks on burnt food (the coals' `ember` is a dull brown). */
  emberHot: 0xff6a1a,
  ash: 0x6b6460,
  smoke: 0x5c5652,
  steam: 0xffffff,
  water: 0x8fd3e8,
  grime: 0xb59a72,
  crumbs: 0x8c6e4a,
  /** Leftover smears on a dirty plate or bowl: a muted brown-green and a darker spot. */
  smear: 0x9a8f5c,
  smearDark: 0x6e6540,
  warning: 0xff4b3e,
  flame: 0xff8a2a,
  /** A burning station or tile: each flame from its foot through its middle to its tip, the sparks and the smoke. */
  fireFoot: 0xff5a1f,
  fireBody: 0xffb020,
  fireTip: 0xfff3a0,
  fireSpark: 0xffd76a,
  fireSmoke: 0x4a4541,
  /** The puffs of food that burns or is about to. */
  burnSmoke: 0x8a8580,
} as const;

export const SLOT_COLOR_HEX = {
  coral: 0xff6f61,
  sky: 0x4fb3ff,
  lime: 0x9be15d,
  sun: 0xffd23f,
} as const;

export const CHEF_STYLES = {
  tomato: { uniform: 0xe8423b, skin: 0xffd9b8, hat: 0xfbf7ef, accent: 0xb82f2a },
  basil: { uniform: 0x45a34a, skin: 0xf0b98f, hat: 0xfbf7ef, accent: 0x2f7d32 },
  blueberry: { uniform: 0x3e6fd8, skin: 0xc98b62, hat: 0x2c4fa8, accent: 0xfbf7ef },
  mango: { uniform: 0xf5b82e, skin: 0xffd9b8, hat: 0xe07b24, accent: 0x9a5a1e },
  taro: { uniform: 0x8a5bd6, skin: 0xf0b98f, hat: 0xfbf7ef, accent: 0x4fae3b },
  peach: { uniform: 0xff7a59, skin: 0xc98b62, hat: 0xff6b6b, accent: 0xff9fb0 },
} as const;
export type ChefStyle = (typeof CHEF_STYLES)[ChefId];

export const FOOD = {
  bread: {
    raw: 0xf0bb68,
  },
  pork: {
    raw: 0xf4a3a0,
  },
  cucumber: {
    raw: 0x2f8a3a,
    flesh: 0xcfe9a0,
  },
  carrot: {
    raw: 0xf26b1d,
    groove: 0xd4550f,
    flesh: 0xff8c2e,
    leaf: 0x4fae3b,
  },
  onion: {
    raw: 0xa8386e,
    /** The skin round the neck, and the thin lines from top to bottom. */
    crown: 0xc4558a,
    line: 0x7c2452,
    flesh: 0xf1d7ea,
    /** The dry paper of the neck and the creases in it. */
    neck: 0xe8d2b0,
    neckFold: 0xcfa878,
    root: 0xd9c7a0,
  },
  rice: {
    raw: 0xbf9f70,
    rim: 0xdcc79c,
    band: 0xc0392b,
    cooked: 0xfffdf6,
    cookedShade: 0xe8e0d0,
  },
  egg: {
    raw: 0xf5d5b0,
    crisp: 0xf3d9a0,
    yolk: 0xffbf1f,
  },
  "soup-bones": {
    raw: 0xefe3c6,
    broth: 0xe9c160,
  },
  "rice-noodles": {
    raw: 0xf6f1e2,
  },
  beef: { raw: 0xc8323c },
  herbs: {
    raw: 0x3f9a44,
    mound: 0x2a9a48,
  },
  "rice-paper": { raw: 0xe6ece4 },
  shrimp: {
    raw: 0xf6d3cf,
    band: 0x5e3550,
    rawTail: 0xef8f86,
    cooked: 0xff6e48,
    cookedStripe: 0xffd1c1,
    cookedTail: 0xff5230,
  },
  lettuce: { raw: 0x8fd14f },
  "wheat-noodles": { raw: 0xf2c75c },
  chicken: {
    raw: 0xf5cb8c,
  },
  potato: {
    raw: 0xb27b42,
    flesh: 0xfff3cf,
  },
  "curry-block": {
    raw: 0xdd9f1f,
    sauce: 0xb95f16,
  },
} as const;

// Derived, not hand-written.
export const INGREDIENT_COLOR_HEX: Readonly<Record<IngredientId, number>> = Object.fromEntries(
  INGREDIENT_IDS.map((id) => [id, FOOD[id].raw]),
) as Record<IngredientId, number>;
export const CHEF_COLOR_HEX: Readonly<Record<ChefId, number>> = Object.fromEntries(
  CHEF_IDS.map((id) => [id, CHEF_STYLES[id].uniform]),
) as Record<ChefId, number>;

export interface ThemePalette {
  floorA: number;
  floorB: number;
  floorSide: number;
  ground: number;
  wallBody: number;
  wallTrim: number;
  counterBody: number;
  counterTop: number;
  counterPanel: number;
  stoveBody: number;
  /** The shelf of the serving window: the same yellow in every theme's light. */
  servingTop: number;
  crateWood: number;
  accentA: number;
  accentB: number;
  background: number;
}

const TEST_THEME: ThemePalette = {
  floorA: 0xd9dde3,
  floorB: 0xcfd4da,
  floorSide: 0xaab2bc,
  ground: 0xa3abb5,
  wallBody: 0xe9ecef,
  wallTrim: 0x4a5260,
  counterBody: 0xbfc6ce,
  counterTop: 0x8d97a5,
  counterPanel: 0xa7b0ba,
  stoveBody: 0xd7dde4,
  servingTop: PALETTE.gold,
  crateWood: 0xb7773f,
  accentA: 0xe53935,
  accentB: 0x4fb3ff,
  background: 0x959ea9,
};

export const THEMES: Record<LevelTheme, ThemePalette> = {
  "starter-kitchen": {
    floorA: 0xfbf1dc,
    floorB: 0xe9c9a0,
    floorSide: 0xb98f63,
    ground: 0x86bf63,
    wallBody: 0xfaf0e0,
    wallTrim: 0xf1e2c8,
    counterBody: 0xf3e7d3,
    // A dusty blue that no food of the kitchen has: pale and brown food both stand out from it.
    counterTop: 0x86aecb,
    counterPanel: 0xdcc9a8,
    stoveBody: 0xd7dde4,
    servingTop: PALETTE.gold,
    crateWood: 0xb7773f,
    accentA: 0xe8423b,
    accentB: 0x3e6fd8,
    background: 0x86bf63,
  },
  "night-market": {
    floorA: 0x3b3956,
    floorB: 0x434160,
    floorSide: 0x242a44,
    ground: 0x242a44,
    wallBody: 0x241d2e,
    wallTrim: 0x2a1814,
    counterBody: 0x623f31,
    counterTop: 0x216c60,
    counterPanel: 0x4c2f23,
    stoveBody: 0xb84335,
    servingTop: PALETTE.gold,
    crateWood: 0x7a5238,
    accentA: 0xb83a2c,
    accentB: 0x3fa7d6,
    background: 0x0d1126,
  },
  "floating-restaurant": {
    floorA: 0xc08c6c,
    floorB: 0xb07a5a,
    floorSide: 0x7a4f2c,
    ground: 0x1f6f8b,
    wallBody: 0x7b4f2c,
    wallTrim: 0xd8a83e,
    counterBody: 0xd8cdb8,
    // A light sea-glass top with warm teak cabinet framing.
    counterTop: 0x80c6de,
    counterPanel: 0xb5a68e,
    stoveBody: 0xeae2d0,
    servingTop: 0xf0e25a,
    crateWood: 0xa8743f,
    accentA: 0xe74c3c,
    accentB: 0x3fb5c4,
    background: 0xf1a877,
  },
  "busy-street": busyStreet.THEME,
  "sky-balloons": skyBalloons.THEME,
  "volcano-rim": volcanoRim.THEME,
  "test-kitchen": TEST_THEME,
};

const TEST_LIGHT = { key: 0xffffff, sky: 0xffffff, ground: 0xbfbfbf, fog: null };

/** Light and fog colours of each theme's lighting rig (scene/lighting.ts). */
export const LIGHTING_COLORS: Record<
  LevelTheme,
  { key: number; sky: number; ground: number; fog: number | null }
> = {
  "starter-kitchen": { key: 0xffe6bf, sky: 0xfff3df, ground: 0xc9a27a, fog: null },
  "night-market": { key: 0xffeed8, sky: 0xa098b8, ground: 0x3a2c34, fog: 0x0d1126 },
  "floating-restaurant": { key: 0xffd8aa, sky: 0xffe0c0, ground: 0x3f8fa3, fog: 0xf0b48a },
  "busy-street": busyStreet.LIGHT,
  "sky-balloons": skyBalloons.LIGHT,
  "volcano-rim": volcanoRim.LIGHT,
  "test-kitchen": TEST_LIGHT,
};

/** The light of one kind of lamp on the kitchen (overlays/light-pool.ts): radius in tiles, strength 0 to 1. */
export interface LampLight {
  readonly color: number;
  readonly radius: number;
  readonly strength: number;
}

const SERVING_LAMP: LampLight = { color: 0xffd27a, radius: 2.6, strength: 0.6 };

export const LAMPS = {
  "starter-kitchen": { sun: { color: 0xffd9a0, radius: 3.5, strength: 0.25 } },
  "night-market": {
    lantern: { color: 0xffb068, radius: 3.2, strength: 0.55 },
    awning: { color: 0xffc27a, radius: 2.2, strength: 0.35 },
    fire: { color: 0xff8a3c, radius: 1.4, strength: 0.4 },
    serving: SERVING_LAMP,
  },
  "floating-restaurant": {
    lantern: { color: 0xffbe7a, radius: 3.6, strength: 0.4 },
    // Stronger than the market's: the deck round the window is lit already.
    serving: { ...SERVING_LAMP, strength: 0.9 },
  },
} as const satisfies Partial<Record<LevelTheme, Record<string, LampLight>>>;

/** The contact-shadow discs. */
export const SHADOW_COLOR = 0x000000;
