import { io } from "socket.io-client";
import * as msgpackParser from "socket.io-msgpack-parser";
import { expectMainMenu, registerNewAccount, submitLogin } from "../e2e/support/accounts";
import { E2E_PROD_BASE_URL } from "../e2e/support/environment";
import { startMatch } from "../e2e/support/rooms";
import { expect, test } from "./fixtures";

// The production path, end to end (see playwright.prod.config.ts): the headers and the static web
// handler, the API and the socket without a session, and two players who register, meet in a room
// and start a match on the real bundle with its content security policy enforced. The fixture
// fails any test whose pages saw a CSP violation, an uncaught error or a console error (other than
// the logged-out session check's 401). Exactly two registrations per run: the per-address limit is
// 5 an hour, everything comes from one address (TRUST_PROXY=0), and the limiter lives in the
// server's memory, which starts fresh each run.

test.use({ viewport: { width: 480, height: 270 } });

test("the server's headers and the static web handler", async ({ request }) => {
  const home = await request.get("/");
  expect(home.status()).toBe(200);
  expect(home.headers()["content-type"]).toMatch(/^text\/html/);
  const csp = home.headers()["content-security-policy"] ?? "";
  for (const directive of [
    "default-src 'self'",
    "script-src 'self'",
    "script-src-attr 'none'",
    "connect-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "worker-src 'none'",
  ]) {
    expect(
      csp.split(";").map((d) => d.trim()),
      `CSP: ${csp}`,
    ).toContain(directive);
  }
  expect(home.headers()["strict-transport-security"]).toBe("max-age=31536000");
  expect(home.headers()["x-content-type-options"]).toBe("nosniff");
  expect(home.headers()["cache-control"]).toBe("no-cache");

  // A content-hashed script from the page: cached for good.
  const html = await home.text();
  const asset = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
  if (asset === undefined) throw new Error(`no hashed script in index.html: ${html}`);
  const script = await request.get(asset);
  expect(script.status()).toBe(200);
  expect(script.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");

  // A deep link is the app; a missing file, a dotfile and an unknown API route are not.
  const deepLink = await request.get("/profile");
  expect(deepLink.status()).toBe(200);
  expect(await deepLink.text()).toBe(html);
  expect((await request.get("/assets/missing-0000.js")).status()).toBe(404);
  expect((await request.get("/missing.png")).status()).toBe(404);
  expect((await request.get("/.env")).status()).toBe(404);
  const unknown = await request.get("/api/unknown");
  expect(unknown.status()).toBe(404);
  expect(await unknown.json()).toMatchObject({ error: { code: "not_found" } });
});

test("without a session the API answers 401 and the socket handshake is refused", async ({
  request,
}) => {
  const profile = await request.get("/api/profile");
  expect(profile.status()).toBe(401);
  expect(await profile.json()).toMatchObject({ error: { code: "unauthorized" } });

  // The game's own client settings (WebSocket only, msgpack), from the page's origin, no cookie.
  const socket = io(E2E_PROD_BASE_URL, {
    path: "/socket.io",
    transports: ["websocket"],
    parser: msgpackParser,
    reconnection: false,
    extraHeaders: { Origin: E2E_PROD_BASE_URL },
  });
  try {
    const refusal = await new Promise<string>((resolve, reject) => {
      socket.on("connect", () => reject(new Error("the handshake was accepted without a session")));
      socket.on("connect_error", (error) => resolve(error.message));
    });
    expect(refusal).toBe("unauthorized");
  } finally {
    socket.close();
  }
});

test("two players register, meet in a room and start a match on the production bundle", async ({
  openPlayer,
}) => {
  test.setTimeout(120_000);
  const host = await openPlayer();
  const guest = await openPlayer();
  const hostCreds = await registerNewAccount(host.page);
  await registerNewAccount(guest.page);

  // The session cookie as production sets it.
  for (const player of [host, guest]) {
    const cookie = (await player.context.cookies()).find((c) => c.name === "kc_session");
    expect(cookie, "the session cookie").toMatchObject({
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    });
  }

  // Logging in again works too (and sets the same kind of cookie).
  await host.page.getByTestId("menu-logout").click();
  await expect(host.page.getByTestId("login-submit")).toBeVisible();
  await submitLogin(host.page, hostCreds.username, hostCreds.password);
  await expectMainMenu(host.page, hostCreds.username);
  const again = (await host.context.cookies()).find((c) => c.name === "kc_session");
  expect(again).toMatchObject({ secure: true, httpOnly: true, sameSite: "Lax" });

  // A room, the guest joins by code, both ready, Start: the match screen on Starter Kitchen (the
  // map picker's default) with the 3D scene and the HUD.
  await startMatch(host.page, [guest.page]);
  for (const player of [host, guest]) {
    const canvas = player.page.getByTestId("game-canvas").locator("canvas");
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(0);
    expect(box?.height ?? 0).toBeGreaterThan(0);
    await expect(player.page.getByTestId("hud-timer")).toBeVisible({ timeout: 20_000 });
    await expect(player.page.getByTestId("hud-score")).toHaveAttribute("data-score", "0");

    // The first order card shows its pictures: files of the build, cached for good.
    const pictures = player.page.getByTestId("hud-orders").locator("[data-model] img");
    await expect(pictures.first()).toBeVisible({ timeout: 20_000 });
    const src = await pictures.first().getAttribute("src");
    expect(src).toMatch(/^\/assets\/food-[\w-]+\.webp$/);
    const sheet = await player.context.request.get(src ?? "");
    expect(sheet.status()).toBe(200);
    expect(sheet.headers()["content-type"]).toBe("image/webp");
    expect(sheet.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");

    // The game socket: WebSocket, never long-polling.
    expect(player.webSockets.some((url) => new URL(url).pathname === "/socket.io/")).toBe(true);
    expect(player.pollingRequests).toEqual([]);
  }
});
