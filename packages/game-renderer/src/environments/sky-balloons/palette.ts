import type { ThemePalette } from "../../style/palette.js";

/*
 * Every colour of the Sky Balloons: this file and style/palette.ts are the only ones that may name one. These are
 * placeholder colours until the look is built.
 */

/** The theme's entry of THEMES (style/palette.ts), for tiles and stations. */
export const THEME: ThemePalette = {
  floorA: 0xcf9d5c,
  floorB: 0xc08f50,
  floorSide: 0x8f6534,
  ground: 0x9fd0ee,
  wallBody: 0xa8743f,
  wallTrim: 0x6e4a28,
  counterBody: 0xbfc6ce,
  counterTop: 0x8d97a5,
  counterPanel: 0xa7b0ba,
  stoveBody: 0xd7dde4,
  // PALETTE.gold: the serving window is the same yellow in every theme.
  servingTop: 0xe0b43a,
  crateWood: 0xb7773f,
  accentA: 0xe53935,
  accentB: 0x4fb3ff,
  background: 0xbfe3f7,
};

/** The theme's entry of LIGHTING_COLORS (style/palette.ts). */
export const LIGHT: { key: number; sky: number; ground: number; fog: number | null } = {
  key: 0xfff4de,
  sky: 0xe8f6ff,
  ground: 0xb8d4e6,
  fog: null,
};

/** The colours of the theme's own models. */
export const COLORS = {
  sky: 0xa9d8f2,
  cloud: 0xf6fbff,
  wicker: 0xc08f50,
  wood: 0x9c6b3a,
  rail: 0xe8d8b0,
  iron: 0x4a4f58,
  lamp: 0xffb020,
  balloonA: 0xe24a3b,
  balloonB: 0xf4c542,
  rope: 0x8a7458,
} as const;
