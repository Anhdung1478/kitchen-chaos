import type { WebSocketRoute } from "@playwright/test";
import { LIMITS } from "../../apps/server/src/config/limits";
import { registerNewAccount } from "./support/accounts";
import { debugConnection, debugMatch } from "./support/debug";
import { expect, test } from "./support/fixtures";
import { createRoom, startTwoPlayerMatch, waitForPhase } from "./support/rooms";

test("a player who reloads mid-match is back in the same slot with the match running", async ({
  openPlayer,
}) => {
  test.setTimeout(90_000);
  const host = await openPlayer();
  const guest = await openPlayer();
  await registerNewAccount(host.page);
  await registerNewAccount(guest.page);
  await startTwoPlayerMatch(host.page, guest.page);

  const before = await waitForPhase(guest.page, "playing");
  const reloadedAt = Date.now();
  await guest.page.reload();

  await expect
    .poll(async () => {
      const m = await debugMatch(guest.page);
      return m === null ? null : { matchId: m.matchId, mySlot: m.mySlot, phase: m.phase };
    })
    .toEqual({ matchId: before.matchId, mySlot: before.mySlot, phase: "playing" });
  const after = await debugMatch(guest.page);
  test.info().annotations.push({
    type: "rejoin-timing",
    description: JSON.stringify({
      ms: Date.now() - reloadedAt,
      timeLeftBefore: before.timeLeft,
      timeLeftAfter: after?.timeLeft,
    }),
  });
  await expect(guest.page).toHaveURL(/\/game$/);
  await expect(guest.page.getByTestId("game-canvas").locator("canvas")).toBeVisible();

  // The host sees the guest's chef connected again, in the same match.
  await expect
    .poll(async () => {
      const m = await debugMatch(host.page);
      const seen = m?.players.find((p) => p.slot === before.mySlot);
      return m === null ? null : { matchId: m.matchId, connected: seen?.connected ?? false };
    })
    .toEqual({ matchId: before.matchId, connected: true });
});

test('a player whose room was cleaned up while away sees "Your room has closed"', async ({
  openPlayer,
}) => {
  // The lobby holds a disconnected player's slot for LIMITS.lobbySlotHoldMs (20 s); a room left
  // with nobody is deleted at once. There is no setting to shorten that for a test.
  const awayMs = LIMITS.lobbySlotHoldMs + 2_000;
  test.setTimeout(awayMs + 60_000);
  const { page } = await openPlayer();

  // The game socket goes through this route, so the test can cut it and keep it cut while the
  // page stays open (a reload would forget the room, and with it the reason to show the notice).
  let blockedUntil = 0;
  const live: { page: WebSocketRoute; server: WebSocketRoute }[] = [];
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    if (Date.now() < blockedUntil) {
      void ws.close();
      return;
    }
    live.push({ page: ws, server: ws.connectToServer() });
  });

  await registerNewAccount(page);
  await createRoom(page);
  await expect.poll(() => debugConnection(page)).toBe("connected");

  blockedUntil = Date.now() + awayMs;
  for (const link of live.splice(0)) {
    await link.server.close();
    await link.page.close();
  }
  await expect.poll(() => debugConnection(page)).toBe("reconnecting");

  // The client keeps retrying; the first attempt after `blockedUntil` gets through.
  const notice = page.getByTestId("menu-room-closed");
  await expect(notice).toBeVisible({ timeout: awayMs + 20_000 });
  await expect(notice).toHaveText("Your room has closed.");
  await expect(notice).toHaveAttribute("data-reason", "closed");
  await expect(page.getByTestId("lobby")).toHaveCount(0);
  expect(await debugConnection(page)).toBe("connected");
});
