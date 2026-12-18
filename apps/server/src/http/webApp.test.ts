import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApiErrorSchema } from "@kc/shared";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { createServices } from "../services";
import { createUnitTestDeps } from "../testing/deps";
import { createWebAppRouter } from "./webApp";

const INDEX_HTML = "<!doctype html><title>Kitchen Chaos</title><div id=root></div>";
const ASSET_JS = "console.log('built');";
/** Content of files that must never be served: one beside the web directory, dotfiles inside it. */
const SENTINEL = "SENTINEL-outside-the-web-directory";
const DOTFILE = "DOTFILE-inside-the-web-directory";

let root: string;
let webDir: string;

async function listen(
  webDistDir: string | null,
  only: "app" | "web router" = "app",
): Promise<{ server: Server; url: string }> {
  let handler: express.Express;
  if (only === "web router") {
    handler = express();
    if (webDistDir !== null) handler.use(createWebAppRouter(webDistDir));
  } else {
    const deps = createUnitTestDeps();
    deps.config = { ...deps.config, webDistDir };
    handler = createApp(deps, createServices(deps));
  }
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}` };
}

/** A GET with the path sent exactly as written: fetch would resolve `..` segments first. */
function rawGet(url: string, path: string): Promise<{ status: number; body: string }> {
  const { hostname, port } = new URL(url);
  return new Promise((resolve, reject) => {
    const req = request({ hostname, port, path, method: "GET" }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "kc-web-"));
  webDir = join(root, "web");
  mkdirSync(join(webDir, "assets"), { recursive: true });
  writeFileSync(join(root, "secret.txt"), SENTINEL);
  writeFileSync(join(webDir, ".env"), DOTFILE);
  writeFileSync(join(webDir, "assets", ".hidden.js"), DOTFILE);
  writeFileSync(join(webDir, "index.html"), INDEX_HTML);
  writeFileSync(join(webDir, "assets", "index-AbC123.js"), ASSET_JS);
  writeFileSync(join(webDir, "favicon.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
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

  it.each(["/assets/%E0%A4%A.js", "/%E0%A4%A"])(
    "answers the malformed path %s without the API's JSON or a 5xx",
    async (path) => {
      const response = await fetch(`${url}${path}`);
      expect(response.status).toBeLessThan(500);
      expect(response.headers.get("content-type")).not.toMatch(/json/);
    },
  );

  it.each([
    "/../secret.txt",
    "/assets/../../secret.txt",
    "/%2e%2e/secret.txt",
    "/assets/%2e%2e/%2e%2e/secret.txt",
    "/..%2fsecret.txt",
    "/assets/..%2f..%2fsecret.txt",
    "/..%5csecret.txt",
    "/assets/..%5c..%5csecret.txt",
    "/%252e%252e/secret.txt",
    "/%252e%252e%252fsecret.txt",
    "/assets/%252e%252e%252f%252e%252e%252fsecret.txt",
  ])("never serves the file beside the web directory through %s", async (path) => {
    const response = await rawGet(url, path);
    expect(response.status).toBeLessThan(500);
    expect(response.body).not.toContain(SENTINEL);
  });

  it.each(["/.env", "/assets/.hidden.js", "/%2eenv"])(
    "answers the dotfile %s with a 404",
    async (path) => {
      const response = await rawGet(url, path);
      expect(response.status).toBe(404);
      expect(response.body).not.toContain(DOTFILE);
    },
  );

  it("still requires a session for the API", async () => {
    const response = await fetch(`${url}/api/profile`);
    expect(response.status).toBe(401);
  });
});

describe("the web router on its own", () => {
  let server: Server;
  let url: string;

  beforeAll(async () => {
    ({ server, url } = await listen(webDir, "web router"));
  });

  afterAll(() => close(server));

  it.each(["/api", "/api/unknown", "/api/auth/me", "/socket.io", "/socket.io/anything"])(
    "never answers %s with index.html",
    async (path) => {
      const response = await fetch(`${url}${path}`);
      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toMatch(/text\/plain/);
      expect(await response.text()).not.toContain("Kitchen Chaos");
    },
  );

  it("still answers a page navigation with index.html", async () => {
    const response = await fetch(`${url}/profile`);
    expect(await response.text()).toBe(INDEX_HTML);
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
