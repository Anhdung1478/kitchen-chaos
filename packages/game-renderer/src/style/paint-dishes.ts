/**
 * The colours the dishes need besides those of the pieces they are made of (`dishes/`), read through `tones`
 * (`paint.ts`).
 */

/** The clear amber broth of pho, the deepest of the soups at its rim, bright where it is shallow. */
export const PAINT_PHO_BROTH = {
  light: "#f0b84a",
  mid: "#dc9a30",
  deep: "#a3600f",
  fat: "#f9de92",
  eye: "#eeb04a",
} as const;

/** The cloudy tan broth of ramen, paler and milkier than the amber of pho. */
export const PAINT_RAMEN_BROTH = {
  light: "#f2d9ae",
  mid: "#e6c08c",
  deep: "#b07a48",
  fat: "#fbeccb",
  eye: "#e8c48e",
} as const;

/** What the noodles of ramen are taken towards: egg yellow, so that they stand off their tan broth. */
export const PAINT_RAMEN_NOODLES = "#ffd25c";
