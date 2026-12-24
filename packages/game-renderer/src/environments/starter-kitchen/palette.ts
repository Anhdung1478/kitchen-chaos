/*
 * The colours of the garden round the Starter Kitchen: this file and style/palette.ts are the only ones of this folder
 * that may name one. The lawn itself is the theme's `ground`.
 */
export const GARDEN = {
  /** Every second strip of the lawn, mown the other way. */
  lawnStripe: 0x7cb65a,
  /** Lies under the floor, so that the joints between its tiles show sand. */
  sand: 0xcfa678,
  bush: [0x62ad55, 0x4f9a4a],
  flowers: [0xf6c445, 0xf07a6a, 0xffffff, 0xb48be0],
  trunk: 0x9b6a43,
  crown: [0x3f8f45, 0x56a651],
  fence: 0xfaf3e6,
  stones: [0xd4c7ad, 0xe6dcc6],
  tableWood: 0xc98f57,
  cloth: 0xe8423b,
} as const;
