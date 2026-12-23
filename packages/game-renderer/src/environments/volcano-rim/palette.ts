import type { ThemePalette } from "../../style/palette.js";

/*
 * Every colour of the Volcano Rim: this file and style/palette.ts are the only ones that may name one. These are
 * placeholder colours until the look is built.
 */

/** The theme's entry of THEMES (style/palette.ts), for tiles and stations. */
export const THEME: ThemePalette = {
  floorA: 0x6a5e62,
  floorB: 0x5e5357,
  floorSide: 0x362e32,
  ground: 0x2e2529,
  wallBody: 0x4c4146,
  wallTrim: 0x2c2428,
  counterBody: 0xbfc6ce,
  counterTop: 0x8d97a5,
  counterPanel: 0xa7b0ba,
  stoveBody: 0xd7dde4,
  // PALETTE.gold: the serving window is the same yellow in every theme.
  servingTop: 0xe0b43a,
  crateWood: 0xb7773f,
  accentA: 0xe53935,
  accentB: 0x4fb3ff,
  background: 0x4a2030,
};

/** The theme's entry of LIGHTING_COLORS (style/palette.ts). */
export const LIGHT: { key: number; sky: number; ground: number; fog: number | null } = {
  key: 0xffc0a0,
  sky: 0xd8b0c0,
  ground: 0xd0502a,
  fog: null,
};

/** The colours of the theme's own models. */
export const COLORS = {
  lava: 0xf0641e,
  lavaCrust: 0x8a2a14,
  cone: 0x3a2c30,
  glow: 0xffa030,
  rock: 0x55403c,
  trail: 0xffb040,
  shadow: 0x140c10,
  scorched: 0x241a18,
  cinder: 0xff5a1e,
} as const;
