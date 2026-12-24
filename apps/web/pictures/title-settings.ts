import type { ChefId, ModelKey } from "@kc/game-renderer";

/** One chef at the front: which, what they hold, where (tiles from the middle of the kitchen), and how they stand. */
export interface TitleChef {
  readonly chef: ChefId;
  readonly dish: ModelKey;
  readonly x: number;
  /** In front of the kitchen. */
  readonly z: number;
  /** Radians: which way they turn, and how the head leans. */
  readonly turn: number;
  readonly lean: number;
}

/** The picture behind the sign-in screens and the main menu: chefs at the night market, sharp. */
export const TITLE = {
  width: 2560,
  height: 1440,
  /** Drawn this many times larger and scaled down, for smooth edges. */
  supersample: 2,
  webpQuality: 0.93,
  camera: { fov: 30, at: [-4, 4.6, 13.4], look: [1.6, 1.5, -2.5] },
  chefScale: 1.6,
  /** The dishes are held this much lower than in a match, in tiles of the chef, so that every mouth shows. */
  dishLow: 0.07,
  chefs: [
    { chef: "tomato", dish: "dish:pho-bo", x: -4.55, z: 1.6, turn: 0.06, lean: 0.05 },
    { chef: "basil", dish: "dish:banh-mi", x: -2.9, z: 2.1, turn: -0.06, lean: -0.05 },
    { chef: "blueberry", dish: "dish:spring-rolls", x: -1.25, z: 1.6, turn: -0.16, lean: 0.05 },
    { chef: "mango", dish: "dish:ramen", x: 0.4, z: 2.1, turn: -0.3, lean: -0.05 },
  ] satisfies readonly TitleChef[],
  light: {
    /** Of the market's own. */
    key: 0.8,
    warm: { colour: 0xffe2bd, strength: 42, reach: 24, decay: 1.5, at: [-3.5, 4.5, 5.5] },
    lamps: [
      { colour: 0xffb46a, strength: 9, reach: 7, decay: 1.4, at: [-5.5, 2.3, -7.4] },
      { colour: 0xffb46a, strength: 9, reach: 7, decay: 1.4, at: [-1, 2.3, -7.4] },
      { colour: 0xffb46a, strength: 7, reach: 7, decay: 1.4, at: [4, 2.3, -7.4] },
    ],
    rim: { colour: 0x7fa8ff, strength: 40, reach: 20, decay: 1.6, at: [3, 5, -1] },
  },
  sky: {
    top: "#1b2350",
    roofs: "#3a2a5c",
    /** Where the roofs are, of the picture's height. */
    roofsAt: 0.42,
    moon: {
      at: [0.123, 0.092],
      radius: 0.05,
      colour: "#fff2c8",
      shade: "#f0d9a0",
      mark: "#efdcab",
      marks: [
        [-0.35, 0.3, 0.2],
        [0.2, 0.45, 0.11],
        [0.3, -0.15, 0.24],
        [-0.25, -0.42, 0.14],
        [0.02, 0.02, 0.08],
      ],
      glow: { reach: 1, alpha: 0.5 },
    },
    stars: { count: 40, seed: 11, lowest: 0.2, size: [0.0008, 0.0018], colour: "#fff6dc" },
    cloud: {
      colour: "#6a5a9c",
      at: [
        [0.16, 0.145, 0.3, 0.035, 0.34],
        [0.3, 0.075, 0.22, 0.02, 0.22],
        [0.5, 0.17, 0.3, 0.03, 0.22],
      ],
    },
  },
  /** Of the market's own colours, those too dark for a picture at this angle. */
  lift: [
    ["#241d2e", "#4a3560"],
    ["#2a1814", "#6d4030"],
  ],
  /** Paper lanterns: where they hang, in tiles of the kitchen, and how large. */
  lanterns: {
    scale: 1.35,
    at: [
      [1.05, 1.78, 1.6],
      [3.1, 1.78, 1.6],
      [5.2, 1.78, 1.6],
      [9.05, 1.78, 1.6],
      [11.1, 1.78, 1.6],
    ],
    /** The one that hangs over the serving windows already. */
    window: [8, 1.9, 1.4],
    glow: { colour: "#ff9a4d", radius: 0.75, alpha: 0.55 },
    bulb: { colour: "#ffc86a", radius: 0.22, alpha: 0.4 },
  },
  /** The steam over what boils: `size` in tiles. */
  steam: { colour: "#ffffff", alpha: 0.34, size: 0.55 },
  /** What stands on the counters and stoves, by its tile. */
  laid: [
    [3, 5, "dish:banh-mi-pork"],
    [5, 5, "dish:spring-rolls"],
    [4, 7, "dish:pho-bo"],
    [10, 5, "dish:ramen"],
    [12, 5, "dish:fried-rice"],
    [8, 7, "dish:rice-pork-egg"],
    [9, 3, "cookware:pot"],
    [10, 3, "cookware:pot"],
    [11, 3, "cookware:pan"],
  ],
  town: {
    rows: [
      {
        z: -18,
        seed: 5,
        from: -30,
        to: 60,
        gap: 1.8,
        height: [4.4, 6.1],
        colour: "#37356e",
        foot: "#4a3a72",
      },
      {
        z: -11,
        seed: 14,
        from: -18,
        to: 46,
        gap: 2.8,
        height: [3.3, 4.7],
        colour: "#2a2f5a",
        foot: "#4d3866",
      },
      {
        z: -5,
        seed: 3,
        from: -12,
        to: 15,
        gap: 3.6,
        height: [2.5, 3.2],
        colour: "#20254a",
        foot: "#4b3358",
      },
    ],
    shade: "#171a3c",
    /** The market lights the foot of the towers up to here. */
    glowUpTo: 3,
    /** From here on nothing draws the eye: the menu stands there. */
    calmFrom: 13,
    window: {
      size: [0.36, 0.5],
      pitch: [0.62, 0.78],
      lowest: 1.6,
      lit: [6, 10],
      colours: ["#ffcf6a", "#ffcf6a", "#ffb958", "#ffe3a0"],
    },
  },
  square: {
    from: [-16, -26],
    to: [44, 26],
    slab: [1.6, 1.1],
    gap: 0.05,
    y: -0.035,
    colours: ["#454a6c", "#4c5174"],
    joint: "#383c5e",
    pool: { at: [5.9, 13], radius: [4.9, 2.9], colour: "#ffb46a", strength: 0.6 },
  },
} as const;
