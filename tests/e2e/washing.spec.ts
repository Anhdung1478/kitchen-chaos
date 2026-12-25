import type { Page } from "@playwright/test";
import { registerNewAccount } from "./support/accounts";
import { unexpectedConsoleProblems } from "./support/console";
import { debugMatch, type DebugMatch } from "./support/debug";
import { expect, test } from "./support/fixtures";
import { assertFrameRate, meanFrameMs } from "./support/frames";
import { contentsOf, heldBy, itemOn, type Chef } from "./support/kitchen";
import { chefsBySpawn, cookRamenSooner } from "./support/ramen";
import { startMatch, waitForPhase } from "./support/rooms";

// Where the dishes are, in the test kitchen (its plan is in support/ramen.ts): washed ones come to the
// rack beside the sink and are taken from there, and the last bowl of a stack takes food where it
// stands. A small window, as in the match specs, keeps software WebGL fast enough for the chefs.
test.use({ viewport: { width: 480, height: 270 } });

/** The clean bowls on the rack and on the stack. */
function cleanBowls(m: DebugMatch): { rack: number; stack: number } {
  const on = (type: string) => m.stations.find((s) => s.type === type)?.bowls;
  return { rack: on("dish-rack") ?? -1, stack: on("bowl-stack") ?? -1 };
}

/** The count a player reads over the bowls of a station; null when it shows none. */
async function countOver(page: Page, on: "rack" | "stack"): Promise<string | null> {
  const label = page.locator(`[data-testid^="${on}-"][data-testid$="-bowl"]`);
  return (await label.count()) === 0 ? null : label.innerText();
}

/**
 * Lets every page draw the kitchen for a second, for its first frame can take that long, and then holds
 * the next second to the helpers' frame limit.
 */
async function drawsSteadily(pages: readonly Page[]): Promise<void> {
  await Promise.all(pages.map((page) => meanFrameMs(page)));
  const frames = await Promise.all(pages.map((page) => meanFrameMs(page)));
  test.info().annotations.push({ type: "frame-ms", description: `start: ${frames.join(" ")}` });
  frames.forEach((ms, i) => assertFrameRate(ms, `client ${i} at the start of the match`));
}

function report(chefs: readonly Chef[]): void {
  test.info().annotations.push({
    type: "washing-log",
    description: chefs.flatMap((c) => [...c.frames, ...c.repeats, ...c.log]).join("\n"),
  });
}

test("a washed bowl comes to the rack beside the sink, and a chef takes it from there", async ({
  openPlayer,
}) => {
  test.setTimeout(150_000);
  const players = [await openPlayer(), await openPlayer()];
  for (const player of players) {
    await registerNewAccount(player.page);
    // The logged-out session check on the register page answers 401 (a console error).
    player.consoleProblems.length = 0;
  }
  const pages = players.map((p) => p.page);
  await startMatch(pages[0]!, [pages[1]!], { levelId: "test-kitchen" });
  for (const page of pages) await waitForPhase(page, "playing", 20_000);
  await drawsSteadily(pages);
  const chefs = await chefsBySpawn(pages);
  // Chef 1 ends in front of the dirty return, chef 2 at the window.
  const [washer, cook] = [chefs[0]!, chefs[1]!];
  const m = await washer.state();
  expect(cleanBowls(m)).toEqual({ rack: 0, stack: 2 });
  try {
    await cookRamenSooner(washer, cook);
    expect(cleanBowls(await washer.state())).toEqual({ rack: 0, stack: 1 });
    // While the dirty bowl is on its way back, the cook goes to the rack: the match is short.
    const cookAtRack = async () => {
      await cook.walk([4, 2], [3, 2], [2, 2]);
      await cook.face("left");
    };
    const dirtyBowl = async () => {
      await washer.face("down");
      await washer.waitFor(
        "the dirty bowl",
        (now) => now.stations.some((s) => s.type === "dirty-return" && s.bowls === 1),
        12_000,
      );
    };
    await Promise.all([cookAtRack(), dirtyBowl()]);
    await washer.interact(
      "takes the dirty bowl",
      (now) => heldBy(now, washer.slot)?.def === "dirty-stack",
    );
    await washer.walk([2, 3]);
    await washer.face("left");
    await washer.interact("puts it into the sink", (now) => heldBy(now, washer.slot) === null);
    await washer.holdPrep("the bowl washed", (now) => cleanBowls(now).rack === 1);

    // On the rack, not on the stack; every player reads it there.
    expect(cleanBowls(await washer.state())).toEqual({ rack: 1, stack: 1 });
    for (const page of pages) {
      await expect.poll(() => countOver(page, "rack"), { timeout: 3_000 }).toBe("×1");
      expect(await countOver(page, "stack")).toBe("×1");
    }

    await expect(cook.page.getByTestId("hud-prompt")).toContainText("Take a Bowl");
    await cook.interact("takes the clean bowl from the rack", (now) => {
      return heldBy(now, cook.slot)?.def === "bowl" && cleanBowls(now).rack === 0;
    });
    expect(cleanBowls(await cook.state())).toEqual({ rack: 0, stack: 1 });
    await expect.poll(() => countOver(cook.page, "rack"), { timeout: 3_000 }).toBeNull();
    // The labels go with the match: it still runs.
    expect((await debugMatch(cook.page))?.phase).toBe("playing");
  } finally {
    report(chefs);
  }
  expect(unexpectedConsoleProblems(players), "console errors or warnings").toEqual([]);
});

