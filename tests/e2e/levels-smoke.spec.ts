import type { Page } from "@playwright/test";
import { en } from "../../apps/web/src/i18n/en";
import { registerNewAccount, setGraphicsQuality } from "./support/accounts";
import { unexpectedConsoleProblems } from "./support/console";
import { debugGraphics, debugMatch, debugRoom, waitForWarmScene } from "./support/debug";
import { expect, test, type Player } from "./support/fixtures";
import { assertFrameRate, meanFrameMs } from "./support/frames";
import { Chef, heldBy, type Dir } from "./support/kitchen";
import {
  gangplankCycle,
  getLevel,
  listRecipes,
  stageNumber,
  standableTile,
} from "./support/levels";
import {
  createRoom,
  joinRoom,
  pickLevel,
  setReady,
  startMatch,
  waitForPhase,
} from "./support/rooms";
import {
  routeBeside,
  sightsOf,
  waitForSights,
  watchSights,
  type Sight,
  type Tile,
} from "./support/sights";

// Plan item 5.10: each real level loads and plays with two players. Two accounts meet in a room,
// the host picks the level (the difficulty panel follows), both reach the playing phase on that
// level with a rendering canvas and a clean console, each moves by key presses and the other sees
// it, and the 45 s test match ends on the Results screen.
//
// At medium quality each level also shows no blockout (placeholder) model, and on the floating
// restaurant the gangplank is reported and goes through its extended / retracted cycle.
//
// One stage of each of chapters 4 to 6 plays its own mechanic with two players (a car's knock-out,
// a turning plank, a floor fire), and each of their themes gets the medium-quality check too.

// As in the match specs: software WebGL renders every page on the CPU.
test.use({ viewport: { width: 480, height: 270 } });

/**
 * The graphics quality each level is played at: the default (medium) on the starter kitchen (two
 * software-GL pages: 90–155 ms per frame here); low (no shadows, still water) on the night market
 * and the floating restaurant, whose medium scenes cost two such pages 175–253 ms per frame, over
 * the key-driven walk's limit. Low measured 39–99 ms on the floating restaurant.
 */
const QUALITY: Readonly<Record<string, "low" | "medium">> = {
  "starter-kitchen": "medium",
  "night-market": "low",
  "floating-restaurant": "low",
};

const LEVELS = ["starter-kitchen", "night-market", "floating-restaurant"] as const;
/** One stage of each of chapters 4 to 6, each in its chapter's theme. */
const NEW_LEVELS = ["zebra-crossing", "first-flight", "warm-ground"] as const;

