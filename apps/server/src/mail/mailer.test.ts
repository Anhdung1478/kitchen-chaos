import { describe, expect, it } from "vitest";
import { createConsoleLogger, silentLogger } from "../util/logger";
import { ConsoleMailer } from "./consoleMailer";
import { createMailer, mailErrorCode } from "./mailer";
import { resetCodeContent } from "./resetCodeText";

describe("createMailer", () => {
  it("returns null when mail is off", () => {
    expect(createMailer({ nodeEnv: "production", mail: null }, silentLogger)).toBeNull();
  });

  it("refuses the console sender in production, whatever the configuration says", () => {
    const mail = { kind: "console" } as const;
    expect(() => createMailer({ nodeEnv: "production", mail }, silentLogger)).toThrow(
      /development and tests only/,
    );
    expect(createMailer({ nodeEnv: "development", mail }, silentLogger)).toBeInstanceOf(
      ConsoleMailer,
    );
  });
});

describe("the warning at start", () => {
  it.each([
    ["development", { kind: "console" }, 1],
    ["test", { kind: "console" }, 0],
    ["production", null, 0],
  ] as const)("in %s with %j is logged %i times", (nodeEnv, mail, times) => {
    const warnings: string[] = [];
    const logger = { ...silentLogger, warn: (msg: string) => warnings.push(msg) };
    createMailer({ nodeEnv, mail }, logger);
    expect(warnings).toHaveLength(times);
    if (times > 0) expect(warnings[0]).toContain("codes are printed in this console");
  });
});

describe("ConsoleMailer", () => {
  it("prints the address and the code on one line", async () => {
    const lines: string[] = [];
    const logger = createConsoleLogger({
      includeStack: false,
      sink: (_level, line) => lines.push(line),
    });
    const mailer = new ConsoleMailer("development", logger);
    await mailer.sendResetCode({ to: "a@example.com", code: "004213", language: "vi" });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ to: "a@example.com", code: "004213" });
  });
});

describe("mailErrorCode", () => {
  it.each([
    [Object.assign(new Error("535 anna@example.com"), { code: "EAUTH" }), "EAUTH"],
    [Object.assign(new Error("x"), { code: "anna@example.com" }), "Error"],
    [Object.assign(new Error("x"), { code: 535 }), "Error"],
    [new TypeError("anna@example.com"), "TypeError"],
    ["anna@example.com", "string"],
    [null, "object"],
  ])("names %s without its message", (error, expected) => {
    expect(mailErrorCode(error)).toBe(expected);
  });
});

describe("resetCodeContent", () => {
  it.each([
    ["en", "Your Kitchen Chaos password reset code", "10 minutes"],
    ["vi", "Mã đặt lại mật khẩu Kitchen Chaos của bạn", "10 phút"],
  ] as const)(
    "writes the mail in %s, with the code and no link or image",
    (language, subject, ttl) => {
      const content = resetCodeContent("012345", language);
      expect(content.subject).toBe(subject);
      for (const body of [content.text, content.html]) {
        expect(body).toContain("012345");
        expect(body).toContain(ttl);
        expect(body).not.toMatch(/https?:|<a |<img|src=/i);
      }
      expect(content.html).toContain(`lang="${language}"`);
    },
  );

  it("takes digits only", () => {
    expect(() => resetCodeContent("<b>", "en")).toThrow(TypeError);
  });
});
