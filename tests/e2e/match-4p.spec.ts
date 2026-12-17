import { test } from "./support/fixtures";
import { playRamenMatch } from "./support/ramenMatch";

// A small window: software WebGL renders every page on the CPU; fewer pixels keep the frame rate
// (which paces the 60 Hz input steps) up. 480 × 270 is the largest size that keeps four pages well
// under the helpers' frame limit here (about 100–145 ms against 200; 640 × 360 reached ~200).
test.use({ viewport: { width: 480, height: 270 } });

test("4 players serve a ramen by key presses, see the score, finish and play again", async ({
  openPlayer,
}) => {
  test.setTimeout(240_000);
  // Low graphics quality: since the Milestone 5 scene work, four software-GL pages at medium
  // measured 185–238 ms per frame while the pot boils, over the walk's 200 ms limit. Two and three
  // players keep the default (medium).
  await playRamenMatch(openPlayer, 4, { quality: "low" });
});
