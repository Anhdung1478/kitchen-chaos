import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "./cursor";

const ID = "3f2b8c1e-5a4d-4e6f-9a1b-0c2d3e4f5a6b";
const AT = new Date("2026-03-01T10:04:00.250Z");
const raw = (text: string): string => Buffer.from(text, "utf8").toString("base64url");

describe("cursor", () => {
  it("round-trips a time and an id", () => {
    const cursor = encodeCursor(AT, ID);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(cursor)).toEqual({ endedAt: AT, matchId: ID });
  });

  it.each([
    ["garbage", "garbage"],
    ["empty", ""],
    ["a bad date", raw(`2026-13-45T10:04:00.250Z|${ID}`)],
    ["a date without milliseconds", raw(`2026-03-01T10:04:00Z|${ID}`)],
    ["a non-uuid id", raw("2026-03-01T10:04:00.250Z|not-a-uuid")],
    ["an extra part", raw(`2026-03-01T10:04:00.250Z|${ID}|x`)],
    ["no separator", raw(`2026-03-01T10:04:00.250Z${ID}`)],
    ["an impossible day", raw(`2026-02-31T10:04:00.250Z|${ID}`)],
    ["plain base64 characters", `${encodeCursor(AT, ID)}+/`],
    ["padding", `${encodeCursor(AT, ID)}=`],
    ["too long", "A".repeat(101)],
  ])("rejects %s", (_name, cursor) => {
    expect(decodeCursor(cursor)).toBeNull();
  });
});