for (const levelId of LEVELS) {
  test(`${levelId} loads and plays with two players`, async ({ openPlayer }) => {
    test.setTimeout(150_000);
    const players = await registerTwo(openPlayer);
    const [host, guest] = players.map((p) => p.page) as [Page, Page];
    noteViteMessages([host, guest]);
    const quality = QUALITY[levelId] ?? "medium";
    if (quality !== "medium")
      for (const page of [host, guest]) await setGraphicsQuality(page, quality);

    // Lobby: the host picks the level; both see it chosen and its difficulty panel.
    const code = await createRoom(host);
    await pickLevel(host, levelId);
    await joinRoom(guest, code);
    await expect(host.getByTestId("lobby-slot-1")).toHaveAttribute("data-state", "filled");
    for (const page of [host, guest]) {
      await expect.poll(async () => (await debugRoom(page))?.levelId).toBe(levelId);
      await expect(page.getByTestId(`lobby-level-${levelId}`)).toHaveAttribute(
        "aria-selected",
        "true",
      );
      const panel = page.getByTestId("lobby-difficulty");
      await expect(panel).toBeVisible();
      await expect(panel.getByRole("heading", { level: 3 })).toHaveText(
        `${stageNumber(levelId)} ${en.level[levelId]}`,
      );
      await expect(panel.getByTestId("lobby-difficulty-menu")).toBeVisible();
    }

    // Start: after the countdown both play this level on a canvas that renders.
    for (const page of [host, guest]) await setReady(page);
    await expect(host.getByTestId("lobby-start")).toBeEnabled();
    await host.getByTestId("lobby-start").click();
    const frames: string[] = [];
    for (const [i, page] of [host, guest].entries()) {
      await expect(page).toHaveURL(/\/game$/);
      await expect(page.getByTestId("game-canvas").locator("canvas")).toBeVisible();
      const match = await waitForPhase(page, "playing", 20_000);
      expect(match.levelId).toBe(levelId);
      const graphics = await debugGraphics(page);
      expect(graphics?.canvas, "the live canvas's graphics context").not.toBeNull();
      expect(graphics?.canvas?.quality).toBe(quality);
      const ms = await meanFrameMs(page);
      frames.push(ms.toFixed(0));
      assertFrameRate(ms, `client ${i} on ${levelId}`);
    }
    const frameNote = { type: "frame-ms", description: `start: ${frames.join(" ")}` };
    test.info().annotations.push(frameNote);
    expect(unexpectedConsoleProblems(players), "console problems at the start").toEqual([]);

    // Each chef takes one step by key presses onto a tile the level's grid says a chef can stand
    // on; the other page sees it arrive, and the chef that stood still (the idler) stays put in
    // both views.
    const level = getLevel(levelId);
    const standable = (x: number, y: number) => standableTile(level, x, y);
    for (const [i, page] of [host, guest].entries()) {
      const other = i === 0 ? guest : host;
      const m = await waitForPhase(page, "playing");
      const seen = await debugMatch(other);
      const before = seen?.players.find((p) => p.slot === m.mySlot);
      if (before === undefined) throw new Error(`client ${i}'s chef is not in the other view`);
      const idlerSlot = seen?.mySlot ?? -1;
      const idlerBefore = seen?.players.find((p) => p.slot === idlerSlot);
      const chef = new Chef(`client ${i}`, page, m.mySlot);
      const [tx, ty] = await chef.stepAnyFreeDirection(standable);
      // The chef's own frame sample at its first walk joins the start samples.
      frameNote.description += `; ${chef.frames.join("; ")}`;
      // The other page's (server-confirmed) view of that chef reaches the tile it walked to.
      await expect
        .poll(
          async () => {
            const now = (await debugMatch(other))?.players.find((p) => p.slot === m.mySlot);
            return now === undefined ? Infinity : Math.hypot(now.x - tx - 0.5, now.y - ty - 0.5);
          },
          { timeout: 15_000, message: `client ${i}'s chef on (${tx}, ${ty}) in the other view` },
        )
        .toBeLessThan(0.5);
      if (idlerBefore !== undefined) {
        for (const view of [page, other]) {
          const idler = (await debugMatch(view))?.players.find((p) => p.slot === idlerSlot);
          expect(
            idler === undefined
              ? Infinity
              : Math.hypot(idler.x - idlerBefore.x, idler.y - idlerBefore.y),
            `the idle chef stays put while client ${i} walks`,
          ).toBeLessThan(0.1);
        }
      }
    }

    // Once, on the first level: an order card shows the rendered image of every raw ingredient of its
    // dish, not the fallback dots.
    if (levelId === "starter-kitchen") {
      await expect
        .poll(async () => (await debugMatch(host))?.orders.length ?? 0, { timeout: 20_000 })
        .toBeGreaterThan(0);
      const order = (await debugMatch(host))?.orders[0];
      if (order === undefined) throw new Error("no order");
      const card = host.getByTestId(`hud-order-${order.id}`);
      await expect(card).toBeVisible({ timeout: 15_000 });
      // The dish's name, from the catalogue the client shows it from. The card's accessible name
      // is that name and then the ingredients.
      const recipeId = await card.getAttribute("data-recipe");
      const dish = (en.recipe as Readonly<Record<string, string>>)[recipeId ?? ""];
      if (dish === undefined) throw new Error(`no English name for the dish "${recipeId}"`);
      const label = await card.getAttribute("aria-label");
      expect(label?.startsWith(`${dish}: `), `the order card's name "${label}"`).toBe(true);
      const recipe = listRecipes().find((r) => r.id === recipeId);
      if (recipe === undefined) throw new Error(`no recipe "${recipeId}"`);
      await expect(card.locator("[data-ingredient]")).toHaveCount(recipe.components.length);
      for (const { ingredient } of recipe.components)
        await expect(card.locator(`[data-model="ingredient:${ingredient}:raw"] img`)).toBeVisible({
          timeout: 15_000,
        });
    }

    // The test match runs out; both reach the Results screen with the result saved.
    const left = (await debugMatch(host))?.timeLeft ?? 60;
    for (const page of [host, guest]) {
      await expect(page.getByTestId("results")).toBeVisible({ timeout: (left + 30) * 1000 });
      await expect(page.getByTestId("results-saving")).toHaveAttribute("data-status", "saved", {
        timeout: 20_000,
      });
    }
    expect(unexpectedConsoleProblems(players), "console problems in the match").toEqual([]);
  });
}

