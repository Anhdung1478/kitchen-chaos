import { expect } from "@playwright/test";
import { E2E_CONTROL_URL } from "./environment";

// The password-reset mails of the e2e server. NODE_ENV=test always uses the development sender,
// which prints each code on the server's output; the supervisor (gameServerSupervisor.ts) reads it
// there and serves it on its control port. No real mail is ever sent.

interface ResetMails {
  /** The codes printed for the address, oldest first. */
  codes: string[];
  /** Reset requests, for any address, that ended without an account. */
  noAccount: number;
}

export async function resetMails(to: string): Promise<ResetMails> {
  const response = await fetch(`${E2E_CONTROL_URL}/reset-mails?to=${encodeURIComponent(to)}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`the supervisor's reset mails: ${response.status}`);
  return (await response.json()) as ResetMails;
}

/** The newest code mailed to the address; the mail leaves after the request was answered. */
export async function waitForResetCode(to: string): Promise<string> {
  await expect
    .poll(async () => (await resetMails(to)).codes.length, { message: "a reset code is mailed" })
    .toBeGreaterThan(0);
  const code = (await resetMails(to)).codes.at(-1);
  if (code === undefined) throw new Error("the reset code went away");
  return code;
}
