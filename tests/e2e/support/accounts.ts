import { randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export interface Credentials {
  username: string;
  email: string;
  password: string;
}

/** Fresh credentials for this run: a random username, a reserved-domain email, a random password. */
export function newCredentials(): Credentials {
  const username = `e2e_${randomBytes(6).toString("hex")}`;
  return {
    username,
    email: `${username}@example.test`,
    password: randomBytes(15).toString("base64url"),
  };
}

/** Fills and submits the register form; does not wait for the outcome. */
export async function submitRegistration(page: Page, creds: Credentials): Promise<void> {
  await page.goto("/register");
  await page.getByTestId("register-username").fill(creds.username);
  await page.getByTestId("register-email").fill(creds.email);
  await page.getByTestId("register-password").fill(creds.password);
  await page.getByTestId("register-submit").click();
}

/** Fills and submits the login form; does not wait for the outcome. */
export async function submitLogin(page: Page, identifier: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByTestId("login-identifier").fill(identifier);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
}

/** Registers through the UI and waits for the main menu. */
export async function registerNewAccount(page: Page): Promise<Credentials> {
  const creds = newCredentials();
  await submitRegistration(page, creds);
  await expectMainMenu(page, creds.username);
  return creds;
}

export async function expectMainMenu(page: Page, username: string): Promise<void> {
  await expect(page.getByTestId("menu-logout")).toBeVisible();
  await expect(page.getByTestId("menu-greeting")).toContainText(username);
}

/**
 * Sets this account's graphics quality the way the app saves it (GET then PUT /api/settings, from
 * the page, so the request is same-origin), then reloads so the settings store loads it.
 */
export async function setGraphicsQuality(
  page: Page,
  quality: "low" | "medium" | "high",
): Promise<void> {
  const status = await page.evaluate(async (q) => {
    const json = { accept: "application/json" };
    const got = await fetch("/api/settings", { headers: json, credentials: "same-origin" });
    const { settings } = (await got.json()) as { settings: Record<string, unknown> };
    const put = await fetch("/api/settings", {
      method: "PUT",
      headers: { ...json, "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ ...settings, graphics: { quality: q } }),
    });
    return put.status;
  }, quality);
  expect(status, "PUT /api/settings").toBe(200);
  await page.reload();
  await expect(page.getByTestId("menu-logout")).toBeVisible();
}
