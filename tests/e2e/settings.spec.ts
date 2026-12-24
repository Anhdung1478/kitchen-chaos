import { registerNewAccount } from "./support/accounts";
import { unexpectedConsoleProblems } from "./support/console";
import { chefPosition, waitForWarmScene } from "./support/debug";
import { expect, test, type Player } from "./support/fixtures";
import { startTwoPlayerMatch, waitForPhase } from "./support/rooms";
import { distanceMoved, walkInLegs } from "./support/walking";

// The settings, from the menu and over a running match: the language switches the screen's text,
// it and a rebound key (shown on its key cap) survive a reload (they are saved to the account),
// and in a match the gear opens the overlay over a clock that keeps running, and closing it gives
// the keys back to the game. The match scene's shaders are warmed up early.

/** A new account on the main menu, with the console watched from there on. */
async function freshPlayer(openPlayer: () => Promise<Player>): Promise<Player> {
  const player = await openPlayer();
  await registerNewAccount(player.page);
  // The logged-out session check on the register page answers 401 (a console error).
  player.consoleProblems.length = 0;
  return player;
}

test("settings: a language and a rebound key kept over a reload, then English again", async ({
  openPlayer,
}) => {
  test.setTimeout(60_000);
  const player = await freshPlayer(openPlayer);
  const { page } = player;

  await page.getByTestId("menu-settings").click();
  await expect(page).toHaveURL(/\/settings$/);
  const heading = page.locator("h1");
  // The address changes a moment before the screen does, and the menu has a heading too.
  await expect(page.getByTestId("settings-tab-language")).toBeVisible();
  const english = ((await heading.textContent()) ?? "").trim();

  // Vietnamese: the heading follows.
  await page.getByTestId("settings-tab-language").click();
  await page.getByTestId("settings-language-vi").click();
  await expect(page.getByTestId("settings-language-vi")).toHaveAttribute("aria-pressed", "true");
  await expect(heading).not.toHaveText(english);
  const vietnamese = ((await heading.textContent()) ?? "").trim();

  // Rebind Interact's empty second slot to J: the key cap shows it, and it is saved.
  await page.getByTestId("settings-tab-controls").click();
  const slot = page.getByTestId("settings-bind-interact-1");
  await expect(slot).not.toHaveAttribute("data-code", /.+/);
  await slot.click();
  await page.keyboard.press("KeyJ");
  await expect(slot).toHaveAttribute("data-code", "KeyJ");
  await expect(slot).toContainText("J");
  const saveStatus = page.getByTestId("settings-save-status");
  await expect(saveStatus).toHaveAttribute("data-status", "saved", { timeout: 10_000 });

  // A reload loads the settings from the account: still Vietnamese, and still J.
  await page.reload();
  await expect(heading).toHaveText(vietnamese);
  await page.getByTestId("settings-tab-controls").click();
  await expect(page.getByTestId("settings-bind-interact-1")).toHaveAttribute("data-code", "KeyJ");

  // English again: the heading is back, and the choice is saved.
  await page.getByTestId("settings-tab-language").click();
  await expect(page.getByTestId("settings-language-vi")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("settings-language-en").click();
  await expect(page.getByTestId("settings-language-en")).toHaveAttribute("aria-pressed", "true");
  await expect(heading).toHaveText(english);
  await expect(saveStatus).toHaveAttribute("data-status", "saved", { timeout: 10_000 });

  // Back to the menu.
  await page.getByTestId("nav-back").click();
  await expect(page.getByTestId("menu-logout")).toBeVisible();
  expect(unexpectedConsoleProblems([player]), "console errors or warnings").toEqual([]);
});

test.describe("in a match", () => {
  // As in the match specs: software WebGL renders every page on the CPU.
  test.use({ viewport: { width: 480, height: 270 } });

  test("the overlay opens over a running clock and gives the keys back when closed", async ({
    openPlayer,
  }) => {
    test.setTimeout(90_000);
    const players = [await freshPlayer(openPlayer), await freshPlayer(openPlayer)];
    const [host, guest] = players.map((p) => p.page);
    if (host === undefined || guest === undefined) throw new Error("two players expected");
    await startTwoPlayerMatch(host, guest);

    // The match scene precompiles its shaders during the countdown or the first seconds.
    for (const page of [host, guest]) await waitForWarmScene(page);
    const match = await waitForPhase(host, "playing", 20_000);

    // The gear opens the overlay; the clock keeps running under it; the cross closes it.
    await host.getByTestId("hud-settings").click();
    const overlay = host.getByTestId("settings-overlay");
    await expect(overlay).toBeVisible();
    const timer = host.getByTestId("hud-timer");
    const shown = await timer.getAttribute("data-seconds");
    await expect(timer).not.toHaveAttribute("data-seconds", shown ?? "", { timeout: 5_000 });
    await host.getByTestId("settings-close").click();
    await expect(overlay).toBeHidden();

    // The keys reach the game again: the host's chef walks (right, then back).
    const from = await chefPosition(host, match.mySlot);
    if (from === null) throw new Error("the host's chef is not in view");
    await walkInLegs([{ page: host, keys: ["KeyD", "KeyA"] }], host, {
      totalTicks: 60,
      legTicks: 30,
      whileFirstLeg: async () => {
        await expect
          .poll(() => distanceMoved(host, match.mySlot, from), { timeout: 10_000 })
          .toBeGreaterThan(0.3);
      },
    });
    expect(unexpectedConsoleProblems(players), "console errors or warnings").toEqual([]);
  });
});
