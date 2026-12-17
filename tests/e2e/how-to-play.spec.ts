import { registerNewAccount } from "./support/accounts";
import { unexpectedConsoleProblems } from "./support/console";
import { expect, test } from "./support/fixtures";
import { listRecipes } from "./support/levels";

// How to play: reached from the menu, it shows its five sections and one card per recipe in the
// content package, the screen's heading takes the focus after the navigation, and Back returns to
// the menu.

const SECTIONS = ["goal", "controls", "loop", "tips", "recipes"] as const;

test("how to play shows its sections and every recipe, and Back returns to the menu", async ({
  openPlayer,
}) => {
  const player = await openPlayer();
  const { page } = player;
  await registerNewAccount(page);
  // The logged-out session check on the register page answers 401 (a console error).
  player.consoleProblems.length = 0;

  await page.getByTestId("menu-how-to-play").click();
  await expect(page).toHaveURL(/\/how-to-play$/);
  await expect(page.locator("h1")).toBeFocused();
  for (const id of SECTIONS) await expect(page.getByTestId(`howto-section-${id}`)).toBeVisible();

  const recipes = listRecipes().map((r) => r.id);
  expect(recipes.length).toBeGreaterThan(0);
  for (const id of recipes) await expect(page.getByTestId(`howto-recipe-${id}`)).toHaveCount(1);
  await expect(page.locator('[data-testid^="howto-recipe-"]')).toHaveCount(recipes.length);

  await page.getByTestId("nav-back").click();
  await expect(page.getByTestId("menu-logout")).toBeVisible();
  expect(unexpectedConsoleProblems([player]), "console errors or warnings").toEqual([]);
});
