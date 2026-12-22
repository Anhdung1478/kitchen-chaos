import type { Language } from "@kc/shared";
import type { MailConfig } from "../config/env";
import type { Logger } from "../util/logger";
import { ConsoleMailer } from "./consoleMailer";
import { createSmtpMailer } from "./smtpMailer";

/** A password-reset code on its way to the owner of an account. */
export interface ResetCodeMail {
  /** One plain address, as stored with the account. */
  to: string;
  code: string;
  language: Language;
}

/** Sends the server's mails. There is only one kind: the password-reset code. */
export interface Mailer {
  /** Resolves once the mail is handed over; rejects on any failure and when `signal` aborts. */
  sendResetCode(mail: ResetCodeMail, signal: AbortSignal): Promise<void>;
}

/** The sender the configuration asks for; null when mail is off (`503 mail_unavailable`). */
export function createMailer(
  config: { nodeEnv: string; mail: MailConfig | null },
  logger: Logger,
): Mailer | null {
  if (config.mail === null) return null;
  if (config.mail.kind === "console") {
    const mailer = new ConsoleMailer(config.nodeEnv, logger);
    if (config.nodeEnv === "development") {
      logger.warn(
        "No mail account is set: password reset codes are printed in this console (development only)",
      );
    }
    return mailer;
  }
  return createSmtpMailer(config.mail);
}

/**
 * What may be logged about a failed send: the error's code (`EAUTH`, `ETIMEDOUT`, ...) or its class.
 * Never its message, which can quote the recipient or the mail server's answer.
 */
export function mailErrorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const { code } = error;
    if (typeof code === "string" && /^[A-Z][A-Z0-9_]{0,39}$/.test(code)) return code;
  }
  return error instanceof Error ? error.constructor.name : typeof error;
}
