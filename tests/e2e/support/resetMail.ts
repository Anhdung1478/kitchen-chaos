import { expect } from "@playwright/test";
import { E2E_CONTROL_URL } from "./environment";

// The password-reset mails of the e2e server. NODE_ENV=test always uses the development sender,
// which prints each code on the server's output; the supervisor (gameServerSupervisor.ts) reads it
// there and serves it on its control port. No real mail is ever sent.

/** The codes mailed to the address so far, oldest first. */
export async function resetCodes(to: string): Promise<string[]> {
  const response = await fetch(`${E2E_CONTROL_URL}/reset-mails?to=${encodeURIComponent(to)}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`the supervisor's reset mails: ${response.status}`);
  return ((await response.json()) as { codes: string[] }).codes;
}

/** The newest code mailed to the address; the mail leaves after the request was answered. */
export async function waitForResetCode(to: string): Promise<string> {
  await expect
    .poll(async () => (await resetCodes(to)).length, { message: "a reset code is mailed" })
    .toBeGreaterThan(0);
  const code = (await resetCodes(to)).at(-1);
  if (code === undefined) throw new Error("the reset code went away");
  return code;
}
