import {
  expectMainMenu,
  newCredentials,
  registerNewAccount,
  submitLogin,
  submitRegistration,
} from "./support/accounts";
import { expireSessions } from "./support/database";
import { debugSession } from "./support/debug";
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

test("a player whose session expires is sent back to Login, and can log in again", async ({
  openPlayer,
}) => {
  const { page, context } = await openPlayer();
  const creds = await registerNewAccount(page);
  const session = await debugSession(page);
  if (session === null) throw new Error("no session after registering");

  // The session ends on the server (its row expires in kitchen_chaos_test); the browser still has
  // its cookie and still shows the main menu.
  expect(await expireSessions(session.userId), "sessions expired").toBe(1);
  expect((await context.cookies()).some((c) => c.name === "kc_session")).toBe(true);
  await expectMainMenu(page, creds.username);

  // (c) An action that needs the server: Profile's GET /api/profile answers 401, and the app ends
  // the session (session.ts: any 401 outside login, register and "me" expires it) and shows Login
  // with its notice (LoginScreen: auth.sessionExpired), Profile kept as the place to come back to.
  await page.getByTestId("menu-profile").click();
  await expect(page.getByTestId("login-submit")).toBeVisible();
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile$/);
  await expect(page.getByTestId("toast")).toHaveText("Your session ended. Please log in again.");
  await expect(page.getByTestId("toast")).toHaveAttribute("data-variant", "warning");
  await expect(page.getByTestId("profile-scroll")).toHaveCount(0);

  // (a) A reload: the "me" check answers 401, so Login.
  await page.reload();
  await expect(page.getByTestId("login-submit")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId("menu-logout")).toHaveCount(0);

  // (b) A protected route opened directly: Login, with the route to come back to.
  await page.goto("/profile");
  await expect(page.getByTestId("login-submit")).toBeVisible();
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile$/);
  await expect(page.getByTestId("profile-scroll")).toHaveCount(0);

  // (d) Logging in again works: a new session, and the main menu.
  await submitLogin(page, creds.username, creds.password);
  await expectMainMenu(page, creds.username);
  await page.reload();
  await expectMainMenu(page, creds.username);
});
