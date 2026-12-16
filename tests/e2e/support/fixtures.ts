import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import { E2E_BASE_URL } from "./environment";

/** One simulated player: a browser context of its own (cookies, storage, client address). */
export interface Player {
  context: BrowserContext;
  page: Page;
  /** Uncaught page errors seen so far; the fixture fails the test if any are left at the end. */
  pageErrors: string[];
}

let nextAddress = Math.floor(Math.random() * 60_000);

/** A distinct address in 198.18.0.0/15 (reserved for benchmarking, never a real client). */
function fakeClientAddress(): string {
  nextAddress = (nextAddress + 1) % 65_024;
  return `198.18.${Math.floor(nextAddress / 254)}.${(nextAddress % 254) + 1}`;
}

export const test = base.extend<{ openPlayer: () => Promise<Player> }>({
  openPlayer: async ({ browser }, use) => {
    const players: Player[] = [];
    await use(async () => {
      const context = await browser.newContext({
        baseURL: E2E_BASE_URL,
        extraHTTPHeaders: { "X-Forwarded-For": fakeClientAddress() },
      });
      const page = await context.newPage();
      const player: Player = { context, page, pageErrors: [] };
      page.on("pageerror", (error) => player.pageErrors.push(error.message));
      players.push(player);
      return player;
    });
    const errors = players.flatMap((p) => p.pageErrors);
    for (const player of players) await player.context.close();
    expect(errors, "uncaught errors in the page").toEqual([]);
  },
});

export { expect };
