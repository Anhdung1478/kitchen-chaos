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
    rawUnder: 0xcf8f42,
    slash: 0xffefcf,
    /** The cut face of bread that is open: warmer than the slashes, so that egg white stands off it. */
    crumb: 0xf7d695,
    cooked: 0xd08a34,
    cookedUnder: 0x9c5a22,
    grillMark: 0x5a3114,
  },
  pork: {
    raw: 0xf4a3a0,
    fat: 0xfff0e6,
    rind: 0xdb9a72,
    /** Slices of grilled pork, loose or in a finished dish: pink with white fat, so that they stand off brown bread. */
    served: 0xea7f78,
    servedFat: 0xffeee0,
    grillMark: 0x4a2a1a,
    burntFat: 0x695a50,
  },
  cucumber: {
    raw: 0x2f8a3a,
    stripe: 0x8ccf66,
    /** The cut end of the whole cucumber, and the ring of seeds in it. */
    cut: 0xdff0b8,
    cutRing: 0xa9d27a,
    burntCut: 0x6f6233,
    flesh: 0xcfe9a0,
    seeds: 0xa8cf6f,
    stem: 0x5a7a2a,
  },
  carrot: {
    raw: 0xf26b1d,
    tip: 0xe85d12,
    groove: 0xd4550f,
    flesh: 0xff8c2e,
    core: 0xffcf7d,
    cooked: 0xc94a10,
    cookedFlesh: 0xe2601a,
    cookedCore: 0xffab45,
    /** The cut faces of boiled carrot in a finished curry: brighter than the sauce round them. */
    served: 0xff6420,
    leaf: 0x4fae3b,
    /** What is left of a colour on burnt food, here and below: enough to tell what it was. */
    burntLeaf: 0x45561f,
    burntCore: 0x8a4512,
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
    /** Diced in fried rice: almost white, because pink or purple bits look like meat there. */
    served: 0xfcf7fd,
    servedEdge: 0xc79bc0,
  },
  rice: {
    raw: 0xbf9f70,
    rim: 0xdcc79c,
    band: 0xc0392b,
    grain: 0xfbfaf4,
    /** Between the grains, in the sack and in the bowl. */
    grainShade: 0xded4bd,
    cooked: 0xfffdf6,
    cookedShade: 0xe8e0d0,
    /** The foot of a dome on a plate, and the shadow it throws there: they make it stand up seen from above. */
    cookedFoot: 0x9f9680,
    shadow: 0x7f8590,
    fried: 0xfff2bd,
    friedShade: 0xf2c65a,
    friedFoot: 0xb98a35,
  },
  egg: {
    raw: 0xf5d5b0,
    shine: 0xffffff,
    white: 0xffffff,
    crisp: 0xf3d9a0,
    yolk: 0xffbf1f,
    boiledWhite: 0xfdfaf2,
    boiledYolk: 0xf7c548,
    burntYolk: 0x82490c,
  },
  "soup-bones": {
    raw: 0xefe3c6,
    marrow: 0xd8a483,
    broth: 0xe9c160,
    fat: 0xfff0b4,
    /** Inside a drop of fat: between the broth and its pale ring. */
    eye: 0xf1d07c,
    /** The soup of pho, a stronger amber, so that pale noodles stand off it. */
    amber: 0xe0a83e,
    amberEye: 0xe9b04c,
    /** The cloudy soup of ramen, tan where pho is clear amber. */
    rich: 0xbd7f45,
    richEye: 0xcd965c,
  },
  "rice-noodles": {
    raw: 0xf6f1e2,
    /** The sides of a ribbon, here and below: they draw a line between one noodle and the next. */
    rawEdge: 0xa9aca8,
    band: 0x3e6fd8,
    cooked: 0xfbf8ef,
    cookedEdge: 0xb8b3a4,
  },
  beef: { raw: 0xc8323c, marbling: 0xffd9d9, rim: 0xf2c2b0, slice: 0xc02833, sliceEdge: 0xf3cdbd },
  herbs: {
    raw: 0x3f9a44,
    /** The younger leaves at the ends of the stems, and the vein of every leaf. */
    leafLight: 0x6cbf58,
    vein: 0x9ad07c,
    stem: 0x5fbf4a,
    mound: 0x2a9a48,
    /** Chopped: cool greens, so that they are not lettuce, from dark to light, so that they show on any counter. */
    choppedMound: 0x2a9450,
    chopped: 0x3dbd64,
    choppedLight: 0x7ae695,
    /** The whole sprig on the heap: a leaf green, off the cool greens under it. */
    sprig: 0x4fca5c,
    string: 0xe8d9b0,
    burntLeaf: 0x38441b,
  },
  "rice-paper": { raw: 0xe6ece4, ridge: 0x9db0a9, rim: 0xfafcf6 },
  shrimp: {
    raw: 0xb8d0ea,
    band: 0x5f7fa6,
    rawTail: 0xe7a090,
    cooked: 0xff6e48,
    cookedStripe: 0xffd1c1,
    cookedTail: 0xff5230,
  },
  lettuce: { raw: 0x8fd14f, inner: 0xc9ef8a, rib: 0xf3fbd9, outer: 0x5fae34, burntRib: 0x6b6636 },
  "wheat-noodles": { raw: 0xf2c75c, wave: 0xe8b847, cooked: 0xffe48f },
  chicken: {
    raw: 0xf5cb8c,
    streak: 0xfde6c6,
    bone: 0xfffaee,
    cooked: 0xecb97e,
    cookedSkin: 0xc9803a,
    burntBone: 0x5e564c,
    /** Boiled chicken in a finished dish: paler than on its own, so that it stands off broth, curry and both kinds of noodles. */
    served: 0xf4cf9a,
    servedShade: 0xd09a58,
  },
  potato: {
    raw: 0xb27b42,
    mottle: 0x946332,
    eye: 0x6b4626,
    flesh: 0xfff3cf,
    cooked: 0xffe8a0,
    cookedSkin: 0x94632f,
    burntFlesh: 0x59400f,
    /** Boiled potato in a finished curry: a clearer yellow than the sauce round it. */
    served: 0xffd65a,
  },
  "curry-block": {
    raw: 0xdd9f1f,
    base: 0xa66a10,
    foil: 0xdfe4ea,
    foilShade: 0xaab2bd,
    sauce: 0xb95f16,
    /** Coconut cream stirred into the sauce. */
    swirl: 0xffe2a8,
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
