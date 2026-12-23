import type { ThemePalette } from "../../style/palette.js";

/*
 * Every colour of the Busy Street: this file and style/palette.ts are the only ones that may name one. These are
 * placeholder colours until the look is built.
 */

/** The theme's entry of THEMES (style/palette.ts), for tiles and stations. */
export const THEME: ThemePalette = {
  floorA: 0xc4c2bd,
  floorB: 0xb6b3ae,
  floorSide: 0x8c8984,
  ground: 0x9a9791,
  wallBody: 0xb9805a,
  wallTrim: 0x4f7d45,
  counterBody: 0xbfc6ce,
  counterTop: 0x8d97a5,
  counterPanel: 0xa7b0ba,
  stoveBody: 0xd7dde4,
  // PALETTE.gold: the serving window is the same yellow in every theme.
  servingTop: 0xe0b43a,
  crateWood: 0xb7773f,
  accentA: 0xe53935,
  accentB: 0x4fb3ff,
  background: 0xf0c08a,
};

/** The theme's entry of LIGHTING_COLORS (style/palette.ts). */
export const LIGHT: { key: number; sky: number; ground: number; fog: number | null } = {
  key: 0xffdcae,
  sky: 0xfff0dc,
  ground: 0xa8968a,
  fog: null,
};

/** The colours of the theme's own models. */
export const COLORS = {
  asphalt: 0x4a4c52,
  roadLine: 0xf2efe6,
  bollard: 0x3a3f47,
  rope: 0xd8433b,
  post: 0x5a5f68,
  lamp: 0xffc62e,
  house: 0xd9a066,
  houseShade: 0xa8c3b0,
  walkerHead: 0xf0b98f,
  shopper: 0xd85a8a,
  porter: 0x3f8f7a,
  tourist: 0x4a78c8,
  van: 0x3fa7d6,
  scooter: 0xe8553a,
  glass: 0x2b3a4a,
  wheel: 0x2b2230,
} as const;
