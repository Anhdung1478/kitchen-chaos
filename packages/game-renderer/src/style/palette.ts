import { CHEF_IDS, INGREDIENT_IDS, type ChefId, type IngredientId, type LevelId } from "../keys.js";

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
    raw: 0xe9b872,
    rawUnder: 0xd9a058,
    slash: 0xf6dcaa,
    cooked: 0xc7782f,
    cookedUnder: 0xa8622a,
    grillMark: 0x4a2a14,
  },
  pork: {
    raw: 0xf4a3a0,
    fat: 0xfff0e6,
    marbling: 0xffd6d0,
    cooked: 0xb5652f,
    cookedFat: 0xe3b27a,
    grillMark: 0x4a2a1a,
  },
  cucumber: {
    raw: 0x2f7d32,
    stripe: 0x3f9a43,
    bump: 0x24662a,
    flesh: 0xcfe9a0,
    seeds: 0xa8cf6f,
    stem: 0x8a9a3a,
  },
  carrot: {
    raw: 0xf26b1d,
    tip: 0xe85d12,
    groove: 0xd4550f,
    flesh: 0xffa149,
    core: 0xffb766,
    cooked: 0xb8430f,
    cookedFlesh: 0xd9561a,
    leaf: 0x4fae3b,
  },
  onion: { raw: 0x8e3b6e, streak: 0xa8558a, flesh: 0xf1d7ea, tip: 0xc8a27a, root: 0xd8c0a0 },
  rice: { raw: 0xd9c39a, rim: 0xcfb88c, band: 0xc0392b, grain: 0xfbfaf4, cooked: 0xfffdf6 },
  egg: {
    raw: 0xf6ead7,
    speckle: 0xe2cfb2,
    white: 0xffffff,
    crisp: 0xf3d9a0,
    yolk: 0xffbf1f,
    boiledWhite: 0xfdfaf2,
    boiledYolk: 0xf7c548,
  },
  "soup-bones": { raw: 0xefe3c6, marrow: 0xd8a483, broth: 0xd9a441, fat: 0xf3cf73 },
  "rice-noodles": { raw: 0xf3f0e6, band: 0xe74c3c, cooked: 0xfbf8ef },
  beef: { raw: 0xc8323c, marbling: 0xffd9d9, rim: 0xf2c2b0, slice: 0xd4505a, sliceEdge: 0xf0b0b0 },
  herbs: { raw: 0x2fa84f, stem: 0x5fbf4a, fleck: 0x3cbf5a, mound: 0x2a9a48, twine: 0xe74c3c },
  "rice-paper": { raw: 0xede0c4, ridge: 0xdccca8 },
  shrimp: {
    raw: 0xc7aab0,
    band: 0xb3949c,
    antenna: 0x8f7a80,
    cooked: 0xff7a59,
    cookedStripe: 0xffd1c1,
    cookedTail: 0xff5a3a,
  },
  lettuce: { raw: 0x8fd14f, inner: 0xc9ef8a, rib: 0xe9f7c8 },
  "wheat-noodles": { raw: 0xf2c75c, wave: 0xe8b847, cooked: 0xffe48f },
  chicken: { raw: 0xf7b7a6, streak: 0xfbe3dc, bone: 0xf4ead2, cooked: 0xd9a066 },
  potato: {
    raw: 0xa0703d,
    mottle: 0x8c5f31,
    eye: 0x6b4626,
    flesh: 0xf5dc8c,
    cooked: 0xd9962e,
    cookedSkin: 0x8e5f2e,
  },
  "curry-block": {
    raw: 0x7a4a22,
    base: 0x6a3e1c,
    foil: 0xe0b43a,
    sauce: 0xc8741d,
    swirl: 0xa85a14,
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
  crateWood: number;
  accentA: number;
  accentB: number;
  background: number;
}

export const THEMES: Record<LevelId, ThemePalette> = {
  "starter-kitchen": {
    floorA: 0xf2dfba,
    floorB: 0xe9d1a6,
    floorSide: 0xcfae7c,
    ground: 0x9cb276,
    wallBody: 0xf2c9a0,
    wallTrim: 0x8a4c3a,
    counterBody: 0xa0643a,
    counterTop: 0xb89c7e,
    counterPanel: 0x7f4b28,
    stoveBody: 0xd7dde4,
    crateWood: 0xb7773f,
    accentA: 0xe8423b,
    accentB: 0x3e6fd8,
    background: 0x8a9f68,
  },
  "night-market": {
    floorA: 0x2c3350,
    floorB: 0x323a5a,
    floorSide: 0x1f2440,
    ground: 0x262b45,
    wallBody: 0x1f2440,
    wallTrim: 0xf5b041,
    counterBody: 0x5a3b2e,
    counterTop: 0x3f8f8a,
    counterPanel: 0x4a3024,
    stoveBody: 0xb03a2e,
    crateWood: 0x6b4a33,
    accentA: 0xe94e4e,
    accentB: 0x3fa7d6,
    background: 0x141a33,
  },
  "floating-restaurant": {
    floorA: 0xb98552,
    floorB: 0xa8743f,
    floorSide: 0x7a4f2c,
    ground: 0x1f6f8b,
    wallBody: 0x7b4f2c,
    wallTrim: 0xe0b43a,
    counterBody: 0xc9d6dc,
    // A light sea-glass top: 1.66:1 from deck A, 2.08:1 from deck B, 3.6:1 from the railing (relative luminance).
    counterTop: 0x8cc4cc,
    counterPanel: 0xaebfc7,
    stoveBody: 0xeae2d0,
    crateWood: 0xa8743f,
    accentA: 0xe74c3c,
    accentB: 0x3fb5c4,
    background: 0xf4b183,
  },
  "test-kitchen": {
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
    crateWood: 0xb7773f,
    accentA: 0xe53935,
    accentB: 0x4fb3ff,
    background: 0x959ea9,
  },
};

/** Light and fog colours of each level's lighting rig (scene/lighting.ts). */
export const LIGHTING_COLORS: Record<
  LevelId,
  { key: number; sky: number; ground: number; fog: number | null }
> = {
  "starter-kitchen": { key: 0xfff1d6, sky: 0xfff7ea, ground: 0xc9a27a, fog: null },
  "night-market": { key: 0xffd9a0, sky: 0x5b6aa8, ground: 0x2a2238, fog: 0x141a33 },
  "floating-restaurant": { key: 0xffd3a1, sky: 0xffe3c4, ground: 0x3f8fa3, fog: 0xf6c597 },
  "test-kitchen": { key: 0xffffff, sky: 0xffffff, ground: 0xbfbfbf, fog: null },
};

/** The contact-shadow discs. */
export const SHADOW_COLOR = 0x000000;
