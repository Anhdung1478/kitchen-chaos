import {
  expectMainMenu,
  newCredentials,
  registerNewAccount,
  submitLogin,
  submitRegistration,
} from "./support/accounts";
import { expect, test } from "./support/fixtures";

test("register, reload, log out, log in, and the session survives a reload", async ({
  openPlayer,
}) => {
  const { page, context } = await openPlayer();
  const creds = await registerNewAccount(page);

  await page.reload();
  await expectMainMenu(page, creds.username);

  await page.getByTestId("menu-logout").click();
  await expect(page.getByTestId("login-submit")).toBeVisible();
  expect((await context.cookies()).some((c) => c.name === "kc_session")).toBe(false);

  await submitLogin(page, creds.username, creds.password);
  await expectMainMenu(page, creds.username);

  await page.reload();
  await expectMainMenu(page, creds.username);
});

test("registering a username that is taken shows an error", async ({ openPlayer }) => {
  const first = await openPlayer();
  const taken = await registerNewAccount(first.page);

  const second = await openPlayer();
  const creds = { ...newCredentials(), username: taken.username };
  await submitRegistration(second.page, creds);
  await expect(second.page.getByTestId("register-username-error")).toHaveText(
    "That username is taken.",
  );
  await expect(second.page).toHaveURL(/\/register/);
});

test("logging in with a wrong password shows an error", async ({ openPlayer }) => {
  const { page } = await openPlayer();
  const creds = await registerNewAccount(page);
  await page.getByTestId("menu-logout").click();
  await expect(page.getByTestId("login-submit")).toBeVisible();

  await submitLogin(page, creds.username, `${creds.password}x`);
  await expect(page.getByTestId("login-error")).toContainText("Wrong username, email or password.");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId("menu-logout")).toHaveCount(0);
});
