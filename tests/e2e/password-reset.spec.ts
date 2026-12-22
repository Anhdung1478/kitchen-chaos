import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import {
  expectMainMenu,
  newCredentials,
  registerNewAccount,
  submitLogin,
} from "./support/accounts";
import { debugConnection } from "./support/debug";
import { expect, test } from "./support/fixtures";
import { resetMails, waitForResetCode } from "./support/resetMail";

// Password reset by a mailed code, through the screens. Every run uses fresh addresses and every
// player its own client address, so the request limits (3 per email in 15 minutes, 10 per client
// address in an hour) are never near.

test("a mailed code changes the password, and the old password and old sessions are refused", async ({
  openPlayer,
}) => {
  // Where the account is already logged in, with its game socket up.
  const elsewhere = await openPlayer();
  const creds = await registerNewAccount(elsewhere.page);
  await expect.poll(() => debugConnection(elsewhere.page)).toBe("connected");

  const { page } = await openPlayer();
  const newPassword = randomBytes(15).toString("base64url");
  await page.goto("/login");
  await page.getByTestId("login-to-forgot").click();
  await page.getByTestId("forgot-email").fill(creds.email);
  await page.getByTestId("forgot-submit").click();
  await expect(page.getByTestId("forgot-status")).toHaveText(
    "If this email has an account, we sent a code.",
  );
  const code = await waitForResetCode(creds.email);

  // A wrong code: the error is on the code field, and nothing is left of the step.
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
  await page.getByTestId("reset-code").fill(wrong);
  await page.getByTestId("reset-password").fill(newPassword);
  await page.getByTestId("reset-submit").click();
  await expect(page.getByTestId("reset-code-error")).toHaveText(
    "That code is wrong or no longer valid. Check it or ask for a new one.",
  );
  await expect(page.getByTestId("reset-code")).toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL(/\/forgot-password$/);

  // The right one still works.
  await page.getByTestId("reset-code").fill(code);
  await page.getByTestId("reset-submit").click();
  await expect(page.getByTestId("toast")).toHaveText("Password changed! Log in with your new one.");
  await expect(page).toHaveURL(/\/login$/);

  // The other browser is sent to Login without doing anything, and its cookie is worth nothing.
  await expect(elsewhere.page.getByTestId("login-submit")).toBeVisible();
  await expect(elsewhere.page.getByTestId("toast")).toHaveText(
    "Your session ended. Please log in again.",
  );
  expect((await elsewhere.page.request.get("/api/auth/me")).status()).toBe(401);

  // The code is spent.
  expect(
    await confirmReset(page, creds.email, code, randomBytes(15).toString("base64url")),
  ).toEqual({ status: 400, code: "invalid_reset_code" });

  await submitLogin(page, creds.email, creds.password);
  await expect(page.getByTestId("login-error")).toContainText("Wrong username, email or password.");
  await expect(page.getByTestId("menu-logout")).toHaveCount(0);
  await submitLogin(page, creds.email, newPassword);
  await expectMainMenu(page, creds.username);
});

test("in Vietnamese, an email with no account gets the same screen and no code", async ({
  openPlayer,
}) => {
  const owner = await openPlayer();
  const creds = await registerNewAccount(owner.page);
  const unknown = newCredentials().email;
  const sent = "Nếu email này có tài khoản thì tụi mình đã gửi mã rồi nhé.";

  const { page } = await openPlayer();
  await page.goto("/forgot-password");
  await page.getByTestId("language-switch-vi").click();

  const before = (await resetMails(unknown)).noAccount;
  await page.getByTestId("forgot-email").fill(unknown);
  await page.getByTestId("forgot-submit").click();
  await expect(page.getByTestId("forgot-status")).toHaveText(sent);
  const unknownScreen = await codeStepText(page, unknown);
  // The server has finished with the request: it found no account and mailed nothing.
  await expect.poll(async () => (await resetMails(unknown)).noAccount).toBe(before + 1);
  expect((await resetMails(unknown)).codes).toEqual([]);

  await page.getByTestId("reset-change-email").click();
  await page.getByTestId("forgot-email").fill(creds.email);
  await page.getByTestId("forgot-submit").click();
  await expect(page.getByTestId("forgot-status")).toHaveText(sent);
  expect(await codeStepText(page, creds.email), "the same screen as for no account").toBe(
    unknownScreen,
  );

  const newPassword = randomBytes(15).toString("base64url");
  await page.getByTestId("reset-code").fill(await waitForResetCode(creds.email));
  await page.getByTestId("reset-password").fill(newPassword);
  await page.getByTestId("reset-submit").click();
  await expect(page.getByTestId("toast")).toHaveText(
    "Đổi mật khẩu xong rồi! Đăng nhập bằng mật khẩu mới nhé.",
  );
  await expect(page).toHaveURL(/\/login$/);
  await submitLogin(page, creds.email, newPassword);
  await expectMainMenu(page, creds.username);
});

/** Everything the code step shows, without what differs by address and by the second. */
async function codeStepText(page: Page, email: string): Promise<string> {
  await expect(page.getByTestId("reset-email")).toContainText(email);
  const text = await page.locator("main").innerText();
  return text.replace(email, "<email>").replace(/\(\d+ giây\)/, "(n giây)");
}

/** The confirm request as the page itself would send it (same origin), and what it answered. */
async function confirmReset(
  page: Page,
  email: string,
  code: string,
  newPassword: string,
): Promise<{ status: number; code: string | undefined }> {
  return page.evaluate(
    async (body) => {
      const response = await fetch("/api/auth/password-reset/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const answer = (await response.json().catch(() => ({}))) as { error?: { code?: string } };
      return { status: response.status, code: answer.error?.code };
    },
    { email, code, newPassword },
  );
}
