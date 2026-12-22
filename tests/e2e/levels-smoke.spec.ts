import type { Page } from "@playwright/test";
import { en } from "../../apps/web/src/i18n/en";
import { registerNewAccount, setGraphicsQuality } from "./support/accounts";
import { unexpectedConsoleProblems } from "./support/console";
import { debugGraphics, debugMatch, debugRoom, waitForWarmScene } from "./support/debug";
import { expect, test, type Player } from "./support/fixtures";
import { assertFrameRate, meanFrameMs } from "./support/frames";
import { Chef } from "./support/kitchen";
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

// Plan item 5.10: each real level loads and plays with two players. Two accounts meet in a room,
// the host picks the level (the difficulty panel follows), both reach the playing phase on that
// level with a rendering canvas and a clean console, each moves by key presses and the other sees
// it, and the 45 s test match ends on the Results screen.
//
// At medium quality each level also shows no blockout (placeholder) model, and on the floating
// restaurant the gangplank is reported and goes through its extended / retracted cycle.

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

for (const levelId of LEVELS) {
  test(`${levelId} loads and plays with two players`, async ({ openPlayer }) => {
    test.setTimeout(150_000);
    const players = await registerTwo(openPlayer);
    const [host, guest] = players.map((p) => p.page) as [Page, Page];
    // Vite's own messages (hot updates, full reloads), as an annotation: another change to the
    // shared tree landing mid-test shows here, which tells a disturbed run from a product failure.
    const vite = { type: "vite", description: "" };
    test.info().annotations.push(vite);
    for (const [i, page] of [host, guest].entries()) {
      page.on("console", (message) => {
        const text = message.text();
        if (text.startsWith("[vite]") && !/connect/.test(text))
          vite.description += `client ${i}: ${text} | `;
      });
    }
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

// Every real level at the default (medium) quality, briefly: the walking tests above play the
// night market and the floating restaurant at low, which skips the floating restaurant's wave-water
// shader, shadows and antialias (and uses fewer particles). These start a match (a room needs two
// players), wait for the scene to be built and drawn, and check the level, the canvas's quality,
// shadows and antialias, that no placeholder model is shown, and the console. No walking, so no
// frame-time limit: the mean frame time over about three seconds is reported, not asserted.
for (const levelId of LEVELS) {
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
