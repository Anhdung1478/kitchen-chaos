import { afterEach, describe, expect, it } from "vitest";
import type { SmtpConfig } from "../config/env";
import { LIMITS } from "../config/limits";
import { startFakeSmtpServer, type FakeSmtpServer } from "../testing/fakeSmtpServer";
import { mailErrorCode, type ResetCodeMail } from "./mailer";
import { assertPlainAddress, createSmtpMailer, smtpTransportOptions } from "./smtpMailer";

const MAIL: ResetCodeMail = { to: "anna@example.com", code: "012345", language: "en" };
const PASSWORD = "app-password";

let server: FakeSmtpServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

function settings(port: number): SmtpConfig {
  return {
    host: "127.0.0.1",
    port,
    user: "game@example.com",
    password: PASSWORD,
    from: "kc@example.com",
  };
}

/** The real options, but willing to talk to the local plain-text server. */
function plainOptions(port: number) {
  return { ...smtpTransportOptions(settings(port)), requireTLS: false, ignoreTLS: true };
}

const never = () => new AbortController().signal;

async function failure(send: Promise<void>): Promise<string> {
  return send.then(
    () => "sent",
    (error: unknown) => mailErrorCode(error),
  );
}

describe("smtpTransportOptions", () => {
  it("uses TLS from the start on 465 and insists on STARTTLS anywhere else", () => {
    expect(smtpTransportOptions(settings(465))).toMatchObject({ secure: true, requireTLS: false });
    expect(smtpTransportOptions(settings(587))).toMatchObject({ secure: false, requireTLS: true });
  });

  it("limits every phase and never lets a mail read a file or an address", () => {
    expect(smtpTransportOptions(settings(465))).toMatchObject({
      connectionTimeout: LIMITS.smtpConnectionTimeoutMs,
      greetingTimeout: LIMITS.smtpGreetingTimeoutMs,
      socketTimeout: LIMITS.smtpSocketTimeoutMs,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  });
});

describe("createSmtpMailer", () => {
  it("sends one mail to one recipient, with text and HTML that both hold the code", async () => {
    server = await startFakeSmtpServer();
    const mailer = createSmtpMailer(settings(server.port), plainOptions(server.port));
    await mailer.sendResetCode(MAIL, never());

    expect(server.mails).toHaveLength(1);
    const [mail] = server.mails;
    expect(mail?.from).toBe("MAIL FROM:<kc@example.com>");
    expect(mail?.to).toEqual(["RCPT TO:<anna@example.com>"]);
    const data = mail?.data ?? "";
    expect(data).toMatch(/^From: Kitchen Chaos <kc@example\.com>\r$/m);
    expect(data).toMatch(/^To: anna@example\.com\r$/m);
    expect(data).toMatch(/^Subject: Your Kitchen Chaos password reset code\r$/m);
    expect(data).toContain("text/plain");
    expect(data).toContain("text/html");
    expect(data.match(/012345/g)).toHaveLength(2);
    expect(data).not.toMatch(/^(Cc|Bcc|Reply-To):/im);
  });

  it.each([
    "anna@example.com\r\nBcc: eve@example.com",
    "anna@example.com\nBcc: eve@example.com",
    "anna@example.com, eve@example.com",
    "anna@example.com> SIZE=1\r\nRCPT TO:<eve@example.com",
    "Anna <anna@example.com>",
    '"anna"@example.com',
    "anna@example.com\0",
    "",
  ])("refuses the address %j before connecting", async (to) => {
    expect(() => assertPlainAddress(to)).toThrow("Not a plain mail address");
    server = await startFakeSmtpServer();
    const mailer = createSmtpMailer(settings(server.port), plainOptions(server.port));
    expect(await failure(mailer.sendResetCode({ ...MAIL, to }, never()))).toBe("TypeError");
    expect(server.commands).toEqual([]);
  });

  it("never sends the password to a server that offers no encryption", async () => {
    server = await startFakeSmtpServer();
    const mailer = createSmtpMailer(settings(server.port)); // the real options
    expect(await failure(mailer.sendResetCode(MAIL, never()))).toMatch(/^E/);
    expect(server.commands.join("\n")).not.toContain("AUTH");
    expect(server.mails).toEqual([]);
  });

  it("reports a refused login as EAUTH, which names nobody", async () => {
    server = await startFakeSmtpServer({ rejectLogin: true });
    const mailer = createSmtpMailer(settings(server.port), plainOptions(server.port));
    expect(await failure(mailer.sendResetCode(MAIL, never()))).toBe("EAUTH");
    expect(server.mails).toEqual([]);
  });

  it("gives up on a server that never greets", async () => {
    server = await startFakeSmtpServer({ silent: true });
    const options = { ...plainOptions(server.port), greetingTimeout: 50 };
    const mailer = createSmtpMailer(settings(server.port), options);
    expect(await failure(mailer.sendResetCode(MAIL, never()))).toBe("ETIMEDOUT");
  });

  it("stops at once when the signal aborts", async () => {
    server = await startFakeSmtpServer({ silent: true });
    const abort = new AbortController();
    const mailer = createSmtpMailer(settings(server.port), plainOptions(server.port));
    const sending = failure(mailer.sendResetCode(MAIL, abort.signal));
    abort.abort();
    expect(await sending).toBe("EABORT");
  });
});
