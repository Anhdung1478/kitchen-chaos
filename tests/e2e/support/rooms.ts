import { expect, type Page } from "@playwright/test";
import { debugMatch, type DebugMatch } from "./debug";

/** Host: creates a room from the main menu and returns its code. */
export async function createRoom(page: Page): Promise<string> {
  await page.getByTestId("menu-create-room").click();
  await expect(page.getByTestId("lobby")).toBeVisible();
  const code = (await page.getByTestId("lobby-code").innerText()).replace(/\s/g, "");
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  return code;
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
 * Host and guest (both on the main menu): create, join by code, both ready, the host starts.
 * Returns the room code once both pages show the game canvas.
 */
export async function startTwoPlayerMatch(host: Page, guest: Page): Promise<string> {
  const code = await createRoom(host);
  await joinRoom(guest, code);
  await expect(host.getByTestId("lobby-slot-1")).toHaveAttribute("data-state", "filled");
  await setReady(host);
  await setReady(guest);
  for (const slot of [0, 1]) {
    await expect(host.getByTestId(`lobby-slot-${slot}`)).toHaveAttribute("data-ready", "true");
  }
  await expect(host.getByTestId("lobby-start")).toBeEnabled();
  await host.getByTestId("lobby-start").click();
  for (const page of [host, guest]) {
    await expect(page).toHaveURL(/\/game$/);
    await expect(page.getByTestId("game-canvas").locator("canvas")).toBeVisible();
  }
  return code;
}
