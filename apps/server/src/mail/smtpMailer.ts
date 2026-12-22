import { checkEmail } from "@kc/shared";
import { createTransport, type SMTPTransportOptions } from "nodemailer";
import type { SmtpConfig } from "../config/env";
import { LIMITS } from "../config/limits";
import type { Mailer } from "./mailer";
import { resetCodeContent } from "./resetCodeText";

const SENDER_NAME = "Kitchen Chaos";

/**
 * How the server connects: TLS from the first byte on port 465, and mandatory STARTTLS on any other
 * port, so the password never travels unencrypted. Every phase has its own timeout.
 */
export function smtpTransportOptions(config: SmtpConfig): SMTPTransportOptions {
  const secure = config.port === 465;
  return {
    host: config.host,
    port: config.port,
    secure,
    requireTLS: !secure,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: LIMITS.smtpConnectionTimeoutMs,
    greetingTimeout: LIMITS.smtpGreetingTimeoutMs,
    socketTimeout: LIMITS.smtpSocketTimeoutMs,
    dnsTimeout: LIMITS.smtpConnectionTimeoutMs,
    // The mail is built in memory: nothing in it may read a file or fetch an address.
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}

/**
 * Accounts can only hold an address that passed `emailSchema`; this is a second guard, so no value
 * can add a header, a second recipient or an SMTP command. Throws without naming the address.
 */
export function assertPlainAddress(address: string): void {
  if (checkEmail(address) !== null || /[^\x21-\x7e]|[,;:<>()[\]"\\]/.test(address)) {
    throw new TypeError("Not a plain mail address");
  }
}

/** Sends through an SMTP server, one connection per mail. `options` is replaced only by tests. */
export function createSmtpMailer(
  config: SmtpConfig,
  options: SMTPTransportOptions = smtpTransportOptions(config),
): Mailer {
  const transport = createTransport(options);
  return {
    async sendResetCode({ to, code, language }, signal) {
      assertPlainAddress(to);
      await transport.sendMail({
        // Address objects and an explicit envelope: nothing is parsed as an address list.
        from: { name: SENDER_NAME, address: config.from },
        to: { name: "", address: to },
        envelope: { from: config.from, to: [to] },
        ...resetCodeContent(code, language),
        signal,
      });
    },
  };
}
