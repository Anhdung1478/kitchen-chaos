import type { BrowserContext, Page } from "@playwright/test";
import {
  expectMainMenu,
  type Credentials,
  newCredentials,
  registerNewAccount,
  submitLogin,
  submitRegistration,
} from "./support/accounts";
import { expireSessions } from "./support/database";
import { debugSession } from "./support/debug";
import { expect, test, type Player } from "./support/fixtures";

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

test("the register screen fits a window of 1024x576 in both languages", async ({ openPlayer }) => {
  const { page } = await openPlayer();
  await page.setViewportSize({ width: 1024, height: 576 });
  await page.goto("/register");
  for (const language of ["en", "vi"]) {
    await page.getByTestId(`language-switch-${language}`).click();
    await expect(page.getByTestId(`language-switch-${language}`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId("register-submit")).toBeVisible();
    const over = await page.evaluate(() => {
      const { documentElement: root } = (globalThis as unknown as PageGlobals).document;
      return root.scrollHeight - root.clientHeight;
    });
    expect(over, language).toBe(0);
  }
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

// An expired session (its row expires in kitchen_chaos_test while the browser keeps the cookie):
// each way back to Login is proven on its own, from a page that still has the expired cookie, since
// the server's 401 also clears the cookie (auth/middleware.ts) and would make a later step prove
// nothing about the expiry check.
test.describe("an expired session", () => {
  /** A new account on the main menu whose session has expired on the server; the cookie stays. */
  async function expiredPlayer(openPlayer: () => Promise<Player>): Promise<ExpiredPlayer> {
    const { page, context } = await openPlayer();
    const creds = await registerNewAccount(page);
    const session = await debugSession(page);
    if (session === null) throw new Error("no session after registering");
    expect(await expireSessions(session.userId), "sessions expired").toBe(1);
    await expectMainMenu(page, creds.username);
    return { page, context, creds };
  }

  test("an in-app action sends the player to Login with the notice, and logging in again works", async ({
    openPlayer,
  }) => {
    const { page, context, creds } = await expiredPlayer(openPlayer);

    // Profile's GET /api/profile answers 401; the app ends the session (session.ts: any 401 outside
    // login, register and "me") and shows Login with its notice (LoginScreen: auth.sessionExpired),
    // Profile kept as the place to come back to.
    expect(await hasSessionCookie(context), "the expired cookie is still sent").toBe(true);
    await page.getByTestId("menu-profile").click();
    await expectLogin(page, "/profile");
    await expect(page.getByTestId("toast")).toHaveText("Your session ended. Please log in again.");
    await expect(page.getByTestId("toast")).toHaveAttribute("data-variant", "warning");
    await expect(page.getByTestId("profile-scroll")).toHaveCount(0);
    expect(await hasSessionCookie(context), "the 401 cleared the cookie").toBe(false);

    // Logging in again works: a new session, and the main menu.
    await submitLogin(page, creds.username, creds.password);
    await expectMainMenu(page, creds.username);
    await page.reload();
    await expectMainMenu(page, creds.username);
  });

  test("a reload lands on Login", async ({ openPlayer }) => {
    const { page, context } = await expiredPlayer(openPlayer);
    expect(await hasSessionCookie(context), "the expired cookie is still sent").toBe(true);
    // The "me" check answers 401.
    await page.reload();
    await expectLogin(page, null);
    await expect(page.getByTestId("menu-logout")).toHaveCount(0);
    expect(await hasSessionCookie(context), "the 401 cleared the cookie").toBe(false);
  });

  test("a protected route opened directly lands on Login", async ({ openPlayer }) => {
    const { page, context } = await expiredPlayer(openPlayer);
    expect(await hasSessionCookie(context), "the expired cookie is still sent").toBe(true);
    await page.goto("/profile");
    await expectLogin(page, "/profile");
    await expect(page.getByTestId("profile-scroll")).toHaveCount(0);
    expect(await hasSessionCookie(context), "the 401 cleared the cookie").toBe(false);
  });
});

/** What the fit test reads of the page. */
interface PageGlobals {
  document: { documentElement: { scrollHeight: number; clientHeight: number } };
}

interface ExpiredPlayer {
  page: Page;
  context: BrowserContext;
  creds: Credentials;
}

async function hasSessionCookie(context: BrowserContext): Promise<boolean> {
  return (await context.cookies()).some((c) => c.name === "kc_session");
}

/** The login form on /login, with `next` naming the route to come back to (null: none). */
async function expectLogin(page: Page, next: string | null): Promise<void> {
  await expect(page.getByTestId("login-submit")).toBeVisible();
  await expect
    .poll(() => {
      const url = new URL(page.url());
      return { path: url.pathname, next: url.searchParams.get("next") };
    })
    .toEqual({ path: "/login", next });
}
