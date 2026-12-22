import { getRecipe, TUNING } from "../../../packages/game-content/src/index";
import type { PlayerCount } from "../../../packages/shared/src/index";
import { registerNewAccount, setGraphicsQuality } from "./accounts";
import { unexpectedConsoleProblems } from "./console";
import { debugMatch, debugResult } from "./debug";
import { expect, test, type Player } from "./fixtures";
import { assertFrameRate, meanFrameMs } from "./frames";
import type { Chef } from "./kitchen";
import { chefsBySpawn, cookRamen } from "./ramen";
import { startMatch, waitForPhase } from "./rooms";

/**
 * First ramen served early in test-kitchen: its base score plus the highest tip at combo 1 (the
 * tip is not multiplied yet). Both numbers come from the content package, so a price change
 * cannot leave this behind.
 */
export const FIRST_RAMEN_SCORE = getRecipe("ramen").baseScore + TUNING.tipHigh;

/**
 * The milestone 4 match flow for `count` players (plan item 4.11): real accounts in their own
 * browser contexts play `test-kitchen`, serve one ramen by key presses, every screen shows the
 * score, the match ends on the Results screen, and the host's Play again starts a new match.
 */
export async function playRamenMatch(
  openPlayer: () => Promise<Player>,
  count: PlayerCount,
  opts: { quality?: "low" | "medium" } = {},
): Promise<void> {
  const players: Player[] = [];
  for (let i = 0; i < count; i += 1) {
    const player = await openPlayer();
    await registerNewAccount(player.page);
    // The logged-out session check on the register page answers 401, which Chromium logs as a
    // "Failed to load resource" error; the console is watched from the main menu on.
    player.consoleProblems.length = 0;
    if (opts.quality !== undefined) await setGraphicsQuality(player.page, opts.quality);
    players.push(player);
  }
  const pages = players.map((p) => p.page);
  const [host, ...guests] = pages;
  if (host === undefined) throw new Error("no host");
  await startMatch(host, guests, { levelId: "test-kitchen" });
  for (const page of pages) await waitForPhase(page, "playing", 20_000);
  const firstMatchId = (await debugMatch(host))?.matchId;

  // The frame time paces the input steps (a frame runs every step due since the last), so it sets
  // how finely a held key moves a chef: sampled here on every page, then by each chef at its first
  // walk and at the cook wait; over the limit, the run fails at once with that number.
  const startFrames = await Promise.all(pages.map((page) => meanFrameMs(page)));
  const frames = [`start: ${startFrames.map((ms) => ms.toFixed(0)).join(" ")}`];
  startFrames.forEach((ms, i) => assertFrameRate(ms, `client ${i} at the start of the match`));
  const chefs = await chefsBySpawn(pages);
  const startedAt = Date.now();
  try {
    await cookRamen(chefs);
  } finally {
    report(chefs, Date.now() - startedAt, frames);
  }

  // The score rises on every screen: the HUD and the client's state agree.
  for (const page of pages) {
    await expect(page.getByTestId("hud-score")).toHaveAttribute(
      "data-score",
      String(FIRST_RAMEN_SCORE),
    );
    expect((await debugMatch(page))?.score).toBe(FIRST_RAMEN_SCORE);
  }

  // The match runs out; everyone gets the Results screen with that score, saved.
  const left = (await debugMatch(host))?.timeLeft ?? 60;
  for (const page of pages) {
    await expect(page.getByTestId("results")).toBeVisible({ timeout: (left + 30) * 1000 });
    await expect(page.getByTestId("results-saving")).toHaveAttribute("data-status", "saved", {
      timeout: 20_000,
    });
    // The score on the screen: the counted-up figure people see, and its accessible twin.
    await expect(page.getByTestId("results-score-anim")).toHaveText(String(FIRST_RAMEN_SCORE));
    await expect(page.getByTestId("results-score")).toHaveText(String(FIRST_RAMEN_SCORE));
    expect((await debugResult(page))?.score).toBe(FIRST_RAMEN_SCORE);
  }
  expect(unexpectedConsoleProblems(players), "console errors or warnings in the match").toEqual([]);

  // Play again: every client is back in a new match.
  await host.getByTestId("results-play-again").click();
  for (const page of pages) {
    await expect(page).toHaveURL(/\/game$/);
    await expect
      .poll(async () => {
        const m = await debugMatch(page);
        return m !== null && m.matchId !== firstMatchId && m.score === 0;
      })
      .toBe(true);
    await waitForPhase(page, "playing", 20_000);
  }
  expect(unexpectedConsoleProblems(players), "console errors or warnings after Play again").toEqual(
    [],
  );
}

/** The steps each chef took, and any E that had to be repeated, as annotations. */
function report(chefs: readonly Chef[], ms: number, frames: readonly string[]): void {
  const info = test.info();
  info.annotations.push({
    type: "frame-ms",
    description: [...frames, ...chefs.flatMap((c) => c.frames)].join("; "),
  });
  info.annotations.push({ type: "ramen-ms", description: String(ms) });
  const repeats = chefs.flatMap((c) => c.repeats);
  if (repeats.length > 0)
    info.annotations.push({ type: "repeated-E", description: repeats.join(" | ") });
  info.annotations.push({ type: "ramen-log", description: chefs.flatMap((c) => c.log).join("\n") });
}