// Chapters 4 to 6: the mechanic of one stage each, as both players see it. These run at low quality
// (the steering is by key presses); the themes are checked at medium below. Every match is the 45 s
// test match, and every wait is on what the pages report.

/** Ticks a knocked-out chef may be away: 3 s (the game's knock-out is 2 s). */
const BACK_WITHIN_TICKS = 180;
/** Ticks the HUD and the name tags may lag behind the flag they are drawn from: half a second. */
const AGREE_WITHIN_TICKS = 30;

test("zebra-crossing: a car knocks out a chef on the road, who is soon back", async ({
  openPlayer,
}) => {
  test.setTimeout(120_000);
  const { players, host, guest } = await startNewStage(openPlayer, "zebra-crossing");
  const spawn = (await waitForPhase(host, "playing")).me;

  // One tile down from the spawn is the road. A car comes every 12 s, the first 6 s into play.
  await host.keyboard.down("ArrowDown");
  await host.waitForFunction(
    () => {
      const match = (globalThis as MatchGlobals).__kcDebug?.match();
      return match !== undefined && match !== null && (match.me.y >= 5.3 || match.env.out);
    },
    undefined,
    { polling: "raf", timeout: 10_000 },
  );
  await host.keyboard.up("ArrowDown");

  // The flag changes as the snapshot is applied, the name tags a React task later: each state is
  // read from the first frame on which flag, message and tags agree, which must come within
  // AGREE_WITHIN_TICKS of the flag.
  const goneHere = (s: Sight) => s.out && s.knockedOutNotice && s.nameTags.join() === "1";
  const backHere = (s: Sight) =>
    !s.out && !s.knockedOutNotice && [...s.nameTags].sort().join() === "0,1";
  const mine = await waitForSights(
    host,
    "the host's chef to be knocked out and back, with the message and the tags",
    (sights) => {
      const gone = sights.findIndex(goneHere);
      return gone >= 0 && sights.slice(gone).some(backHere);
    },
    20_000,
  );
  const hit = mine.findIndex((s) => s.out);
  const out = mine[hit];
  const back = mine.slice(hit).find((s) => !s.out);
  if (out === undefined || back === undefined) throw new Error("no knock-out noted");
  const shownGone = mine.slice(hit).find(goneHere);
  const shownBack = mine.slice(mine.indexOf(back)).find(backHere);
  expect((shownGone?.tick ?? Infinity) - out.tick, "gone, with the message").toBeLessThanOrEqual(
    AGREE_WITHIN_TICKS,
  );
  expect((shownBack?.tick ?? Infinity) - back.tick, "back, without it").toBeLessThanOrEqual(
    AGREE_WITHIN_TICKS,
  );
  expect(out.me.y, "knocked out: the chef stands at the spawn, unseen").toBeLessThan(5);
  expect(mine.slice(0, hit).some((s) => s.knockedOutNotice)).toBe(false);
  expect(back.tick - out.tick).toBeGreaterThan(60);
  expect(back.tick - out.tick).toBeLessThanOrEqual(BACK_WITHIN_TICKS);
  expect(Math.hypot(back.me.x - spawn.x, back.me.y - spawn.y), "back at the spawn").toBeLessThan(
    0.1,
  );

  const seen = await waitForSights(
    guest,
    "the guest to see the chef go and return",
    (sights) =>
      sights.some((s) => !s.nameTags.includes(0)) && sights.at(-1)?.nameTags.includes(0) === true,
    10_000,
  );
  const gone = seen.findIndex((s) => !s.nameTags.includes(0));
  const left = seen[gone];
  const returned = seen.slice(gone).find((s) => s.nameTags.includes(0));
  if (left === undefined || returned === undefined) throw new Error("no absence noted");
  expect(returned.tick - left.tick).toBeGreaterThan(60);
  expect(returned.tick - left.tick).toBeLessThanOrEqual(BACK_WITHIN_TICKS);
  const there = returned.players.find((p) => p.slot === 0);
  expect(
    there === undefined ? Infinity : Math.hypot(there.x - spawn.x, there.y - spawn.y),
    "the guest sees the chef return at the spawn",
  ).toBeLessThan(0.1);
  expect(seen.some((s) => s.knockedOutNotice || s.out)).toBe(false);
  expect(unexpectedConsoleProblems(players), "console problems").toEqual([]);
});

