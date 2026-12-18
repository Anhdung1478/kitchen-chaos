import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, parseEnv } from "./env";

const DATABASE_URL = "postgresql://kitchen:kitchen@localhost:5432/kitchen_chaos";

describe("parseEnv", () => {
  it("applies defaults for NODE_ENV and PORT", () => {
    expect(parseEnv({ DATABASE_URL })).toEqual({
      NODE_ENV: "development",
      PORT: 122,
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

describe("loadConfig", () => {
  const base = { DATABASE_URL };

  it("applies defaults", () => {
    expect(loadConfig(base)).toEqual({
      nodeEnv: "development",
      port: 122,
      databaseUrl: DATABASE_URL,
      trustProxyHops: 0,
      extraOrigins: [],
      cookieSecure: false,
      testMatchSeconds: null,
      webDistDir: null,
    });
  });

  it.each([
    ["", 122],
    ["8080", 8080],
  ])("reads PORT %j as %j", (value, port) => {
    expect(loadConfig({ ...base, PORT: value }).port).toBe(port);
  });

  it.each(["0", "abc", "65536", "1.5"])("rejects PORT %j", (value) => {
    expect(() => loadConfig({ ...base, PORT: value })).toThrow(/PORT/);
  });

  it("reads KC_TEST_MATCH_SECONDS only under NODE_ENV=test", () => {
    expect(loadConfig(base).testMatchSeconds).toBeNull();
    expect(loadConfig({ ...base, KC_TEST_MATCH_SECONDS: "" }).testMatchSeconds).toBeNull();
    const test = { ...base, NODE_ENV: "test" };
    expect(loadConfig({ ...test, KC_TEST_MATCH_SECONDS: "10" }).testMatchSeconds).toBe(10);
    expect(loadConfig({ ...test, KC_TEST_MATCH_SECONDS: "5" }).testMatchSeconds).toBe(5);
    expect(loadConfig({ ...test, KC_TEST_MATCH_SECONDS: "600" }).testMatchSeconds).toBe(600);
  });

  it.each(["production", "development"])(
    "refuses KC_TEST_MATCH_SECONDS under NODE_ENV=%s",
    (env) => {
      expect(() => loadConfig({ ...base, NODE_ENV: env, KC_TEST_MATCH_SECONDS: "10" })).toThrow(
        "KC_TEST_MATCH_SECONDS is allowed only when NODE_ENV=test",
      );
    },
  );

  it.each(["4", "601", "1.5", "abc", "-10"])("rejects KC_TEST_MATCH_SECONDS %j", (value) => {
    expect(() => loadConfig({ ...base, NODE_ENV: "test", KC_TEST_MATCH_SECONDS: value })).toThrow(
      /KC_TEST_MATCH_SECONDS/,
    );
  });

  it.each([
    [undefined, 0],
    ["", 0],
    ["0", 0],
    ["false", 0],
    ["true", 1],
    ["1", 1],
    ["2", 2],
    ["10", 10],
  ])("reads TRUST_PROXY %j as %j hops", (value, hops) => {
    expect(loadConfig({ ...base, TRUST_PROXY: value }).trustProxyHops).toBe(hops);
  });

  it.each(["yes", "11", "-1", "1.5", "abc", "TRUE"])("rejects TRUST_PROXY %j", (value) => {
    expect(() => loadConfig({ ...base, TRUST_PROXY: value })).toThrow(/TRUST_PROXY/);
  });

  it("normalises EXTRA_ORIGINS to origins", () => {
    expect(
      loadConfig({ ...base, EXTRA_ORIGINS: "https://a.example, http://b.example:8080/" })
        .extraOrigins,
    ).toEqual(["https://a.example", "http://b.example:8080"]);
  });

  it("treats an unset or empty EXTRA_ORIGINS as none", () => {
    expect(loadConfig({ ...base, EXTRA_ORIGINS: "" }).extraOrigins).toEqual([]);
  });

  it.each(["ftp://x", "https://a.example/path", "not a url", "https://a.example, ftp://x"])(
    "rejects EXTRA_ORIGINS %j",
    (value) => {
      expect(() => loadConfig({ ...base, EXTRA_ORIGINS: value })).toThrow(/EXTRA_ORIGINS/);
    },
  );

  it("sets cookieSecure only in production", () => {
    expect(loadConfig({ ...base, NODE_ENV: "production" }).cookieSecure).toBe(true);
    expect(loadConfig({ ...base, NODE_ENV: "test" }).cookieSecure).toBe(false);
  });

  it("reads WEB_DIST_DIR as an absolute path in production", () => {
    const dir = resolve("web-dist");
    expect(loadConfig({ ...base, NODE_ENV: "production", WEB_DIST_DIR: dir }).webDistDir).toBe(dir);
  });

  it.each([undefined, ""])("treats WEB_DIST_DIR %j as no web build", (value) => {
    expect(loadConfig({ ...base, NODE_ENV: "production", WEB_DIST_DIR: value }).webDistDir).toBe(
      null,
    );
  });

  it.each(["development", "test"])("ignores WEB_DIST_DIR when NODE_ENV=%s", (nodeEnv) => {
    const dir = resolve("web-dist");
    expect(loadConfig({ ...base, NODE_ENV: nodeEnv, WEB_DIST_DIR: dir }).webDistDir).toBe(null);
  });

  it("rejects a relative WEB_DIST_DIR in production", () => {
    expect(() =>
      loadConfig({ ...base, NODE_ENV: "production", WEB_DIST_DIR: "apps/web/dist" }),
    ).toThrow(/WEB_DIST_DIR/);
  });
});
