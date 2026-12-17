import type { IngredientId, LevelId } from "../keys.js";

export interface LevelFixture {
  readonly rows: readonly string[];
  readonly crates: Readonly<Record<string, IngredientId>>;
}

/**
 * The levels as ASCII (legend in game-design.md §4), copied from the content package's level data, which the renderer
 * may not import: for tests and the gallery only. The game builds its layouts from game-core's level runtime.
 */
export const LEVEL_FIXTURES: Readonly<Record<LevelId, LevelFixture>> = {
  "starter-kitchen": {
    rows: [
      "##############",
      "#CbkuCOOCreoC#",
      "#C..........C#",
      "#c.1......2.U#",
      "#B...CCCC...F#",
      "#B...CCCC...G#",
      "#C.3......4.G#",
      "#T..........C#",
      "#CPCKCDCXCCCC#",
      "##############",
    ],
    crates: { b: "bread", k: "pork", u: "cucumber", c: "carrot", r: "rice", e: "egg", o: "onion" },
  },
  "night-market": {
    rows: [
      "################",
      "#CbkucCOOCfhnvC#",
      "#1............2#",
      "#C.BBGG..UUMM.C#",
      "#p............l#",
      "#s.CCCC..CCCC.C#",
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
    },
  },
  "floating-restaurant": {
    rows: [
      "#################",
      "#CngehrC~CUUUMOC#",
      "#t......C......C#",
      "#c.BB.1.~.2....K#",
      "#y......C..CC..D#",
      "#p......=..CC..W#",
      "#s.BB.3.~.4....P#",
      "#l......C......T#",
      "#CvCCCCC~CUMCXCC#",
      "#################",
    ],
    crates: {
      n: "soup-bones",
      g: "wheat-noodles",
      e: "egg",
      h: "chicken",
      r: "rice",
      t: "potato",
      c: "carrot",
      y: "curry-block",
      p: "rice-paper",
      s: "shrimp",
      l: "lettuce",
      v: "rice-noodles",
    },
  },
  /** The content package's 8 x 6 test kitchen. */
  "test-kitchen": {
    rows: ["########", "##nU.O##", "#g1..4e#", "#K3.2.T#", "##WBhD##", "########"],
    crates: { n: "soup-bones", g: "wheat-noodles", e: "egg", h: "chicken" },
  },
};
