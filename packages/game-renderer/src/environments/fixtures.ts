import type { IngredientId, LevelTheme } from "../keys.js";
import type { LevelLayout } from "../types.js";
import { layoutFromAscii } from "./ascii-layout.js";

export interface LevelFixture {
  readonly rows: readonly string[];
  readonly crates: Readonly<Record<string, IngredientId>>;
  readonly lanes?: LevelLayout["lanes"];
  readonly planks?: LevelLayout["planks"];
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
  // Of the new themes, one stage each with all the things that move in it (milestone 12, B7): rush hour (4-5), above
  // the clouds (5-5) and the crater kitchen (6-5).
  "busy-street": {
    rows: [
      "########H########",
      "#CbkuCBB.BBCceoC#",
      "#l.............r#",
      "#C.1.CC...CC.2.p#",
      "#X.3.........4.v#",
      "H:::::::::::::::H",
      "H:::::::::::::::H",
      "H...............H",
      "#T.............G#",
      "#CUUFFCP.COCKDGC#",
      "########H########",
    ],
    crates: {
      b: "bread",
      k: "pork",
      u: "cucumber",
      c: "carrot",
      e: "egg",
      o: "onion",
      l: "lettuce",
      r: "rice",
      p: "rice-paper",
      v: "rice-noodles",
    },
    lanes: [
      { axis: "x", at: 5, direction: 1, vehicle: "van" },
      { axis: "x", at: 6, direction: -1, vehicle: "scooter" },
    ],
  },
  "sky-balloons": {
    rows: [
      "~~~~~~~~~~~~~~~~~",
      "~~~#hesCBBfjl#~~~",
      "~~~p.........v~~~",
      "~~~C...1.4...C~~~",
      "~~~~~~+~~~+~~~~~~",
      "~~~~~~+~~~+~~~~~~",
      "~#UUU#+~~~+#PWC#~",
      "~M...2.~~~.3...O~",
      "~M.....+++.....K~",
      "~#ngXC#~~~#CDTC#~",
      "~~~~~~~~~~~~~~~~~",
    ],
    crates: {
      n: "soup-bones",
      e: "egg",
      g: "wheat-noodles",
      v: "rice-noodles",
      h: "chicken",
      s: "shrimp",
      f: "beef",
      j: "herbs",
      l: "lettuce",
      p: "rice-paper",
    },
    planks: [
      { pivot: { x: 6, y: 4 }, length: 3 },
      { pivot: { x: 10, y: 4 }, length: 3 },
      { pivot: { x: 7, y: 8 }, length: 3 },
    ],
  },
  "volcano-rim": {
    rows: [
      "#################",
      "#CbkelCBBCrucoCC#",
      "#...............#",
      "#.1...~~~~~...2.#",
      "#y..~~.....~~..G#",
      "#h.....CXC.....G#",
      "#t..~~.....~~..C#",
      "#.3...~~~~~...4.#",
      "#...............#",
      "#CUUFFCPCOCKDTCC#",
      "#################",
    ],
    crates: {
      b: "bread",
      k: "pork",
      e: "egg",
      l: "lettuce",
      r: "rice",
      u: "cucumber",
      c: "carrot",
      o: "onion",
      y: "curry-block",
      h: "chicken",
      t: "potato",
    },
  },
  "test-kitchen": TEST_KITCHEN,
};

/** The layout of a theme's fixture, with its lanes and planks. */
export function fixtureLayoutOf(theme: LevelTheme): LevelLayout {
  const fixture = LEVEL_FIXTURES[theme];
  return layoutFromAscii(theme, fixture.rows, fixture.crates, fixture);
}
