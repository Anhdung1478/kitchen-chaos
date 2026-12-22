import { randomBytes } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import {
  expectMainMenu,
  newCredentials,
  registerNewAccount,
  submitLogin,
} from "./support/accounts";
import { debugConnection } from "./support/debug";
import { expect, test } from "./support/fixtures";
import { resetCodes, waitForResetCode } from "./support/resetMail";

// Password reset by a mailed code, through the screens: the address, then the code alone, then the
// same box grown by the new password. Every run uses fresh addresses and every player its own
// client address, so the request limits (3 per email in 15 minutes, 10 per client address in an
// hour) are never near.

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
  await expect(page.getByTestId("forgot-status")).toHaveText("We sent a code to your email.");

  // The code step asks for the code only.
  const codeField = page.getByTestId("reset-code");
  const send = page.getByTestId("reset-verify");
  await expect(send).toHaveText("Send");
  await expect(page.getByTestId("reset-resend")).toBeVisible();
  await expect(page.getByTestId("reset-password")).toHaveCount(0);
  await expect(page.getByTestId("reset-submit")).toHaveCount(0);
  const codeBefore = await boxOf(codeField);
  const sendBefore = await boxOf(send);
  const code = await waitForResetCode(creds.email);

  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
  await codeField.fill(wrong);
  await send.click();
  await expect(page.getByTestId("reset-code-error")).toHaveText(
    "That code is wrong or no longer valid. Check it or ask for a new one.",
  );
  await expect(codeField).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("reset-password")).toHaveCount(0);

  // The right one extends the same box.
  await codeField.fill(code);
  await send.click();
  const passwordField = page.getByTestId("reset-password");
  await expect(passwordField).toBeFocused();
  await expect(page.getByTestId("reset-submit")).toHaveText("Save new password");
  await expect(send).toHaveCount(0);
  await expect(page.getByTestId("reset-resend")).toHaveCount(0);
  await expect(page.getByTestId("reset-change-email")).toBeVisible();
  await expect(page.getByTestId("forgot-to-login")).toBeVisible();
  await expect(codeField).toHaveValue(code);
  await expect(codeField).not.toBeEditable();
  await expect(page).toHaveURL(/\/forgot-password$/);
  expect(await boxOf(codeField), "the code field has not moved").toEqual(codeBefore);
  // The new password starts where "Send" was (its label is the top of the field).
  const label = page.locator("label", { hasText: "New password" });
  await expect.poll(async () => Math.abs((await boxOf(label)).y - sendBefore.y)).toBeLessThan(1);

  await passwordField.fill(newPassword);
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
  expect(await verifyCode(page, creds.email, code)).toEqual({
    status: 400,
    code: "invalid_reset_code",
  });

  await submitLogin(page, creds.email, creds.password);
  await expect(page.getByTestId("login-error")).toContainText("Wrong username, email or password.");
  await expect(page.getByTestId("menu-logout")).toHaveCount(0);
  await submitLogin(page, creds.email, newPassword);
  await expectMainMenu(page, creds.username);
});

test("in Vietnamese, only the email of an account moves on to the code", async ({ openPlayer }) => {
  const owner = await openPlayer();
  const creds = await registerNewAccount(owner.page);
  const unknown = newCredentials().email;

  const { page } = await openPlayer();
  await page.goto("/forgot-password");
  await page.getByTestId("language-switch-vi").click();

  const emailField = page.getByTestId("forgot-email");
  await emailField.fill(unknown);
  await page.getByTestId("forgot-submit").click();
  await expect(page.getByTestId("forgot-email-error")).toHaveText(
    "Chưa có tài khoản nào dùng email này.",
  );
  await expect(emailField).toHaveAttribute("aria-invalid", "true");
  await expect(emailField).toBeFocused();
  await expect(page.getByTestId("reset-code")).toHaveCount(0);

  await emailField.fill(creds.email);
  await page.getByTestId("forgot-submit").click();
  await expect(page.getByTestId("forgot-status")).toHaveText(
    "Tụi mình đã gửi mã tới email của bạn rồi nhé.",
  );
  await expect(page.getByTestId("reset-password")).toHaveCount(0);
  const code = await waitForResetCode(creds.email);
  // Asked for before the known address, whose mail has arrived: nothing was mailed for it.
  expect(await resetCodes(unknown)).toEqual([]);

  await page.getByTestId("reset-code").fill(code);
  await expect(page.getByTestId("reset-verify")).toHaveText("Gửi");
  await page.getByTestId("reset-verify").click();
  await expect(page.getByTestId("reset-announce")).toHaveText(
    "Mã đúng rồi. Giờ đặt mật khẩu mới nhé.",
  );
  const newPassword = randomBytes(15).toString("base64url");
  await page.getByTestId("reset-password").fill(newPassword);
  await expect(page.getByTestId("reset-submit")).toHaveText("Lưu mật khẩu mới");
  await page.getByTestId("reset-submit").click();
  await expect(page.getByTestId("toast")).toHaveText(
    "Đổi mật khẩu xong rồi! Đăng nhập bằng mật khẩu mới nhé.",
  );
  await expect(page).toHaveURL(/\/login$/);
  await submitLogin(page, creds.email, newPassword);
  await expectMainMenu(page, creds.username);
});

/** Where the element is on the page, to the pixel. */
async function boxOf(element: Locator): Promise<{ x: number; y: number; width: number }> {
  const box = await element.boundingBox();
  if (box === null) throw new Error("the element is not on screen");
  return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width) };
}

/** The verify request as the page itself would send it (same origin), and what it answered. */
async function verifyCode(
  page: Page,
  email: string,
  code: string,
): Promise<{ status: number; code: string | undefined }> {
  return page.evaluate(
    async (body) => {
      const response = await fetch("/api/auth/password-reset/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const answer = (await response.json().catch(() => ({}))) as { error?: { code?: string } };
      return { status: response.status, code: answer.error?.code };
    },
    { email, code },
  );
}
