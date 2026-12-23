import type { LampLight, ThemePalette } from "../../style/palette.js";

/*
 * Every colour of the Volcano Rim: this file and style/palette.ts are the only ones that may name one.
 *
 * Six hot things must never be taken for one another, in greyscale either: the lava is a wide bright surface, the
 * cracks of the ground are thin and dim, a shadow is a pale ring on black, an ember is a dark rock with glowing seams,
 * a burnt tile is black in an ash-grey rim, and only a fire has flames. The lamps are cream, not orange.
 */

/** The theme's entry of THEMES (style/palette.ts), for tiles and stations. */
export const THEME: ThemePalette = {
  floorA: 0x6b6673,
  floorB: 0x625d6a,
  floorSide: 0x2b2329,
  ground: 0x1d1216,
  wallBody: 0x574545,
  wallTrim: 0x5e4b4b,
  counterBody: 0xc2b6ab,
  counterTop: 0x7f9bab,
  counterPanel: 0xa3968c,
  stoveBody: 0xd7dde4,
  // PALETTE.gold: the serving window is the same yellow in every theme.
  servingTop: 0xe0b43a,
  crateWood: 0xb7773f,
  accentA: 0xe53935,
  accentB: 0x4fb3ff,
  background: 0x1c1018,
};

/** The theme's entry of LIGHTING_COLORS (style/palette.ts): a dusky sky and the red of the lava from below. */
export const LIGHT: { key: number; sky: number; ground: number; fog: number | null } = {
  key: 0xffe4cf,
  sky: 0xc6b6d2,
  ground: 0xe0502a,
  fog: null,
};

/** The lamps on the kitchen's walls, the light over its middle and the one over the serving window. */
export const LAMP = {
  lantern: { color: 0xffd0a6, radius: 3.4, strength: 0.5 },
  middle: { color: 0xffdcc4, radius: 3.8, strength: 0.34 },
  serving: { color: 0xffd27a, radius: 2.6, strength: 0.6 },
} as const satisfies Record<string, LampLight>;

/** The colours of the theme's own models. */
export const COLORS = {
  /** The lava between its plates and along every shore; the two tones of the plates. */
  lavaSeam: 0xffb045,
  lavaPlateA: 0xe85a1a,
  lavaPlateB: 0xd9511a,
  /** Away from the kitchen the lava cools: dark plates, dull seams. */
  coolPlateA: 0x3a1a1a,
  coolPlateB: 0x2c1418,
  coolSeam: 0x8a3012,
  /** The dim cracks in the ground, and the red light on the foot of every rock that stands in the lava. */
  crack: 0x9c4526,
  heat: 0x96351a,
  rock: 0x4d3d40,
  rockDark: 0x3a2d32,
  rockLight: 0x6d5a5a,
  ash: 0x8d807f,
  coneFoot: 0x4a2c2a,
  coneBody: 0x46363a,
  coneRim: 0x7d6a68,
  crater: 0xff9a2e,
  streamTop: 0xffb340,
  streamFoot: 0xf0641e,
  glow: 0xffd268,
  halo: 0xff7a28,
  stone: 0xa3948f,
  lampPost: 0x2a2226,
  lampCap: 0x8a7440,
  lampGlass: 0xfff0cf,
  /** The ember: a dark crust, lighter on top, over a hot core, and the pale streaks behind it. */
  cinder: 0xff8a2a,
  cinderCrust: 0x3a2226,
  cinderCrustTop: 0x664a4c,
  streak: 0xe2d3c4,
  /** A shadow: black, with a pale rim that shows on the dark ground. */
  shadow: 0x0e080b,
  shadowRim: 0xf6e7d2,
  scorched: 0x17100f,
  scorchedAsh: 0xa79c98,
  scorchedHot: 0xff6a1e,
} as const;