test("first-flight: both see the plank rest the same way, and a chef crosses it", async ({
  openPlayer,
}) => {
  test.setTimeout(120_000);
  const { players, host, guest } = await startNewStage(openPlayer, "first-flight");
  const chef = new Chef("host", host, 0);
  await chef.sampleFrames("the start");

  // The plank joins the baskets for 8 s, then rests where it joins nothing. Waits for the start of a
  // joined rest (the second is 17.6 s into play), so that the whole of it is there for the crossing.
  const turnedBack = (sights: readonly { planks: boolean[] }[]) =>
    sights.some((s, i) => sights[i - 1]?.planks[0] === false && s.planks[0] === true);
  await waitForSights(host, "the plank to come to rest across", turnedBack, 30_000);
  await chef.walk([9, 3]);
  const arrived = await chef.state();
  expect(arrived.env.planks, "still joined on arrival").toEqual([true]);
  await expect
    .poll(async () => {
      const there = (await debugMatch(guest))?.players.find((p) => p.slot === 0);
      return there === undefined ? Infinity : Math.hypot(there.x - 9.5, there.y - 3.5);
    })
    .toBeLessThan(0.5);

  await waitForSights(guest, "the guest's plank to come to rest across", turnedBack, 5_000);
  // Each change of the plank's rest, with its tick: the same on both screens.
  const rests = async (page: Page) => {
    const changes: { joined: boolean; tick: number }[] = [];
    for (const { planks, tick } of await sightsOf(page)) {
      const [joined] = planks;
      if (joined !== undefined && joined !== changes.at(-1)?.joined) changes.push({ joined, tick });
    }
    return changes;
  };
  const [ofHost, ofGuest] = [await rests(host), await rests(guest)];
  expect(ofHost.map((c) => c.joined)).toEqual(ofGuest.map((c) => c.joined));
  expect(ofHost.map((c) => c.joined).slice(-2)).toEqual([false, true]);
  // The first entry is when each page began to watch, not a change of the plank.
  for (const [i, change] of ofHost.entries()) {
    if (i === 0) continue;
    expect(Math.abs(change.tick - (ofGuest[i]?.tick ?? Infinity))).toBeLessThanOrEqual(30);
  }
  expect(unexpectedConsoleProblems(players), "console problems").toEqual([]);
});

