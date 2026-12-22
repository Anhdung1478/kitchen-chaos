import { registerNewAccount } from "./support/accounts";
import { debugMatch, debugResult, debugRoom } from "./support/debug";
import { expect, test } from "./support/fixtures";
import { chefsBySpawn, cookRamenSolo } from "./support/ramen";
import { createRoom, joinRoom, pickLevel, setReady, waitForPhase } from "./support/rooms";

// Rooms of one player. As in the match specs, a small window keeps software WebGL fast enough for
// the key-driven chef.
test.use({ viewport: { width: 480, height: 270 } });

test("one player starts without readying, serves an order, has it saved and plays again", async ({
  openPlayer,
}) => {
  // One 45 s match run to its end, then a second one that is left at once.
  test.setTimeout(180_000);
  const { page } = await openPlayer();
  await registerNewAccount(page);
  await createRoom(page);
  await pickLevel(page, "test-kitchen");
  await expect(page.getByTestId("lobby-start")).toBeEnabled();
  await expect(page.getByTestId("lobby-start-hint")).toHaveCount(0);
  expect((await debugRoom(page))?.players.map((p) => p.ready)).toEqual([false]);
  await page.getByTestId("lobby-start").click();
  await waitForPhase(page, "playing", 20_000);
  const firstMatchId = (await debugMatch(page))?.matchId;

  const [chef] = await chefsBySpawn([page]);
  if (chef === undefined) throw new Error("no chef");
  try {
    await cookRamenSolo(chef);
  } finally {
    test.info().annotations.push({
      type: "solo-ramen",
      description: `${chef.frames.join("; ")}\n${chef.log.join("\n")}`,
    });
  }
  const left = (await debugMatch(page))?.timeLeft ?? 45;

  await expect(page.getByTestId("results")).toBeVisible({ timeout: (left + 30) * 1000 });
  await expect(page.getByTestId("results-saving")).toHaveAttribute("data-status", "saved", {
    timeout: 20_000,
  });
  await expect(page.getByTestId("results-saving")).toHaveText("Result saved");
  const result = await debugResult(page);
  if (result === null) throw new Error("no result on the Results screen");
  expect(result.ordersCompleted).toBe(1);
  expect(result.score).toBeGreaterThan(0);
  expect(result.players).toHaveLength(1);

  await page.getByTestId("results-play-again").click();
  await expect
    .poll(async () => {
      const m = await debugMatch(page);
      return m !== null && m.matchId !== firstMatchId && m.phase === "playing";
    })
    .toBe(true);

  // Leave the second match (it is not saved) and look up the first.
  await page.getByTestId("hud-settings").click();
  await page.getByTestId("settings-leave-match").click();
  await page.getByTestId("settings-leave-confirm").click();
  await page.getByTestId("menu-history").click();
  const row = page.getByTestId(`history-row-${result.matchId}`);
  await expect(row).toHaveAttribute("data-score", String(result.score));
  await expect(row).toHaveAttribute("data-level", "test-kitchen");
  await expect(page.locator('[data-testid^="history-row-"]')).toHaveCount(1);
});

test("with a second player both must be ready, and the start waits while one reloads", async ({
  openPlayer,
}) => {
  const host = await openPlayer();
  const guest = await openPlayer();
  await registerNewAccount(host.page);
  await registerNewAccount(guest.page);
  const code = await createRoom(host.page);
  const start = host.page.getByTestId("lobby-start");
  const hint = host.page.getByTestId("lobby-start-hint");
  await expect(start).toBeEnabled();

  await joinRoom(guest.page, code);
  await expect(start).toBeDisabled();
  await expect(hint).toHaveText("Waiting for everyone to be ready.");
  // The host's own ready flag is not enough: the guest's is needed too.
  await setReady(host.page);
  await expect(host.page.getByTestId("lobby-slot-0")).toHaveAttribute("data-ready", "true");
  await expect(start).toBeDisabled();
  await expect(hint).toHaveText("Waiting for everyone to be ready.");
  await setReady(guest.page);
  await expect(host.page.getByTestId("lobby-slot-1")).toHaveAttribute("data-ready", "true");
  await expect(start).toBeEnabled();

  // A reload, held open halfway: the guest's page is gone until it comes back.
  const lobbyUrl = guest.page.url();
  await guest.page.goto("about:blank");
  await expect(hint).toHaveText("Your teammate is reconnecting. Wait a moment.");
  await expect(start).toBeDisabled();

  await guest.page.goto(lobbyUrl);
  await expect(guest.page.getByTestId("lobby")).toBeVisible();
  await expect(start).toBeEnabled();
  await start.click();
  for (const page of [host.page, guest.page]) await waitForPhase(page, "playing", 20_000);
});
