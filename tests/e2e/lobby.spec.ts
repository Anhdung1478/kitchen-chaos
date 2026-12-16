import type { Page } from "@playwright/test";
import { registerNewAccount } from "./support/accounts";
import { chefPosition, debugMatch, debugStats, waitForTickOrEnd } from "./support/debug";
import { expect, test } from "./support/fixtures";
import { startTwoPlayerMatch, submitJoin, waitForPhase } from "./support/rooms";

/** How long both chefs keep moving before the prediction stats are read: about 8 s. */
const MOVE_TICKS = 480;
/** Each chef turns around every 45 ticks, so it stays near its start. */
const LEG_TICKS = 45;

/** How far `slot`'s chef is, in `page`'s view, from where it was. */
async function distanceMoved(page: Page, slot: number, from: { x: number; y: number }) {
  const now = await chefPosition(page, slot);
  return now === null ? 0 : Math.hypot(now.x - from.x, now.y - from.y);
}

test("two players play together by code; a third account can't join the running match", async ({
  openPlayer,
}) => {
  test.setTimeout(120_000);
  const host = await openPlayer();
  const guest = await openPlayer();
  const third = await openPlayer();
  await registerNewAccount(host.page);
  await registerNewAccount(guest.page);
  await registerNewAccount(third.page);

  const code = await startTwoPlayerMatch(host.page, guest.page);

  await submitJoin(third.page, code);
  await expect(third.page.getByTestId("menu-join-error")).toHaveText(
    "That room is already cooking. Wait for the next round!",
  );
  await expect(third.page.getByTestId("lobby")).toHaveCount(0);

  const hostSlot = (await waitForPhase(host.page, "playing")).mySlot;
  const guestSlot = (await waitForPhase(guest.page, "playing")).mySlot;
  expect(hostSlot).not.toBe(guestSlot);
  const hostAsSeenByGuest = await chefPosition(guest.page, hostSlot);
  const guestAsSeenByHost = await chefPosition(host.page, guestSlot);
  if (hostAsSeenByGuest === null || guestAsSeenByHost === null) {
    throw new Error("each page should see the other chef before anyone moves");
  }

  // Each player walks; each must see the other's chef move (server snapshots, not pixels).
  const legs = [
    { page: host.page, keys: ["KeyD", "KeyA"] },
    { page: guest.page, keys: ["KeyS", "KeyW"] },
  ] as const;
  const startTick = (await debugMatch(host.page))?.tick ?? 0;
  for (const leg of legs) await leg.page.keyboard.down(leg.keys[0]);
  await expect
    .poll(() => distanceMoved(guest.page, hostSlot, hostAsSeenByGuest))
    .toBeGreaterThan(0.5);
  await expect
    .poll(() => distanceMoved(host.page, guestSlot, guestAsSeenByHost))
    .toBeGreaterThan(0.5);

  // Keep moving, turning around every LEG_TICKS, for about 8 s (or until the match ends).
  let lastTick = startTick;
  for (let n = 1; lastTick < startTick + MOVE_TICKS; n += 1) {
    const reached = await waitForTickOrEnd(host.page, startTick + n * LEG_TICKS);
    if (reached === null || reached.phase !== "playing") break;
    lastTick = reached.tick;
    for (const leg of legs) {
      await leg.page.keyboard.up(leg.keys[(n + 1) % 2] ?? "KeyD");
      await leg.page.keyboard.down(leg.keys[n % 2] ?? "KeyD");
    }
  }
  for (const leg of legs) for (const key of leg.keys) await leg.page.keyboard.up(key);

  // The prediction figures the owner asked for (input jitter buffer decision): recorded, not asserted.
  const stats = { host: await debugStats(host.page), guest: await debugStats(guest.page) };
  test.info().annotations.push({
    type: "prediction-stats",
    description: JSON.stringify({ movedTicks: lastTick - startTick, ...stats }),
  });
  expect(stats.host?.inputsSent ?? 0).toBeGreaterThan(0);
  expect(stats.guest?.inputsSent ?? 0).toBeGreaterThan(0);
});