test("warm-ground: a floor fire shows on both screens and is sprayed out", async ({
  openPlayer,
}) => {
  test.setTimeout(120_000);
  const { players, host, guest } = await startNewStage(openPlayer, "warm-ground");
  const level = getLevel("warm-ground");
  const chef = new Chef("host", host, 0);

  // Before the eruption: the extinguisher, from the counter in the middle (no ember lands beside it).
  await chef.walk([2, 4], [7, 4]);
  await chef.face("up");
  await chef.interact("take the extinguisher", (m) => heldBy(m, chef.slot)?.def === "extinguisher");

  // The first eruption: rumble 27 s into play, two embers (two players) down by 32 s.
  await chef.waitFor("two floor fires", (m) => m.env.floorFires.length === 2, 40_000);
  const burning = (await chef.state()).env.floorFires;
  for (const page of [host, guest]) {
    const sights = await waitForSights(
      page,
      "both floor fires",
      (all) => all.at(-1)?.fires.length === 2,
      5_000,
    );
    expect(
      sights.some((s) => s.eruptionNotice),
      "the eruption was announced",
    ).toBe(true);
    expect([...(sights.at(-1)?.fires ?? [])].sort()).toEqual([...burning].sort());
  }

  // To the fire with the shorter walk (a turn counts too), round the other one.
  const at = (await chef.state()).me;
  const from: Tile = [Math.floor(at.x), Math.floor(at.y)];
  const open = (x: number, y: number) =>
    standableTile(level, x, y) && !burning.includes(`${x},${y}`);
  const routes = burning.flatMap((key) => {
    const [x, y] = key.split(",").map(Number) as [number, number];
    const route = routeBeside(from, [x, y], open);
    return route === null ? [] : [{ key, x, y, ...route }];
  });
  const fire = routes.sort((a, b) => a.cost - b.cost)[0];
  if (fire === undefined) throw new Error(`no way to a fire: ${burning.join(" ")}`);
  const [bx, by] = fire.beside;
  const toward: Dir = fire.x > bx ? "right" : fire.x < bx ? "left" : fire.y > by ? "down" : "up";
  if (fire.straight) {
    // The last leg leads at the fire: it ends as soon as the extinguisher reaches, not beside it.
    await chef.walk(...fire.corners.slice(0, -1));
    await walkUntilSprayable(host, toward, fire);
  } else {
    await chef.walk(...fire.corners);
    await chef.face(toward);
  }
  await expect(host.getByTestId("hud-prompt")).toHaveAttribute("data-space", "spray");
  await chef.holdPrep("spray the floor fire", (m) => !m.env.floorFires.includes(fire.key));
  // How close the run came to the end of the test match.
  const { timeLeft } = await chef.state();
  test.info().annotations.push({ type: "sprayed", description: `${timeLeft} s of the match left` });
  console.log(`warm-ground: sprayed out with ${timeLeft} s of the match left`);

  const other = burning.filter((key) => key !== fire.key);
  for (const page of [host, guest]) {
    const sights = await waitForSights(
      page,
      "the sprayed fire to be out",
      (all) => all.at(-1)?.fires.includes(fire.key) === false,
      5_000,
    );
    expect(sights.at(-1)?.fires, "the other one still burns").toEqual(other);
    expect(
      sights.some((s) => s.fireRings.includes(fire.key)),
      "the spray ring over the fire",
    ).toBe(true);
  }
  expect(unexpectedConsoleProblems(players), "console problems").toEqual([]);
});

