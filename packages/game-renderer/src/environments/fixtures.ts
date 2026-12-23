import type { IngredientId, LevelTheme } from "../keys.js";

export interface LevelFixture {
  readonly rows: readonly string[];
  readonly crates: Readonly<Record<string, IngredientId>>;
}

/** The content package's 8 x 6 test kitchen. */
const TEST_KITCHEN: LevelFixture = {
  rows: ["########", "##nU.O##", "#g1..4e#", "#K3.2.T#", "##WBhD##", "########"],
  crates: { n: "soup-bones", g: "wheat-noodles", e: "egg", h: "chicken" },
};

/**
 * The levels as ASCII (legend in game-design.md §4), copied from the content package's level data, which the renderer
 * may not import: for tests and the gallery only. The game builds its layouts from game-core's level runtime.
 */
export const LEVEL_FIXTURES: Readonly<Record<LevelTheme, LevelFixture>> = {
  "starter-kitchen": {
    rows: [
      "##############",
      "#CbkuCOOCreCC#",
      "#C..........C#",
      "#c.1......2.U#",
      "#B...CCCC...F#",
      "#B...CCCC...G#",
      "#C.3......4.G#",
      "#T..........C#",
      "#CPCKCDCXCCCC#",
      "##############",
    ],
    crates: { b: "bread", k: "pork", u: "cucumber", c: "carrot", r: "rice", e: "egg" },
  },
  "night-market": {
    rows: [
      "################",
      "#CbkucCOOCfhnvC#",
      "#1............2#",
      "#..BBGG..UUMM..#",
      "#p............l#",
      "#s.CCCC..CCCC.g#",
      "#C.3........4.C#",
      "#K.CC..CC..BB.T#",
      "#D............W#",
      "#CPCCXCCCCCCCCC#",
      "################",
    ],
    crates: {
      b: "bread",
      k: "pork",
      u: "cucumber",
      c: "carrot",
      f: "beef",
      h: "herbs",
      n: "soup-bones",
      v: "rice-noodles",
      p: "rice-paper",
      s: "shrimp",
      l: "lettuce",
      g: "chicken",
    },
  },
  "floating-restaurant": {
    rows: [
      "#################",
      "#CngehrC~CUUUMOC#",
      "#t......C......C#",
      "#C.BB.1.~.2....K#",
      "#y......C..CC..D#",
      "#p......=..CC..W#",
      "#s.BB.3.~.4....P#",
      "#l......C......T#",
      "#CvkCCCC~CUMGXCC#",
      "#################",
    ],
    crates: {
      n: "soup-bones",
      g: "wheat-noodles",
      e: "egg",
      h: "chicken",
      r: "rice",
      t: "potato",
      y: "curry-block",
      p: "rice-paper",
      s: "shrimp",
      l: "lettuce",
      v: "rice-noodles",
      k: "pork",
    },
  },
  // The new themes stand in the test kitchen until they have stages of their own.
  "busy-street": TEST_KITCHEN,
  "sky-balloons": TEST_KITCHEN,
  "volcano-rim": TEST_KITCHEN,
  "test-kitchen": TEST_KITCHEN,
};
