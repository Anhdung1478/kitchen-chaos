import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const DATABASE_URL = "postgresql://kitchen:kitchen@localhost:5432/kitchen_chaos";

describe("parseEnv", () => {
  it("applies defaults for NODE_ENV and PORT", () => {
    expect(parseEnv({ DATABASE_URL })).toEqual({
      NODE_ENV: "development",
      PORT: 3100,
      DATABASE_URL,
    });
  });

  it("reads PORT as a number", () => {
    expect(parseEnv({ DATABASE_URL, PORT: "4100" }).PORT).toBe(4100);
  });

  it("accepts test and production as NODE_ENV", () => {
    expect(parseEnv({ DATABASE_URL, NODE_ENV: "test" }).NODE_ENV).toBe("test");
    expect(parseEnv({ DATABASE_URL, NODE_ENV: "production" }).NODE_ENV).toBe("production");
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it("rejects a DATABASE_URL that is not a postgresql URL", () => {
    expect(() => parseEnv({ DATABASE_URL: "mysql://localhost/db" })).toThrow(/DATABASE_URL/);
  });

  it("rejects a PORT that is not a valid port number", () => {
    expect(() => parseEnv({ DATABASE_URL, PORT: "70000" })).toThrow(/PORT/);
    expect(() => parseEnv({ DATABASE_URL, PORT: "abc" })).toThrow(/PORT/);
  });

  it("rejects an unknown NODE_ENV", () => {
    expect(() => parseEnv({ DATABASE_URL, NODE_ENV: "staging" })).toThrow(/NODE_ENV/);
  });
});
