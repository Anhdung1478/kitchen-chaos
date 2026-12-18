import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApiErrorSchema } from "@kc/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { createServices } from "../services";
import { createUnitTestDeps } from "../testing/deps";
import { createWebAppRouter } from "./webApp";

const INDEX_HTML = "<!doctype html><title>Kitchen Chaos</title><div id=root></div>";
const ASSET_JS = "console.log('built');";

let webDir: string;

async function listen(webDistDir: string | null): Promise<{ server: Server; url: string }> {
  const deps = createUnitTestDeps();
  deps.config = { ...deps.config, webDistDir };
  const server = createServer(createApp(deps, createServices(deps)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}` };
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

beforeAll(() => {
  webDir = mkdtempSync(join(tmpdir(), "kc-web-"));
  mkdirSync(join(webDir, "assets"));
  writeFileSync(join(webDir, "index.html"), INDEX_HTML);
  writeFileSync(join(webDir, "assets", "index-AbC123.js"), ASSET_JS);
  writeFileSync(join(webDir, "favicon.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
});

afterAll(() => {
  rmSync(webDir, { recursive: true, force: true });
});

describe("createWebAppRouter", () => {
  it("refuses a directory without index.html", () => {
    const empty = mkdtempSync(join(tmpdir(), "kc-web-empty-"));
    try {
      expect(() => createWebAppRouter(empty)).toThrow(/index\.html/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe("the app with a web build directory", () => {
  let server: Server;
  let url: string;

  beforeAll(async () => {
    ({ server, url } = await listen(webDir));
  });

  afterAll(() => close(server));

  it("serves index.html at / with no-cache", async () => {
    const response = await fetch(`${url}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/text\/html/);
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(await response.text()).toBe(INDEX_HTML);
  });

  it("serves a hashed asset with a long immutable cache", async () => {
    const response = await fetch(`${url}/assets/index-AbC123.js`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/javascript/);
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await response.text()).toBe(ASSET_JS);
  });

  it("serves a file outside assets/ with no-cache", async () => {
    const response = await fetch(`${url}/favicon.svg`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-cache");
  });

  it.each(["/profile", "/lobby", "/how-to-play", "/some/deep/link"])(
    "answers the navigation %s with index.html",
    async (path) => {
      const response = await fetch(`${url}${path}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toMatch(/text\/html/);
      expect(response.headers.get("cache-control")).toBe("no-cache");
      expect(await response.text()).toBe(INDEX_HTML);
    },
  );

  it.each(["/assets/missing-XyZ.js", "/assets/nested/thing", "/missing.png", "/robots.txt"])(
    "answers the missing file %s with a plain 404, not index.html",
    async (path) => {
      const response = await fetch(`${url}${path}`);
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).not.toMatch(/html/);
      expect(await response.text()).not.toContain("Kitchen Chaos");
    },
  );

  it("keeps an unknown /api path a JSON 404 not_found", async () => {
    const response = await fetch(`${url}/api/unknown`);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toMatch(/application\/json/);
    const body: unknown = await response.json();
    expect(ApiErrorSchema.parse(body).error.code).toBe("not_found");
  });

  it("does not answer /socket.io/ paths with index.html", async () => {
    const response = await fetch(`${url}/socket.io/anything`);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Kitchen Chaos");
  });

  it("does not answer a POST to a page path with index.html", async () => {
    const response = await fetch(`${url}/profile`, { method: "POST", headers: { origin: url } });
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Kitchen Chaos");
  });

  it("answers an unsatisfiable range on a page with a plain 416, not the API's JSON", async () => {
    const response = await fetch(`${url}/profile`, { headers: { range: "bytes=999999-" } });
    expect(response.status).toBe(416);
    expect(response.headers.get("content-type")).toMatch(/text\/plain/);
    expect(await response.text()).not.toContain("validation");
  });

  it("answers an unsatisfiable range on an asset without the API's JSON", async () => {
    const response = await fetch(`${url}/assets/index-AbC123.js`, {
      headers: { range: "bytes=999999-" },
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(response.headers.get("content-type")).not.toMatch(/json/);
  });

  it.each([
    "/assets/%E0%A4%A.js",
    "/%E0%A4%A",
    "/%2e%2e/%2e%2e/etc/passwd",
    "/assets/..%2f..%2findex.html",
  ])("answers the malformed or escaping path %s without the API's JSON or a 5xx", async (path) => {
    const response = await fetch(`${url}${path}`);
    expect(response.status).toBeLessThan(500);
    expect(response.headers.get("content-type")).not.toMatch(/json/);
    expect(await response.text()).not.toContain("passwd");
  });

  it("still requires a session for the API", async () => {
    const response = await fetch(`${url}/api/profile`);
    expect(response.status).toBe(401);
  });
});

describe("the app without a web build directory", () => {
  let server: Server;
  let url: string;

  beforeAll(async () => {
    ({ server, url } = await listen(null));
  });

  afterAll(() => close(server));

  it.each(["/", "/index.html", "/profile", "/assets/index-AbC123.js"])(
    "serves nothing at %s",
    async (path) => {
      const response = await fetch(`${url}${path}`);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("Kitchen Chaos");
    },
  );
});
