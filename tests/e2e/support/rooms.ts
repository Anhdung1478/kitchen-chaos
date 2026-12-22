import { expect, type Page } from "@playwright/test";
import { debugMatch, debugRoom, type DebugMatch } from "./debug";
import { chapterOf } from "./levels";

/** Host: creates a room from the main menu and returns its code. */
export async function createRoom(page: Page): Promise<string> {
  await page.getByTestId("menu-create-room").click();
  await expect(page.getByTestId("lobby")).toBeVisible();
  const code = (await page.getByTestId("lobby-code").innerText()).replace(/\s/g, "");
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  return code;
}

/**
 * Host, in the lobby: opens the level's chapter in the stage picker, picks the level and waits until
 * the room has it. The e2e server opens every stage (UNLOCK_ALL_STAGES in playwright.config.ts).
 */
export async function pickLevel(host: Page, levelId: string): Promise<void> {
  await host.getByTestId(`lobby-chapter-${chapterOf(levelId)}`).click();
  await host.getByTestId(`lobby-level-${levelId}`).click();
  await expect.poll(async () => (await debugRoom(host))?.levelId).toBe(levelId);
}

/** Types the room code on the main menu and presses Join; does not wait for the outcome. */
export async function submitJoin(page: Page, code: string): Promise<void> {
  await page.getByTestId("menu-join-code").fill(code);
  await page.getByTestId("menu-join-submit").click();
}

export async function joinRoom(page: Page, code: string): Promise<void> {
  await submitJoin(page, code);
  await expect(page.getByTestId("lobby")).toBeVisible();
}

export async function setReady(page: Page): Promise<void> {
  await page.getByTestId("lobby-ready").click();
  await expect(page.getByTestId("lobby-ready")).toHaveText("Wait, not yet");
}

/** Polls until this page's match runtime is in `phase`, and returns it. */
export async function waitForPhase(
  page: Page,
  phase: string,
  timeout = 15_000,
): Promise<DebugMatch> {
  await expect.poll(async () => (await debugMatch(page))?.phase ?? null, { timeout }).toBe(phase);
  const match = await debugMatch(page);
  if (match === null) throw new Error("the match runtime went away");
  return match;
}

/**
 * Host and guests (all on the main menu): create (and pick the level, if given), every guest joins
 * by code, all ready, the host starts. Returns the room code once every page shows the game canvas.
 */
export async function startMatch(
  host: Page,
  guests: readonly Page[],
  opts: {
    levelId?: string;
    /** Runs in the lobby once everyone is ready, just before the host presses Start. */
    beforeStart?: () => Promise<void>;
  } = {},
): Promise<string> {
  const code = await createRoom(host);
  if (opts.levelId !== undefined) {
    await pickLevel(host, opts.levelId);
  }
  for (const [i, guest] of guests.entries()) {
    await joinRoom(guest, code);
    await expect(host.getByTestId(`lobby-slot-${i + 1}`)).toHaveAttribute("data-state", "filled");
  }
  const everyone = [host, ...guests];
  for (const page of everyone) await setReady(page);
  for (const slot of everyone.keys()) {
    await expect(host.getByTestId(`lobby-slot-${slot}`)).toHaveAttribute("data-ready", "true");
  }
  await expect(host.getByTestId("lobby-start")).toBeEnabled();
  await opts.beforeStart?.();
  await host.getByTestId("lobby-start").click();
  for (const page of everyone) {
    await expect(page).toHaveURL(/\/game$/);
    await expect(page.getByTestId("game-canvas").locator("canvas")).toBeVisible();
  }
  return code;
}

export function startTwoPlayerMatch(host: Page, guest: Page): Promise<string> {
  return startMatch(host, [guest]);
}

/** The chef ids the lobby's player slots show on this page, slot 0 first (filled slots only). */
export async function lobbySlotChefs(page: Page, count: number): Promise<string[]> {
  const chefs: string[] = [];
  for (let slot = 0; slot < count; slot += 1) {
    const chef = await page
      .getByTestId(`lobby-slot-${slot}`)
      .locator("[data-chef]")
      .first()
      .getAttribute("data-chef");
    if (chef === null) throw new Error(`lobby slot ${slot} shows no chef`);
    chefs.push(chef);
  }
  return chefs;
}

/** The chef ids of the room's players as this page's room state has them, slot 0 first. */
export async function roomChefs(page: Page): Promise<string[]> {
  const room = await debugRoom(page);
  if (room === null) throw new Error("no room state");
  return [...room.players].sort((a, b) => a.slot - b.slot).map((p) => p.chefId);
}
