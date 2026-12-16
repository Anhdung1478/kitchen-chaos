import { registerNewAccount } from "./support/accounts";
import { chefPosition, debugStats } from "./support/debug";
import { expect, test } from "./support/fixtures";
import { installPredictionProbe, pageNow, readPredictionProbe } from "./support/predictionProbe";
import { startTwoPlayerMatch, submitJoin, waitForPhase } from "./support/rooms";
import { distanceMoved, walkInLegs } from "./support/walking";

// A small window: software WebGL renders every page on the CPU, and the frame rate (which paces the
// 60 Hz input steps) falls with the pixel count. The prediction figures below depend on it.
test.use({ viewport: { width: 640, height: 360 } });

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
  for (const p of [host, guest]) await installPredictionProbe(p.page);
  const from = { host: await pageNow(host.page), guest: await pageNow(guest.page) };

  // Each player walks for about 8 s, turning every 45 ticks; each must see the other's chef move
  // (server snapshots through __kcDebug, not pixels).
  const movedTicks = await walkInLegs(
    [
      { page: host.page, keys: ["KeyD", "KeyA"] },
      { page: guest.page, keys: ["KeyS", "KeyW"] },
    ],
    host.page,
    {
      totalTicks: 480,
      legTicks: 45,
      whileFirstLeg: async () => {
        await expect
          .poll(() => distanceMoved(guest.page, hostSlot, hostAsSeenByGuest))
          .toBeGreaterThan(0.5);
        await expect
          .poll(() => distanceMoved(host.page, guestSlot, guestAsSeenByHost))
          .toBeGreaterThan(0.5);
      },
    },
  );

  // The prediction figures the owner asked for (input jitter buffer decision): recorded, not asserted.
  const stats = { host: await debugStats(host.page), guest: await debugStats(guest.page) };
  const errors = {
    host: await readPredictionProbe(host.page, from.host, await pageNow(host.page)),
    guest: await readPredictionProbe(guest.page, from.guest, await pageNow(guest.page)),
  };
  test
    .info()
    .annotations.push(
      { type: "prediction-stats", description: JSON.stringify({ movedTicks, ...stats }) },
      { type: "prediction-errors", description: JSON.stringify(errors) },
    );
  expect(stats.host?.inputsSent ?? 0).toBeGreaterThan(0);
  expect(stats.guest?.inputsSent ?? 0).toBeGreaterThan(0);
});
