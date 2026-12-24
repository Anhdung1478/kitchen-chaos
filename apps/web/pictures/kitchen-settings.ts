import type { ChefActivity, ChefId, LiquidKind, ModelKey, WalkerPose } from "@kc/game-renderer";
import type { ChapterId } from "./backdrop";

/** A chef in the picture: where (the middle of its tile is .5), which way (grid direction), and what they do. */
export interface KitchenChef {
  readonly chef: ChefId;
  readonly at: readonly [x: number, y: number];
  readonly towards: readonly [x: number, y: number];
  readonly holds?: ModelKey;
  readonly does?: ChefActivity;
}

export interface KitchenShot {
  /** The point of the floor in the middle of the picture, and how many tiles the picture is wide. */
  readonly look: readonly [x: number, y: number];
  readonly across: number;
  readonly chefs: readonly KitchenChef[];
  /** What lies on stations besides the cookware, by tile: three dishes, and food on boards, grills and in pans. */
  readonly laid: readonly (readonly [x: number, y: number, key: ModelKey])[];
  /** Pots with something in them, by tile. */
  readonly full?: readonly (readonly [x: number, y: number, liquid: LiquidKind])[];
  readonly walkers?: readonly WalkerPose[];
  /** How far along its lane each vehicle is. */
  readonly cars?: readonly number[];
  /** The way each turning plank points, a quarter turn at a time, and whether it can be walked. */
  readonly planks?: readonly (readonly [quarters: number, joined: boolean])[];
}

/** The pictures of the kitchens in the lobby: sharp, as a match shows them. */
export const KITCHEN = {
  width: 800,
  height: 450,
  /** Drawn this many times larger and scaled down, for smooth edges. */
  supersample: 4,
  webpQuality: 0.92,
  /** The moment the kitchen's own movements are held at, in seconds. */
  moment: 1.3,
} as const;

/**
 * Per chapter. The lobby cuts strips off the top and the bottom of the picture and lays the floor
 * plan over its lower right: what matters is in the left two thirds, near the middle line.
 */
export const KITCHEN_SHOTS: Readonly<Record<ChapterId, KitchenShot>> = {
  "starter-kitchen": {
    look: [11.2, 3.2],
    across: 12,
    chefs: [
      { chef: "tomato", at: [8, 3.1], towards: [0.1, 1] },
      { chef: "basil", at: [10.8, 4.2], towards: [0.6, 1], holds: "dish:banh-mi-egg" },
    ],
    laid: [
      [8, 1, "dish:banh-mi-pork-cucumber"],
      [6, 4, "dish:rice-egg"],
      [8, 5, "dish:fried-rice-carrot"],
      [12, 4, "ingredient:egg:cooked:fry"],
      [12, 5, "ingredient:pork:cooked:grill"],
      [12, 6, "ingredient:bread:cooked:grill"],
    ],
    full: [[12, 3, "rice"]],
  },
  "night-market": {
    look: [7.4, 2.75],
    across: 12.5,
    chefs: [
      { chef: "blueberry", at: [4.5, 4.4], towards: [0.1, 1] },
      { chef: "mango", at: [7.6, 3.1], towards: [-0.2, 1], holds: "dish:pho-bo" },
    ],
    laid: [
      [3, 5, "dish:banh-mi"],
      [5, 5, "dish:pho-chicken-herbs"],
      [6, 5, "dish:spring-rolls"],
      [5, 3, "ingredient:pork:cooked:grill"],
      [6, 3, "ingredient:bread:cooked:grill"],
    ],
    full: [
      [9, 3, "broth"],
      [10, 3, "broth"],
    ],
  },
  "floating-restaurant": {
    look: [4.15, 2.6],
    across: 11.5,
    chefs: [
      { chef: "taro", at: [3.1, 4.7], towards: [0.2, 1], holds: "dish:ramen" },
      { chef: "tomato", at: [5.4, 3.1], towards: [-0.2, 1] },
    ],
    laid: [
      [1, 1, "dish:curry-rice"],
      [1, 3, "dish:spring-rolls"],
      [7, 1, "dish:ramen-shrimp-egg"],
      [3, 3, "ingredient:shrimp:raw"],
    ],
  },
  "busy-street": {
    look: [6.8, 3.85],
    across: 12.5,
    chefs: [
      { chef: "basil", at: [3.6, 3.4], towards: [0.2, 1], holds: "dish:banh-mi" },
      { chef: "peach", at: [7.5, 3.1], towards: [0.1, 1] },
    ],
    laid: [
      [5, 3, "dish:rice-pork-egg"],
      [6, 3, "dish:fried-rice"],
      [5, 1, "dish:rolls-pork-noodles"],
    ],
    walkers: [{ look: "shopper", x: 8.5, y: 4.6, angle: Math.PI / 2, walked: 4.6 }],
    cars: [3.6, 10.5],
  },
  "sky-balloons": {
    look: [6.4, 3.9],
    across: 15.4,
    chefs: [
      { chef: "mango", at: [7.4, 3.2], towards: [0.1, 1], holds: "dish:pho-bo" },
      { chef: "blueberry", at: [5, 2.9], towards: [0.3, 1] },
    ],
    laid: [
      [3, 3, "dish:ramen"],
      [7, 1, "dish:rolls-shrimp-lettuce"],
      [13, 3, "dish:pho-chicken-herbs"],
    ],
    full: [
      [2, 6, "broth"],
      [3, 6, "broth"],
    ],
    planks: [
      [1, true],
      [0, false],
      [3, true],
    ],
  },
  "volcano-rim": {
    look: [7.6, -0.15],
    across: 14.6,
    chefs: [
      { chef: "peach", at: [4.4, 2.6], towards: [0.2, 1], holds: "dish:curry-rice" },
      { chef: "taro", at: [7.8, 2.6], towards: [-0.1, 1] },
    ],
    laid: [
      [1, 1, "dish:fried-rice"],
      [6, 1, "dish:rice-pork-egg"],
      [9, 1, "dish:banh-mi-pork-egg"],
    ],
  },
};
