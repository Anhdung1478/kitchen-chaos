import type { ThemePalette } from "../../style/palette.js";

/*
 * Every colour of the Busy Street: this file and style/palette.ts are the only ones that may name one. The low sun is
 * warm, so the greys are mixed a little blue to come out grey.
 */

/** The theme's entry of THEMES (style/palette.ts), for tiles and stations. */
export const THEME: ThemePalette = {
  floorA: 0xc6cad2,
  floorB: 0xb9bec8,
  floorSide: 0x8d929c,
  ground: 0xa9aeb8,
  wallBody: 0xb08a72,
  wallTrim: 0xd3cfc8,
  counterBody: 0x5e84a6,
  counterTop: 0x9ab2c6,
  counterPanel: 0x4a6c8c,
  stoveBody: 0xd7dde4,
  // PALETTE.gold: the serving window is the same yellow in every theme.
  servingTop: 0xe0b43a,
  crateWood: 0xb7773f,
  accentA: 0xd9523f,
  accentB: 0x4f9fb8,
  background: 0x8b8578,
};

/** The theme's entry of LIGHTING_COLORS (style/palette.ts). */
export const LIGHT: { key: number; sky: number; ground: number; fog: number | null } = {
  key: 0xffd094,
  sky: 0xf4f0ff,
  ground: 0xa39aa0,
  fog: null,
};

/** The colours of the theme's own models. */
export const COLORS = {
  // The ground.
  insetRed: 0xc58a78,
  insetTeal: 0x86aeb4,
  tactile: 0xd9b25c,
  asphalt: 0x565e6c,
  roadPaint: 0xe9e8e4,
  arrowPaint: 0x9aa1ad,
  kerb: 0xc9ccd2,

  // Walls and gates.
  planter: 0xb27a5e,
  planterRim: 0xd6b39c,
  soil: 0x5d4a40,
  leaf: 0x5d9470,
  leafLight: 0x7fb083,
  leafDark: 0x47795c,
  blossomPink: 0xe58fa5,
  blossomYellow: 0xf0cf6a,
  blossomWhite: 0xf6f0e6,
  barrierRed: 0xc47a68,
  barrierWhite: 0xddd3c6,
  bollard: 0x55606f,
  bollardBand: 0xf0d27a,
  rope: 0xcf4a3e,

  // House fronts.
  wallOchre: 0xe3b86c,
  wallMint: 0xa9c8b4,
  wallRose: 0xd9a295,
  wallCream: 0xe9dcc0,
  wallBlue: 0x9db7cb,
  wallClay: 0xc98a68,
  trim: 0xf1e8d8,
  shutterGreen: 0x4c8272,
  shutterBlue: 0x4f7796,
  shutterBrown: 0x85604a,
  door: 0x6f4f40,
  dark: 0x3d4450,
  scarf: 0xd1584a,
  roofTile: 0xb5654d,
  iron: 0x4a4f59,
  awningRed: 0xd35f4c,
  awningTeal: 0x5aa1a0,
  awningYellow: 0xe6b550,
  awningWhite: 0xf5eee0,
  signNavy: 0x35506b,
  signRed: 0xb8463c,
  signGreen: 0x3f7462,
  signCream: 0xf5ebd4,

  // Street furniture.
  concrete: 0xb9b6b0,
  cable: 0x4a4a52,
  transformer: 0x8e979f,
  wood: 0xb98558,
  woodDark: 0x8a5f42,
  stoolBlue: 0x5089b8,
  stoolRed: 0xd6604e,
  tyre: 0x3a3c44,
  spoke: 0xc9ced6,
  bikeGreen: 0x4f9484,
  bikeRed: 0xc85748,
  bikeBlue: 0x567fae,
  leather: 0x7a5240,

  // Walkers.
  skinLight: 0xf4c9a6,
  skinTan: 0xdba27c,
  eye: 0x33303a,
  shoe: 0x4b4650,
  shopperDress: 0xc77f9d,
  shopperHem: 0xf1d9df,
  shopperTop: 0xf0dfd2,
  shopperHair: 0x50383c,
  bagTeal: 0x4fa6a0,
  bagMustard: 0xe2ac4a,
  bagBand: 0xf7efe0,
  bagTissue: 0xfaf4ea,
  porterShirt: 0x8d9a6c,
  porterTrousers: 0x5f5a5c,
  porterCap: 0x5c6b4d,
  porterStrap: 0x6b4a38,
  boxLight: 0xd3a470,
  boxDark: 0xbb8855,
  boxTape: 0xeedcb8,
  touristShirt: 0x6fb2c6,
  touristDot: 0xf7efd9,
  touristShorts: 0xcdb48c,
  straw: 0xecd08f,
  strawShade: 0xd9b56e,
  hatBand: 0xcf5c4b,
  pack: 0xd9743f,
  packDark: 0xb25a30,
  camera: 0x34363e,
  lens: 0x9fc4d6,

  // Vehicles.
  vanBody: 0x4aa3a8,
  vanRoof: 0xf4ecdc,
  vanStripe: 0xf0b750,
  vanRib: 0xddd2bd,
  glass: 0x3b4d5e,
  glassShine: 0x7f9db0,
  bumper: 0xd5dae0,
  headlamp: 0xfff0b8,
  tail: 0xd6463c,
  hub: 0xf2efe8,
  hubMark: 0x6a717c,
  scooterBody: 0xe0704a,
  scooterPanel: 0xf6e8d2,
  seat: 0x54434a,
  sidecar: 0xe0704a,
  riderCoat: 0x5c6f9c,
  helmet: 0xf3c95a,
  dogFur: 0xe6c79a,
  dogEar: 0x9c6d49,

  // The car sign.
  post: 0x5a626e,
  signBox: 0xf2b632,
  signEdge: 0x3f454f,
  lampOff: 0x8f5f26,
  lampOn: 0xffdf5a,
  lampCore: 0xfffbe0,
  lampHalo: 0xd9361e,
} as const;