test("the last bowl of a stack takes food where it stands", async ({ openPlayer }) => {
  test.setTimeout(120_000);
  const player = await openPlayer();
  const { page } = player;
  await registerNewAccount(page);
  player.consoleProblems.length = 0;
  await startMatch(page, [], { levelId: "test-kitchen" });
  await waitForPhase(page, "playing", 20_000);
  await drawsSteadily([page]);
  const [chef] = await chefsBySpawn([page]);
  if (chef === undefined) throw new Error("no chef");
  const holds = (def: string) => (m: DebugMatch) => heldBy(m, chef.slot)?.def === def;
  const inPot = (m: DebugMatch) => contentsOf(m, itemOn(m, 3, 1));
  try {
    // Noodles on the boil.
    await chef.walk([4, 2]);
    await chef.face("up");
    await chef.interact("takes wheat noodles", holds("wheat-noodles"));
    await chef.walk([3, 2]);
    await chef.face("up");
    await chef.interact("noodles into the pot", (m) => inPot(m).length === 1);
    // One bowl off the stack and onto the crate of bones: the stack has its last one.
    await chef.walk([3, 3], [2, 3]);
    await chef.face("down");
    await chef.interact("takes a bowl", holds("bowl"));
    await chef.walk([2, 2]);
    await chef.face("up");
    await chef.interact("puts it on a crate", (m) => itemOn(m, 2, 1)?.def === "bowl");
    expect(cleanBowls(await chef.state()).stack).toBe(1);
    // The pot goes to the bowl, not the bowl to the pot.
    await chef.walk([3, 2]);
    await chef.face("up");
    await chef.waitFor("the noodles cooked", (m) => inPot(m)[0]?.state === "cooked");
    await chef.interact("takes the pot", holds("pot"));
    await chef.walk([3, 3], [2, 3]);
    await chef.face("down");
    await chef.interact("pours the noodles into the last bowl", (m) => {
      const bowl = itemOn(m, 2, 4);
      return bowl?.def === "bowl" && contentsOf(m, bowl).length === 1;
    });
    const after = await chef.state();
    expect(contentsOf(after, itemOn(after, 2, 4)).map((i) => i.def)).toEqual(["wheat-noodles"]);
    expect(cleanBowls(after).stack).toBe(0);
    await expect.poll(() => countOver(page, "stack"), { timeout: 3_000 }).toBeNull();
    expect((await debugMatch(page))?.phase).toBe("playing");
  } finally {
    report([chef]);
  }
  expect(unexpectedConsoleProblems([player]), "console errors or warnings").toEqual([]);
});
