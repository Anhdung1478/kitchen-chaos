import type { Page } from "@playwright/test";
import { registerNewAccount } from "./accounts";
import { debugMatch, debugResult } from "./debug";
import { expect, test, type Player } from "./fixtures";
import type { Chef } from "./kitchen";
import { chefsBySpawn, cookRamen } from "./ramen";
import { startMatch, waitForPhase } from "./rooms";

/** First ramen served early in test-kitchen: 30 base + 12 tip at combo 1 (track-content Task 4). */
export const FIRST_RAMEN_SCORE = 42;

/**
 * The milestone 4 match flow for `count` players (plan item 4.11): real accounts in their own
 * browser contexts play `test-kitchen`, serve one ramen by key presses, every screen shows the
 * score, the match ends on the Results screen, and the host's Play again starts a new match.
 */
export async function playRamenMatch(
  openPlayer: () => Promise<Player>,
  count: 2 | 3 | 4,
): Promise<void> {
  const players: Player[] = [];
  for (let i = 0; i < count; i += 1) {
    const player = await openPlayer();
    await registerNewAccount(player.page);
    players.push(player);
  }
  const pages = players.map((p) => p.page);
  const [host, ...guests] = pages;
  if (host === undefined) throw new Error("no host");
  await startMatch(host, guests, { levelId: "test-kitchen" });
  for (const page of pages) await waitForPhase(page, "playing", 20_000);
  const firstMatchId = (await debugMatch(host))?.matchId;

  // The frame time paces the input steps (one frame runs every step due since the last), so it
  // sets how finely a held key can move a chef: reported with each run.
  const frameMs = await Promise.all(pages.map(meanFrameMs));
  test.info().annotations.push({
    type: "frame-ms",
    description: frameMs.map((ms) => ms.toFixed(0)).join(" "),
  });
  const chefs = await chefsBySpawn(pages);
  const startedAt = Date.now();
  try {
    await cookRamen(chefs);
  } finally {
    report(chefs, Date.now() - startedAt);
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
    expect((await debugResult(page))?.score).toBe(FIRST_RAMEN_SCORE);
  }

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
}

/** The steps each chef took, and any E that had to be repeated, as annotations. */
function report(chefs: readonly Chef[], ms: number): void {
  const info = test.info();
  info.annotations.push({ type: "ramen-ms", description: String(ms) });
  const repeats = chefs.flatMap((c) => c.repeats);
  if (repeats.length > 0)
    info.annotations.push({ type: "repeated-E", description: repeats.join(" | ") });
  info.annotations.push({ type: "ramen-log", description: chefs.flatMap((c) => c.log).join("\n") });
}

/** The page's mean animation-frame interval over one second. */
async function meanFrameMs(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const g = globalThis as unknown as { requestAnimationFrame(cb: () => void): number };
        const t0 = performance.now();
        let frames = 0;
        const tick = (): void => {
          frames += 1;
          const elapsed = performance.now() - t0;
          if (elapsed < 1_000) g.requestAnimationFrame(tick);
          else resolve(elapsed / frames);
        };
        g.requestAnimationFrame(tick);
      }),
  );
}