// Every real level at the default (medium) quality, briefly: the walking tests above play the
// night market and the floating restaurant at low, which skips the floating restaurant's wave-water
// shader, shadows and antialias (and uses fewer particles). These start a match (a room needs two
// players), wait for the scene to be built and drawn, and check the level, the canvas's quality,
// shadows and antialias, that no placeholder model is shown, and the console. No walking, so no
// frame-time limit: the mean frame time over about three seconds is reported, not asserted.
for (const levelId of [...LEVELS, ...NEW_LEVELS]) {
  test(`${levelId} renders at medium quality`, async ({ openPlayer }) => {
    test.setTimeout(120_000);
    const players = await registerTwo(openPlayer);
    const [host, guest] = players.map((p) => p.page) as [Page, Page];
    await startMatch(host, [guest], { levelId });
    await waitForPhase(host, "playing", 20_000);

    // The floating restaurant's gangplank: watched from the start of play, alongside the checks
    // below, so they do not use up the match time its whole cycle needs. Reported, and through one
    // whole cycle (both changes) within the level's own phase lengths, with room for a slow
    // software-GL page.
    const cycle = gangplankCycle(getLevel(levelId));
    const plankWatch =
      cycle === null
        ? null
        : watchGangplank(host, (cycle.extendedSeconds + cycle.retractedSeconds + 12) * 1000);
    // Awaited below; marked handled so an early failure is not reported as unhandled meanwhile.
    plankWatch?.catch(() => undefined);

    for (const page of [host, guest]) {
      const match = await waitForPhase(page, "playing", 20_000);
      expect(match.levelId).toBe(levelId);
      const graphics = await debugGraphics(page);
      expect(graphics?.quality).toBe("medium");
      expect(graphics?.canvas).toMatchObject({ quality: "medium", shadows: true, antialias: true });
    }

    const blockout: string[] = [];
    for (const page of [host, guest]) blockout.push(await expectNoBlockout(page, levelId));
    test.info().annotations.push({ type: "blockout", description: blockout.join("; ") });

    const frames: string[] = [];
    for (const ms of await Promise.all([host, guest].map((page) => meanFrameMs(page, 3_000)))) {
      frames.push(ms.toFixed(0));
    }
    test.info().annotations.push({ type: "frame-ms", description: frames.join(" ") });
    console.log(`${levelId} at medium: ${frames.join(" ")} ms per frame`);

    if (plankWatch !== null) {
      const { seen, timeLeft } = await plankWatch;
      test.info().annotations.push({
        type: "gangplank",
        description: `${seen.join(" → ")} (${timeLeft.toFixed(1)} s of the match left)`,
      });
      expect(seen.length, `gangplank changes seen: ${seen.join(" → ")}`).toBeGreaterThanOrEqual(3);
    }
    expect(unexpectedConsoleProblems(players), "console problems at medium").toEqual([]);
  });
}

/**
 * No placeholder (blockout) model in the page's scene. `scene.blockout` is false too before any
 * scene layer has reported, so it is read only once the scene is built and drawn: `render.warmedUp`
 * turns true only after the level view exists (the level layer reports its count as it builds the
 * view, before handing it on) and a few frames have been drawn with compiled shader programs. Then
 * it must be false (item models may still be arriving at first) and stay false over two seconds.
 * Returns what it saw, for the report.
 */
async function expectNoBlockout(page: Page, levelId: string): Promise<string> {
  const warmMs = await waitForWarmScene(page);
  await expect
    .poll(async () => (await debugGraphics(page))?.scene.blockout, {
      timeout: 15_000,
      message: `no blockout model on ${levelId}`,
    })
    .toBe(false);
  for (let i = 0; i < 8; i += 1) {
    await page.waitForTimeout(250);
    const graphics = await debugGraphics(page);
    expect(graphics?.scene.blockout, `a blockout model appeared on ${levelId}`).toBe(false);
    expect(graphics?.render.warmedUp, `the ${levelId} scene stays warmed up`).toBe(true);
  }
  return `warm after ${warmMs} ms, no blockout over 8 samples`;
}

/**
 * The gangplank states the page reports, each change once ("extended", "retracted", ...), until
 * three states (two changes, a whole cycle) were seen or `timeoutMs` ran out. Fails at once if the
 * plank is not reported or the match leaves `playing`. Also returns the match time left at the end.
 */
