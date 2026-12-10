import { describe, expect, it } from "vitest";
import { hashToken, isWellFormedToken } from "./sessionService";

describe("hashToken", () => {
  it("is the lowercase hex SHA-256 of the token", () => {
    expect(hashToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("is always 64 lowercase hex characters", () => {
    expect(hashToken("A".repeat(43))).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("isWellFormedToken", () => {
  const valid = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJ0123-_9";

  it("accepts a 43-character base64url string", () => {
    expect(valid).toHaveLength(43);
    expect(isWellFormedToken(valid)).toBe(true);
    expect(isWellFormedToken(Buffer.alloc(32, 0xff).toString("base64url"))).toBe(true);
  });

  it("rejects 42 or 44 characters", () => {
    expect(isWellFormedToken(valid.slice(1))).toBe(false);
    expect(isWellFormedToken(`${valid}a`)).toBe(false);
    expect(isWellFormedToken("")).toBe(false);
  });

  it.each(["+", "/", "=", " ", "\n", "é"])("rejects the character %j", (char) => {
    expect(isWellFormedToken(`${valid.slice(1)}${char}`)).toBe(false);
  });

  it("rejects a valid token followed by a newline", () => {
    // A `$` anchor alone would accept a trailing "\n".
    expect(isWellFormedToken(`${valid}\n`)).toBe(false);
  });
});
