/** The colours of the painted carrot, cucumber, lettuce, herbs and potato, read through `tones` (`paint.ts`). */

export const CARROT_PAINT = {
  crown: "#8a4a14",
  deep: "#d4500c",
  body: "#ee6f1a",
  light: "#f88f2e",
  tip: "#f6a54a",
  groove: "#9a3204",
  streak: "#ffb660",
  ring: "#e2691a",
  flesh: "#f98a26",
  fleshLight: "#fca040",
  coreEdge: "#e77a1c",
  core: "#fdbd52",
  heart: "#fed57e",
  leafDark: "#2c7a2a",
  leaf: "#4a9c30",
  leafTip: "#8cc544",
  rib: "#b4d670",
  stalk: "#9cc45a",
} as const;

/** The colours of boiled carrot: deeper and redder, the core amber instead of pale yellow. */
export const BOILED_PAINT = {
  deep: "#b43c08",
  body: "#d4520e",
  ring: "#c9480c",
  flesh: "#e8641a",
  fleshLight: "#f27a22",
  coreEdge: "#d95c14",
  core: "#faa63a",
  heart: "#ffc560",
} as const;

/** The cucumber's colours, of the whole one and of its slices. */
export const CUCUMBER_PAINT = {
  deep: "#22702c",
  skin: "#2f8a34",
  skinLight: "#55a83c",
  stripe: "#a8d868",
  bloom: "#c8dc7a",
  wart: "#7fbf52",
  ring: "#a9d678",
  flesh: "#e2f2ba",
  seedBed: "#aad67c",
  seed: "#fbfde6",
  shine: "#8fd07a",
  /** The dry scar of the blossom. */
  scar: "#d9c98a",
} as const;

/** Lettuce is the light, yellow green of the set: herbs are the dark cool one, cucumber the striped one. */
export const LETTUCE_PAINT = {
  heart: "#d6f29c",
  pale: "#b6e472",
  fresh: "#98d644",
  green: "#70bc30",
  deep: "#4c9e28",
  frill: "#3f8e2a",
  rim: "#c2e87c",
  rib: "#f0fae0",
  under: "#3a7f26",
} as const;

/** Herbs are the cool, dark green of the set: lettuce is the light yellow green, cucumber the striped one. */
export const HERBS_PAINT = {
  shade: "#124c2e",
  deep: "#196336",
  leaf: "#26823e",
  light: "#3fa248",
  young: "#6cc058",
  vein: "#a4dc86",
  stem: "#74b850",
  stemPale: "#a8d472",
  stemCut: "#d4ea9c",
  string: "#eadbb4",
  stringShade: "#c9b184",
  // Chopped, as a garnish on a dish: cooler still, from dark to light, so that it shows on an amber broth.
  choppedShade: "#145a38",
  choppedDeep: "#1f7a46",
  chopped: "#2f9e58",
  choppedLight: "#5cc878",
  choppedTip: "#98e6a0",
} as const;

/**
 * The heap of chopped herbs on a counter: the same five tones, lighter and fresher than on a dish. The painted light
 * darkens a heap, and it has to show on the dark jade counter of the night market.
 */
export const HERBS_HEAP_PAINT = {
  choppedShade: "#1f7a3a",
  choppedDeep: "#38a446",
  chopped: "#6ccc54",
  choppedLight: "#a8ea70",
  choppedTip: "#d6f8a8",
} as const;

export const POTATO_PAINT = {
  skinDeep: "#80542c",
  skin: "#a87846",
  skinLight: "#c49a68",
  glow: "#d6b080",
  eye: "#573519",
  eyeRim: "#7c4e26",
  speck: "#7a4f26",
  // Raw flesh: a cool cream, because the kitchen's warm light turns a warm one beige.
  flesh: "#fbf3cc",
  fleshDeep: "#f1e0a2",
  fleshRing: "#e3cd88",
  // Boiled: butter yellow, floury and pale where it breaks.
  boiled: "#fbecb2",
  boiledLight: "#fffbe2",
  boiledDeep: "#f2d06c",
  boiledCrack: "#dcb45e",
  boiledSkin: "#e2c088",
} as const;
