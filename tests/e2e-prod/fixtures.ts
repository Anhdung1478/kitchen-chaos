import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import { E2E_PROD_BASE_URL } from "../e2e/support/environment";

/** One player in the production smoke suite: a browser context of its own. */
export interface ProdPlayer {
  context: BrowserContext;
  page: Page;
  /** Console errors, as "url: text"; only the logged-out session probe's 401 is expected. */
  consoleErrors: string[];
  pageErrors: string[];
  /** WebSocket URLs the page opened. */
  webSockets: string[];
  /** Socket.IO requests over HTTP long-polling (the client must use WebSocket only). */
  pollingRequests: string[];
}

/**
 * Installed in every page before any app code: records each `securitypolicyviolation` event. As a
 * string, since this project's TypeScript has no DOM library.
 */
const RECORD_VIOLATIONS = `
  globalThis.__cspViolations = [];
  document.addEventListener("securitypolicyviolation", (event) => {
    globalThis.__cspViolations.push(event.effectiveDirective + " blocked " + (event.blockedURI || "(inline)"));
  });
`;

/** The content security policy violations the page has seen so far. */
export async function cspViolations(page: Page): Promise<string[]> {
  return page.evaluate(() => [
    ...((globalThis as { __cspViolations?: string[] }).__cspViolations ?? []),
  ]);
}

/**
 * The console error Chromium logs for the logged-out session check (GET /api/auth/me answering
 * 401 on the first page load), the one expected console error.
 */
function isSessionProbe401(text: string, url: string): boolean {
  return (
    text.startsWith("Failed to load resource: the server responded with a status of 401") &&
    new URL(url).pathname === "/api/auth/me"
  );
}

export const test = base.extend<{ openPlayer: () => Promise<ProdPlayer> }>({
  openPlayer: async ({ browser, viewport }, use) => {
    const players: ProdPlayer[] = [];
    await use(async () => {
      const context = await browser.newContext({ baseURL: E2E_PROD_BASE_URL, viewport });
      await context.addInitScript({ content: RECORD_VIOLATIONS });
      const page = await context.newPage();
      const player: ProdPlayer = {
        context,
        page,
        consoleErrors: [],
        pageErrors: [],
        webSockets: [],
        pollingRequests: [],
      };
      page.on("pageerror", (error) => player.pageErrors.push(error.message));
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        const url = message.location().url;
        if (isSessionProbe401(message.text(), url)) return;
        player.consoleErrors.push(`${url}: ${message.text()}`);
      });
      page.on("websocket", (ws) => player.webSockets.push(ws.url()));
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (
          url.pathname.startsWith("/socket.io/") &&
          url.searchParams.get("transport") === "polling"
        )
          player.pollingRequests.push(request.url());
      });
      players.push(player);
      return player;
    });
    // Every page: no content security policy violation, no uncaught error, no unexpected console
    // error, whatever the test did.
    const problems: string[] = [];
    for (const [i, player] of players.entries()) {
      const violations = player.page.isClosed() ? [] : await cspViolations(player.page);
      problems.push(
        ...violations.map((v) => `client ${i}: CSP violation: ${v}`),
        ...player.pageErrors.map((e) => `client ${i}: uncaught: ${e}`),
        ...player.consoleErrors.map((e) => `client ${i}: console error: ${e}`),
      );
    }
    for (const player of players) await player.context.close();
    expect(problems, "CSP violations, uncaught errors and console errors").toEqual([]);
  },
});

export { expect };
