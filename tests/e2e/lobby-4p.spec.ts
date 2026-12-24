import { registerNewAccount, setGraphicsQuality } from "./support/accounts";
import { unexpectedConsoleProblems } from "./support/console";
import { debugMatch, debugResult, debugStats, type DebugMatch } from "./support/debug";
import { expect, test, type Player } from "./support/fixtures";
import {
  installPredictionProbe,
  pageNow,
  readMaxMoved,
  readPredictionProbe,
} from "./support/predictionProbe";
import { lobbySlotChefs, roomChefs, startMatch, waitForPhase } from "./support/rooms";
import { walkInLegs, type Walker } from "./support/walking";

/** Each client walks on its own pair of keys, so at any moment all four hold different keys. */
const KEYS: readonly (readonly [string, string])[] = [
  ["KeyD", "KeyA"],
  ["KeyA", "KeyD"],
  ["KeyS", "KeyW"],
  ["KeyW", "KeyS"],
];

async function expectNoConnectionTrouble(players: readonly Player[]): Promise<void> {
  for (const { page } of players) {
    await expect(page.getByTestId("reconnecting-overlay")).toHaveCount(0);
    await expect(page.getByTestId("game-no-runtime")).toHaveCount(0);
  }
}

// A small window: software WebGL renders every page on the CPU, and the frame rate (which paces the
// 60 Hz input steps) falls with the pixel count. The prediction figures below depend on it.
test.use({ viewport: { width: 640, height: 360 } });

test("four players in one room all see each other's chefs move and reach the results", async ({
  openPlayer,
}) => {
  test.setTimeout(180_000);
  const players: Player[] = [];
  for (let i = 0; i < 4; i += 1) {
    const player = await openPlayer();
    await registerNewAccount(player.page);
    // Low, as in match-4p.spec.ts: the four software-drawn pages share one graphics process.
    await setGraphicsQuality(player.page, "low");
    // The logged-out session check on the register page answers 401, which Chromium logs as a
    // "Failed to load resource" error; the console is watched from the main menu on.
    player.consoleProblems.length = 0;
    players.push(player);
  }
  const [host, ...guests] = players;
  if (host === undefined) throw new Error("no host");
  // Four fresh accounts get four different chefs (the server hands a joiner whose saved chef is
  // taken the first unused one); every page's lobby shows them, and the match starts with them.
  let lobbyChefs: string[] = [];
  await startMatch(
    host.page,
    guests.map((g) => g.page),
    {
      beforeStart: async () => {
        lobbyChefs = await roomChefs(host.page);
        expect(new Set(lobbyChefs).size, `chefs ${lobbyChefs.join(", ")}`).toBe(4);
        for (const { page } of players) {
          await expect.poll(() => lobbySlotChefs(page, 4)).toEqual(lobbyChefs);
        }
      },
    },
  );
  const matches: DebugMatch[] = [];
  for (const { page } of players) matches.push(await waitForPhase(page, "playing"));
  // Read once every page is playing, so the room state is the started room's.
  for (const { page } of players) expect(await roomChefs(page)).toEqual(lobbyChefs);
  const slots = matches.map((m) => m.mySlot);
  expect(new Set(slots).size).toBe(4);
  expect(new Set(matches.map((m) => m.matchId)).size).toBe(1);

  for (const m of matches) {
    expect(m.players.map((p) => p.slot).sort()).toEqual([...slots].sort());
  }
  // The probe also notes, every frame, how far each chef has got from where that page first saw it.
  for (const { page } of players) await installPredictionProbe(page);
  const from = await Promise.all(players.map((p) => pageNow(p.page)));

  // About 6 s of walking, turning every 45 ticks (a chef blocked one way still moves the other).
  const walkers: Walker[] = players.map((p, i) => ({
    page: p.page,
    keys: KEYS[i] ?? ["KeyD", "KeyA"],
  }));
  const movedTicks = await walkInLegs(walkers, host.page, { totalTicks: 360, legTicks: 45 });
  expect(movedTicks).toBeGreaterThanOrEqual(360);

  // Every client saw every other chef move more than half a tile, by slot.
  for (const [viewer, { page }] of players.entries()) {
    const moved = await readMaxMoved(page);
    for (const slot of slots) {
      if (slot === slots[viewer]) continue;
      expect(
        moved[String(slot)] ?? 0,
        `client in slot ${slots[viewer]} sees slot ${slot} move`,
      ).toBeGreaterThan(0.5);
    }
  }
  await expectNoConnectionTrouble(players);

  const to = await Promise.all(players.map((p) => pageNow(p.page)));
  const report = [];
  for (const [i, { page }] of players.entries()) {
    report.push({
      slot: slots[i],
      stats: await debugStats(page),
      errors: await readPredictionProbe(page, from[i] ?? 0, to[i] ?? 0),
    });
  }
  test.info().annotations.push({
    type: "prediction-4p",
    description: JSON.stringify({ movedTicks, clients: report }),
  });
  await host.page.screenshot({ path: test.info().outputPath("mid-match-host.png") });
  await players[1]?.page.screenshot({ path: test.info().outputPath("mid-match-guest.png") });

  // The match runs to its end; every client reaches the Results screen and sees the result saved.
  const left = (await debugMatch(host.page))?.timeLeft ?? 60;
  for (const { page } of players) {
    await expect(page.getByTestId("results")).toBeVisible({ timeout: (left + 30) * 1000 });
    await expect(page.getByTestId("results-saving")).toHaveAttribute("data-status", "saved", {
      timeout: 20_000,
    });
    // The result names the chefs the match was played with.
    const result = await debugResult(page);
    expect(result?.players.toSorted((a, b) => a.slot - b.slot).map((p) => p.chefId)).toEqual(
      lobbyChefs,
    );
  }
  await host.page.screenshot({ path: test.info().outputPath("results-host.png") });

  const problems = unexpectedConsoleProblems(players);
  expect(problems, "console errors or warnings").toEqual([]);
});
