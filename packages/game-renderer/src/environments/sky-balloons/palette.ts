import type { ThemePalette } from "../../style/palette.js";

/* Every colour of the Sky Balloons: this file and style/palette.ts are the only ones that may name one. */

/** The theme's entry of THEMES (style/palette.ts), for tiles and stations. */
export const THEME: ThemePalette = {
  // Honey-coloured wicker, the two weaves close together: the floor stays calm under food and chefs.
  floorA: 0xd9ad6b,
  floorB: 0xd2a463,
  floorSide: 0x8f6534,
  ground: 0x6db7e4,
  wallBody: 0xb9803f,
  wallTrim: 0x7a4c26,
  counterBody: 0xc4cad1,
  counterTop: 0x8d97a5,
  counterPanel: 0xa7b0ba,
  stoveBody: 0xd7dde4,
  // PALETTE.gold: the serving window is the same yellow in every theme.
  servingTop: 0xe0b43a,
  crateWood: 0xa9693a,
  accentA: 0xd8352f,
  accentB: 0x4fb3ff,
  background: 0xa6d9f5,
};

/** The theme's entry of LIGHTING_COLORS (style/palette.ts): a clear morning, blue light from the sky below. */
export const LIGHT: { key: number; sky: number; ground: number; fog: number | null } = {
  key: 0xfff1d6,
  sky: 0xe8f6ff,
  ground: 0xb8d4e6,
  fog: null,
};

/** The two colours of a balloon and of the cloth on its basket. */
export interface BalloonColors {
  readonly main: number;
  readonly second: number;
}

/** The colours of the theme's own models. */
export const COLORS = {
  /** The gaps between the wicker strands. */
  weaveGap: 0xab7c42,
  /** The basket's side, from the rim down. */
  hullLight: 0xe0ab68,
  hullDark: 0xc08c4c,
  rim: 0x7a4c26,
  /** Where a plank can come to rest against a basket. */
  landing: 0xf0e2bd,
  board: 0x9c5a33,
  boardAlt: 0x8a4d2a,
  boardGap: 0x4c2a17,
  rope: 0xf2e4c0,
  iron: 0x434a56,
  ironLight: 0x7d8794,
  stop: 0xd8352f,
  stopAlt: 0xfff3dc,
  lampGlass: 0x9b6a2c,
  lamp: 0xffb020,
  flame: 0xffa62b,
  flameCore: 0xfff0a0,
  sandbag: 0xd8c090,
  sandbagTie: 0x9c7a45,
  /** The sky between the clouds, the clouds' light and shaded side, and the tint of a basket's shadow on them. */
  skyDeep: 0x4fa6de,
  skyPale: 0x86c9ef,
  cloud: 0xf5fafe,
  cloudShade: 0xc3dcf0,
  shade: 0x7fa6cf,
  /** Far balloons, pale with the haze between. */
  far: 0x9fc6e2,
  farAlt: 0xd3e7f4,
} as const;

/** The balloons in the order of the baskets (row by row). Their patterns differ too: see balloon.ts. */
export const BALLOONS: readonly BalloonColors[] = [
  { main: 0xd8352f, second: 0xfff3dc },
  { main: 0xf6bd27, second: 0xfffaf0 },
  { main: 0x7a4bb8, second: 0xf3c6e4 },
  { main: 0x2f9e6b, second: 0xe9f7c9 },
];
