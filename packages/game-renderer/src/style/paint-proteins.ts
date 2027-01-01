/** The colours of the hand-painted proteins (`ingredients/proteins/paint`). */

/** Belly pork: raw rose meat and cream fat, and the grilled glaze. */
export const PAINT_PORK = {
  meat: "#e67c82",
  meatDeep: "#cc5866",
  meatLight: "#f4a6a2",
  fat: "#fff5f0",
  fatWarm: "#f9dcd0",
  rind: "#f4d8c4",
  rindDeep: "#e8bfa6",
  // Grilled: a caramelised red-brown glaze that stands off golden bread, a pale band of fat, a golden rind, dark
  // where it seared.
  roast: "#a53e26",
  roastDeep: "#782614",
  roastLight: "#c7603a",
  crackle: "#fff6e8",
  crackleDeep: "#f6dcb0",
  crust: "#c98432",
  sear: "#5e2012",
  char: "#1b0c07",
} as const;

/** Beef: wine red with fine marbling, and the tones a hot broth cooks it to. */
export const PAINT_BEEF = {
  meat: "#b81f40",
  deep: "#8c1231",
  light: "#d94c6b",
  wall: "#7e0f28",
  fat: "#fff3e6",
  fatWarm: "#f6d8c2",
  trim: "#f3b9b0",
  marbling: "#fff2ee",
  // Cooked by a hot broth, from the edge of a slice inwards.
  turning: "#c27a72",
  done: "#9c6e58",
  edge: "#6e4634",
} as const;

/** Chicken: cream skin over peach flesh raw, golden skin over ivory meat boiled. */
export const PAINT_CHICKEN = {
  skin: "#fce6d0",
  skinDeep: "#f3c8ae",
  skinLight: "#fff7ec",
  blush: "#f7bcac",
  flesh: "#f5b0b0",
  fleshDeep: "#e69ca2",
  fleshLight: "#fbc6c8",
  cuff: "#d8867a",
  grain: "#d8808a",
  bone: "#fff7e8",
  boneShade: "#e8d3b6",
  gristle: "#eeb4a4",
  // Boiled.
  gold: "#efbc5c",
  goldDeep: "#dca24a",
  goldLight: "#fbdc92",
  meat: "#f9f7f2",
  meatDeep: "#eee6d6",
  boiledCuff: "#b98a5c",
  boiledGrain: "#d6c6a8",
  shine: "#fff6d8",
  meatLight: "#fefcf6",
} as const;

/** The boiled and the fried egg. */
export const PAINT_EGG = {
  // Boiled: the cut face is the whitest thing of the set, the outside of the white a shade greyer and cooler, the
  // yolk a chalky yellow ring round a deeper, still soft middle.
  boiledFace: "#edf3ff",
  boiledSkin: "#d8e0ee",
  boiledShade: "#b6c1d4",
  yolkChalk: "#fbdc7c",
  yolkSet: "#f7bd36",
  yolkSoft: "#ef9614",
  white: "#f7faff",
  whiteWarm: "#fffaf0",
  cream: "#f8e8c0",
  crisp: "#e2aa4c",
  brown: "#9a5618",
  burnt: "#6e3a10",
  yolkRim: "#e37f0c",
  yolk: "#f8a417",
  yolkTop: "#ffc336",
  yolkShine: "#fff3c0",
  pepper: "#3a2a20",
  chilli: "#b8361c",
  glint: "#ffffff",
} as const;

/** Soup bones and their broth. */
export const PAINT_BONES = {
  bone: "#f3e9d2",
  boneLight: "#fdf8ea",
  boneShade: "#d8c09a",
  gristle: "#f6e4da",
  blush: "#e3a596",
  marrow: "#cf7662",
  marrowDeep: "#a54a44",
  scrap: "#b9464a",
  scrapDeep: "#8c2c36",
  // Boiled bones are paler and greyer: the broth has taken what was in them.
  boiled: "#f7f0de",
  boiledShade: "#cdb892",
  boiledMarrow: "#b98a6a",
  broth: "#ecc662",
  brothLight: "#f7de90",
  brothDeep: "#d09a3a",
  fat: "#fff6cc",
  eye: "#f3d67e",
} as const;

/** The colour seen round the edge of the broth, on the floor of its pot. */
export const PAINT_BROTH_POT_FLOOR = "#d09a3a";

/** The shell of the raw egg. */
export const PAINT_TOY_EGG = { shell: "#ffe0b8" } as const;
