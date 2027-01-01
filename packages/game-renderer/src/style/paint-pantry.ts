/** The colours of the hand-painted pantry: bread, rice, noodles, rice paper and curry (`ingredients/pantry/paint`). */

/** The banh mi loaf, as it is baked and as it is grilled. */
export const PAINT_BREAD = {
  flour: "#f0dcae",
  straw: "#f2cc84",
  gold: "#e6ab54",
  crust: "#d08e3c",
  baked: "#b06e28",
  ear: "#8a4712",
  glow: "#f7d58c",
  crumbEdge: "#e9b866",
  crumb: "#f6dca6",
  crumbLight: "#fcefcf",
  hole: "#dcb878",
  dust: "#f8e8c4",
  blister: "#9c5418",
  // Grilled: the same loaf a good deal deeper, its slashes toasted gold, near-black bars where it lay on the grill.
  toastUnder: "#d29a50",
  toastStraw: "#cf8a3a",
  toastGold: "#b96f24",
  toastCrust: "#9a5216",
  toastBaked: "#6e360e",
  toastEar: "#4a2008",
  toastGlow: "#f0b45e",
  toastCrumb: "#f0c67a",
  toastCrumbLight: "#fbe3ac",
  bar: "#1c0d07",
  scorch: "#4e2409",
} as const;

/** Rice, steamed and fried, and the open sack it comes in. */
export const PAINT_RICE = {
  // Whites painted cool, their shade blue-grey: the kitchen's key light is warm and turns a plain white cream.
  bright: "#f6faff",
  white: "#e9f2ff",
  shade: "#b3c4e0",
  deep: "#8598ba",
  fried: "#f9e19a",
  friedBright: "#fff3c4",
  friedShade: "#e2ad49",
  friedDeep: "#b8802c",
  // The sack: rough tan cloth with a printed mark, a red cord, a wooden scoop.
  cloth: "#bfa685",
  clothLight: "#e0d2b4",
  clothDark: "#8f7653",
  clothDeep: "#5e4a30",
  thread: "#efe4c8",
  print: "#b4483a",
  cord: "#c4372a",
  cordDark: "#8e2219",
  cordLight: "#ec6a52",
  wood: "#9c6430",
  woodLight: "#c99454",
  woodDark: "#643a18",
} as const;

/** The noodles of both kinds, dry and cooked: from the lightest tone to the deepest. */
export const PAINT_NOODLE = {
  rice: {
    // Whites painted cool, their shade blue-grey: the kitchen's key light is warm and turns a plain white cream.
    dry: { light: "#eef3f8", mid: "#dbe4ee", shade: "#a3b1c8", deep: "#74839f" },
    cooked: { light: "#f2f8ff", mid: "#dfeafa", shade: "#aabddc", deep: "#7d92b6" },
  },
  wheat: {
    dry: { light: "#f7d468", mid: "#edbd48", shade: "#c98c22", deep: "#9a5f10" },
    cooked: { light: "#ffec9e", mid: "#fbd664", shade: "#dc9f30", deep: "#a96f16" },
  },
} as const;

/** The paper band round the skein of dry rice noodles. */
export const PAINT_NOODLE_BAND = {
  blue: "#3e6fd8",
  blueLight: "#77a2f4",
  blueDeep: "#27479a",
  paper: "#f2f3ee",
} as const;

/** Sheets of rice paper and the rolls wrapped in them. */
export const PAINT_RICE_PAPER = {
  // Frosted and a little green-grey: that is what tells a sheet from white noodles and rice.
  sheet: "#c9e3ea",
  sheetLight: "#def2f8",
  sheetShade: "#a3c6cc",
  rim: "#f3fcff",
  gap: "#7d979b",
  deep: "#5a7378",
  weaveDeep: "#5d8784",
  weaveLight: "#a6c6c2",
} as const;

/** The block of curry roux in its foil, and the sauce it melts into. */
export const PAINT_CURRY = {
  // The block of roux: mustard gold, darker in its scores and down its sides.
  roux: "#dd9f1f",
  rouxLight: "#f0bd42",
  rouxShine: "#f9d97c",
  rouxShade: "#bd7c14",
  rouxDeep: "#8c560c",
  rouxFoot: "#683c08",
  speck: "#5a3208",
  chilli: "#b8401a",
  // Foil painted cool: the kitchen's warm light would turn a grey silver into paper.
  foil: "#bccdea",
  foilLight: "#eef5ff",
  foilShade: "#7389b0",
  foilDeep: "#42557a",
  // The sauce: brown-orange, lighter where it is stirred, cooked darker at its edge.
  sauce: "#b95f16",
  sauceLight: "#d6842a",
  sauceGold: "#eaa53c",
  sauceDeep: "#8a3f0c",
  sauceEdge: "#5e2806",
  cream: "#ffe2a8",
} as const;
