import { test } from "./support/fixtures";
import { playRamenMatch } from "./support/ramenMatch";

// A small window: software WebGL renders every page on the CPU; fewer pixels keep the frame rate
// (which paces the 60 Hz input steps) up.
test.use({ viewport: { width: 320, height: 180 } });

test("3 players serve a ramen by key presses, see the score, finish and play again", async ({
  openPlayer,
}) => {
  test.setTimeout(240_000);
  await playRamenMatch(openPlayer, 3);
});
