import { registerNewAccount } from "./support/accounts";
import { unexpectedConsoleProblems } from "./support/console";
import { expect, test, type Player } from "./support/fixtures";
import {
  createRoom,
  joinRoom,
  lobbySlotChefs,
  roomChefs,
  setReady,
  waitForPhase,
} from "./support/rooms";

// Chef choice in a room: two fresh accounts (both saved with the default chef) get different
// chefs, because the server gives a joiner whose saved chef is already worn the first unused one;
// an explicit pick of a chef someone else wears is kept; the match starts with the chefs the lobby
// showed. (The four-player case is in lobby-4p.spec.ts.)

test("two fresh accounts get different chefs, and an explicit duplicate pick is kept", async ({
  openPlayer,
}) => {
  test.setTimeout(60_000);
  const players: Player[] = [];
  for (let i = 0; i < 2; i += 1) {
    const player = await openPlayer();
    await registerNewAccount(player.page);
    // The logged-out session check on the register page answers 401 (a console error).
    player.consoleProblems.length = 0;
    players.push(player);
  }
  const [host, guest] = players.map((p) => p.page);
  if (host === undefined || guest === undefined) throw new Error("two players expected");

  const code = await createRoom(host);
  await joinRoom(guest, code);
  await expect(host.getByTestId("lobby-slot-1")).toHaveAttribute("data-state", "filled");

  // Different chefs, the same on both pages, in the slots and in the room state.
  await expect.poll(async () => (await roomChefs(host)).length).toBe(2);
  const given = await roomChefs(host);
  expect(new Set(given).size, `chefs ${given.join(", ")}`).toBe(2);
  for (const page of [host, guest]) {
    await expect.poll(() => roomChefs(page)).toEqual(given);
    await expect.poll(() => lobbySlotChefs(page, 2)).toEqual(given);
  }

  // The guest picks the host's chef on purpose: that is honoured.
  const hostChef = given[0] ?? "";
  await guest.getByTestId(`lobby-chef-${hostChef}`).click();
  const picked = [hostChef, hostChef];
  for (const page of [host, guest]) {
    await expect.poll(() => roomChefs(page)).toEqual(picked);
    await expect.poll(() => lobbySlotChefs(page, 2)).toEqual(picked);
  }

  // The match starts with those chefs.
  for (const page of [host, guest]) await setReady(page);
  await expect(host.getByTestId("lobby-start")).toBeEnabled();
  await host.getByTestId("lobby-start").click();
  for (const page of [host, guest]) {
    await waitForPhase(page, "playing", 20_000);
    expect(await roomChefs(page)).toEqual(picked);
  }
  expect(unexpectedConsoleProblems(players), "console errors or warnings").toEqual([]);
});
