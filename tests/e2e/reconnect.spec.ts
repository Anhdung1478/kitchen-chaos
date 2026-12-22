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

/** socket.io-client's `timeout` and `reconnectionDelayMax` defaults (net/socket.ts sets neither). */
const SOCKET_CONNECT_TIMEOUT_MS = 20_000;
const MAX_RECONNECT_DELAY_MS = 5_000;

test("a player whose room was cleaned up while away is told that they are no longer in it", async ({
  openPlayer,
}) => {
  // The lobby holds a disconnected player's slot for LIMITS.lobbySlotHoldMs (20 s); a room left
  // with nobody is deleted at once. There is no setting to shorten that for a test.
  const awayMs = LIMITS.lobbySlotHoldMs + 2_000;
  // A blocked attempt costs the client socket.io-client's connect timeout (20 s by default): the
  // route below closes its WebSocket before the Engine.IO handshake, which the client reports as a
  // "close", not an "error", and while opening it waits only for "open", "error" or that timeout.
  // Then it retries within its largest reconnect delay (5 s by default). So the first attempt after
  // the block can come up to 25 s after it ends (the runs show one blocked attempt at about 1 s and
  // the next at 22.5-24.5 s, just after the 22 s block; one that lands before it waits 20 s more).
  const latestRetryMs = SOCKET_CONNECT_TIMEOUT_MS + MAX_RECONNECT_DELAY_MS;
  test.setTimeout(awayMs + latestRetryMs + 50_000);
  const { page } = await openPlayer();

  // The game socket goes through this route, so the test can cut it and keep it cut while the
  // page stays open (a reload would forget the room, and with it the reason to show the notice).
  let blockedUntil = 0;
  let cutAt = 0;
  /** Each socket attempt after the cut: ms since the cut, and whether it was let through. */
  const attempts: string[] = [];
  const live: { page: WebSocketRoute; server: WebSocketRoute }[] = [];
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    const blocked = Date.now() < blockedUntil;
    if (cutAt > 0) attempts.push(`${Date.now() - cutAt} ms ${blocked ? "blocked" : "through"}`);
    if (blocked) {
      void ws.close();
      return;
    }
    live.push({ page: ws, server: ws.connectToServer() });
  });

  await registerNewAccount(page);
  await createRoom(page);
  await expect.poll(() => debugConnection(page)).toBe("connected");

  cutAt = Date.now();
  blockedUntil = cutAt + awayMs;
  for (const link of live.splice(0)) {
    await link.server.close();
    await link.page.close();
  }
  await expect.poll(() => debugConnection(page)).toBe("reconnecting");

  // The client keeps retrying; the first attempt after `blockedUntil` gets through (see above).
  const notice = page.getByTestId("menu-room-closed");
  try {
    await expect(notice).toBeVisible({ timeout: awayMs + latestRetryMs + 10_000 });
  } finally {
    test.info().annotations.push({
      type: "socket-attempts",
      description: `${attempts.join("; ")}; notice at ${Date.now() - cutAt} ms`,
    });
  }
  await expect(notice).toHaveText("You lost connection and are no longer in the room.");
  await expect(notice).toHaveAttribute("data-reason", "lost");
  await expect(page.getByTestId("lobby")).toHaveCount(0);
  expect(await debugConnection(page)).toBe("connected");
});