async function watchGangplank(
  page: Page,
  timeoutMs: number,
): Promise<{ seen: string[]; timeLeft: number }> {
  const seen: string[] = [];
  let timeLeft = 0;
  const deadline = Date.now() + timeoutMs;
  while (seen.length < 3 && Date.now() < deadline) {
    const m = await debugMatch(page);
    if (m === null || m.phase !== "playing") throw new Error("the match left playing");
    timeLeft = m.timeLeft;
    const plank = m.env.gangplank;
    if (plank === null) throw new Error("the gangplank is not reported");
    if (seen[seen.length - 1] !== plank) seen.push(plank);
    if (seen.length < 3) await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return { seen, timeLeft };
}

/** The page's debug hook, as the functions run in the page see it. */
interface MatchGlobals {
  __kcDebug?: {
    match(): {
      me: { x: number; y: number };
      env: { out: boolean };
      prompt: { space: string | null };
    } | null;
  };
}

/**
 * Holds the arrow toward the fire, straight ahead over free floor, until the extinguisher reaches it:
 * well within its 2 tiles, and the spray prompt is shown. The other fire cannot be the one aimed at,
 * as this one is dead ahead.
 */
async function walkUntilSprayable(
  page: Page,
  toward: Dir,
  fire: { x: number; y: number },
): Promise<void> {
  const key = `Arrow${toward.charAt(0).toUpperCase()}${toward.slice(1)}`;
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(
      ({ axis, at }) => {
        const match = (globalThis as MatchGlobals).__kcDebug?.match();
        if (match === undefined || match === null) return false;
        return Math.abs(match.me[axis] - at) <= 1.85 && match.prompt.space === "spray";
      },
      toward === "left" || toward === "right"
        ? { axis: "x" as const, at: fire.x + 0.5 }
        : { axis: "y" as const, at: fire.y + 0.5 },
      { polling: "raf", timeout: 5_000 },
    );
  } finally {
    await page.keyboard.up(key);
  }
}

/**
 * Vite's own messages (hot updates, full reloads), as an annotation and in the run's output: another
 * change to the shared tree landing mid-test shows there, which tells a disturbed run from a product
 * failure.
 */
function noteViteMessages(pages: readonly Page[]): void {
  const vite = { type: "vite", description: "" };
  test.info().annotations.push(vite);
  for (const [i, page] of pages.entries()) {
    page.on("console", (message) => {
      const text = message.text();
      if (text.startsWith("[vite]") && !/connect/.test(text)) {
        vite.description += `client ${i}: ${text} | `;
        console.log(`client ${i}: ${text}`);
      }
    });
  }
}

/** Two new players at low quality in a match on the level, both playing, their sights noted. */
async function startNewStage(openPlayer: () => Promise<Player>, levelId: string) {
  const players = await registerTwo(openPlayer);
  const [host, guest] = players.map((p) => p.page) as [Page, Page];
  noteViteMessages([host, guest]);
  for (const page of [host, guest]) await setGraphicsQuality(page, "low");
  await startMatch(host, [guest], { levelId });
  for (const page of [host, guest]) {
    expect((await waitForPhase(page, "playing", 20_000)).levelId).toBe(levelId);
    await watchSights(page);
  }
  return { players, host, guest };
}

/** Two new accounts in their own contexts, each on the main menu with a clean console. */
async function registerTwo(openPlayer: () => Promise<Player>): Promise<Player[]> {
  const players: Player[] = [];
  for (let i = 0; i < 2; i += 1) {
    const player = await openPlayer();
    await registerNewAccount(player.page);
    // The logged-out session check on the register page answers 401, which Chromium logs as a
    // "Failed to load resource" error; the console is watched from the main menu on.
    player.consoleProblems.length = 0;
    players.push(player);
  }
  return players;
}
