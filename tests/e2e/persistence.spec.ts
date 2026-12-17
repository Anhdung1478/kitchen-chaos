import type { Page } from "@playwright/test";
import type { MatchHistoryResponse, ProfileResponse } from "../../packages/shared/src/index";
import { expectMainMenu, registerNewAccount } from "./support/accounts";
import { unexpectedConsoleProblems } from "./support/console";
import { debugConnection, debugMatch, debugResult, debugRoom, debugSession } from "./support/debug";
import { expect, test, type Player } from "./support/fixtures";
import { ensureGameServerUp, restartGameServer } from "./support/gameServer";
import { chefsBySpawn, cookRamen } from "./support/ramen";
import { createRoom, startMatch, submitJoin, waitForPhase } from "./support/rooms";

// Plan item 7.5: two players play a match and each sees it in their match history and on their
// profile; the game server is restarted (its process exits and a new one starts: rooms and other
// memory are gone, the database stays) and the players are still signed in and everything is still
// there; a second, better match on the same level raises the best score and is marked a personal
// best. A second restart then shows the better score and its stars survive too. Every number is
// compared between the Results screen, the profile and history screens and the REST API (read
// directly, so a cached screen cannot pass for a saved result), not with hard-coded scores.
//
// The first match serves nothing (score 0, so no personal best: the server marks one only for a
// score above 0 that beats the old best); in the second the chefs serve one ramen (score above 0).
// Both on test-kitchen, the only level the ramen helpers can cook on.

const LEVEL = "test-kitchen";

/** The menu's join error for `room_not_found`: catalogue key `error.room_not_found` (apps/web/src/i18n/en.ts). */
const ROOM_NOT_FOUND = "There's no room with that code.";

/**
 * What a page logs while its game server is gone (seen in the runs): its socket.io WebSocket
 * failing, and the dev server's proxy answering 5xx for a request the page made meanwhile.
 */
const SERVER_DOWN_SIGNATURES: readonly RegExp[] = [
  /^error: WebSocket connection to 'ws:\/\/localhost:\d+\/socket\.io\/\?[^']*' failed: /,
  /^error: Failed to load resource: the server responded with a status of 50[234] /,
];

// As in the match specs: software WebGL renders every page on the CPU.
test.use({ viewport: { width: 480, height: 270 } });

// Whatever happened in the test, the next spec finds a running, healthy game server. The after
// hooks get the test's timeout (360 s) again, separately, which fits a recovery (ensureGameServerUp).
test.afterEach(async () => {
  await ensureGameServerUp();
});

/** One finished match as its Results screen showed it. */
interface Played {
  matchId: string;
  score: number;
  stars: number;
  ordersCompleted: number;
  ordersFailed: number;
}

interface Account {
  player: Player;
  username: string;
  userId: string;
}

/** What GET /api/matches and GET /api/profile answer for one player. */
interface Saved {
  history: MatchHistoryResponse;
  profile: ProfileResponse;
}

test("a played match is in every player's history and profile, survives a server restart, and a better match raises the best score", async ({
  openPlayer,
}) => {
  // Two 45 s matches with their lobbies and results (~70 s each), two restarts (~10 s each), and
  // the screen and API checks for both players four times.
  test.setTimeout(360_000);
  const accounts: Account[] = [];
  for (let i = 0; i < 2; i += 1) {
    const player = await openPlayer();
    const creds = await registerNewAccount(player.page);
    // The logged-out session check on the register page answers 401 (a console error).
    player.consoleProblems.length = 0;
    const session = await debugSession(player.page);
    if (session === null) throw new Error("no session after registering");
    accounts.push({ player, username: creds.username, userId: session.userId });
  }
  const pages = accounts.map((a) => a.player.page);
  const [host, guest] = pages;
  if (host === undefined || guest === undefined) throw new Error("two players expected");

  // The first match: nobody cooks.
  const first = await playMatch(host, guest, async () => undefined);
  for (const page of pages) await expect(page.getByTestId("results-personal-best")).toHaveCount(0);
  await leaveRoom(host, guest);
  const afterFirst: Played[] = [first];
  const bestAfterFirst = { [first.matchId]: false };
  for (const page of pages) await expectRecorded(page, afterFirst, bestAfterFirst);

  // Restart: the same answers from the new server, and the screens show them again.
  // The host opens a room first: rooms live only in the server's memory, so after the restart its
  // code must no longer be joinable.
  let before = await Promise.all(pages.map(readSaved));
  const code = await createRoom(host);
  await restartAndSignIn(accounts, "first restart");
  // restartAndSignIn waited for every page's game socket to connect, so the join reaches the new
  // server, which answers room_not_found.
  await submitJoin(guest, code);
  await expect(guest.getByTestId("menu-join-error")).toHaveText(ROOM_NOT_FOUND);
  await expect(guest.getByTestId("lobby")).toHaveCount(0);
  expect(await debugRoom(guest), "the guest is in no room").toBeNull();
  await guest.goto("/");
  await expect(guest.getByTestId("menu-logout")).toBeVisible();
  expect(await Promise.all(pages.map(readSaved)), "saved data after the first restart").toEqual(
    before,
  );
  for (const page of pages) await expectRecorded(page, afterFirst, bestAfterFirst);

  // The second match, on the new server: the chefs serve a ramen.
  const second = await playMatch(host, guest, async () => {
    await cookRamen(await chefsBySpawn([host, guest]));
  });
  expect(second.score, "the second match scores more than the first").toBeGreaterThan(first.score);
  // Without a star in the second match, "its stars survive the restart" would prove nothing.
  expect(second.stars, "the second match earns a star").toBeGreaterThan(0);
  expect(second.stars, "the second match earns more stars than the first").toBeGreaterThan(
    first.stars,
  );
  test.info().annotations.push({ type: "matches", description: JSON.stringify({ first, second }) });
  for (const page of pages) await expect(page.getByTestId("results-personal-best")).toBeVisible();
  await leaveRoom(host, guest);
  const afterSecond: Played[] = [second, first];
  const bestAfterSecond = { [first.matchId]: false, [second.matchId]: true };
  for (const page of pages) await expectRecorded(page, afterSecond, bestAfterSecond);

  // And the better score and its stars survive a restart too.
  before = await Promise.all(pages.map(readSaved));
  await restartAndSignIn(accounts, "second restart");
  expect(await Promise.all(pages.map(readSaved)), "saved data after the second restart").toEqual(
    before,
  );
  for (const page of pages) await expectRecorded(page, afterSecond, bestAfterSecond);

  expect(
    unexpectedConsoleProblems(accounts.map((a) => a.player)),
    "console errors or warnings",
  ).toEqual([]);
});

/**
 * Host and guest (on the main menu) play one match on LEVEL: `play` runs once both are playing;
 * then the match runs out and both reach the Results screen with the result saved. Returns the
 * result, which both pages and the screen agree on.
 */
async function playMatch(host: Page, guest: Page, play: () => Promise<void>): Promise<Played> {
  await startMatch(host, [guest], { levelId: LEVEL });
  for (const page of [host, guest]) await waitForPhase(page, "playing", 20_000);
  await play();
  const left = (await debugMatch(host))?.timeLeft ?? 60;
  const seen: Played[] = [];
  for (const page of [host, guest]) {
    await expect(page.getByTestId("results")).toBeVisible({ timeout: (left + 30) * 1000 });
    await expect(page.getByTestId("results-saving")).toHaveAttribute("data-status", "saved", {
      timeout: 20_000,
    });
    const result = await debugResult(page);
    if (result === null) throw new Error("no result on the Results screen");
    expect(result.levelId).toBe(LEVEL);
    await expect(page.getByTestId("results-score")).toHaveText(String(result.score));
    await expect(page.getByTestId("results-stars")).toHaveAttribute(
      "data-stars",
      String(result.stars),
    );
    seen.push({
      matchId: result.matchId,
      score: result.score,
      stars: result.stars,
      ordersCompleted: result.ordersCompleted,
      ordersFailed: result.ordersFailed,
    });
  }
  expect(seen[1], "both players' Results screens show the same result").toEqual(seen[0]);
  const played = seen[0];
  if (played === undefined) throw new Error("no result");
  return played;
}

/** From the Results screen back to the main menu: the guest leaves, then the host. */
async function leaveRoom(host: Page, guest: Page): Promise<void> {
  await guest.getByTestId("results-leave").click();
  await expect(guest.getByTestId("menu-logout")).toBeVisible();
  await host.getByTestId("results-back-to-lobby").click();
  await expect(host.getByTestId("lobby")).toBeVisible();
  await host.getByTestId("lobby-leave").click();
  await expect(host.getByTestId("menu-logout")).toBeVisible();
}

async function getJson<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get(path);
  expect(response.status(), `GET ${path}`).toBe(200);
  return (await response.json()) as T;
}

/** The player's saved matches and profile, straight from the REST API. */
async function readSaved(page: Page): Promise<Saved> {
  return {
    history: await getJson<MatchHistoryResponse>(page, "/api/matches?limit=20"),
    profile: await getJson<ProfileResponse>(page, "/api/profile"),
  };
}

/**
 * This player (on the main menu) has exactly `played` (newest first) on LEVEL: in the REST API,
 * on the profile screen (stats tiles, the level's row, the recent matches) and on the history
 * screen (one row per match, with its score, stars and personal-best mark). Ends on the main menu.
 */
async function expectRecorded(
  page: Page,
  played: readonly Played[],
  personalBest: Readonly<Record<string, boolean>>,
): Promise<void> {
  const bestScore = Math.max(...played.map((p) => p.score));
  const bestStars = Math.max(...played.map((p) => p.stars));
  const count = played.length;

  // The API.
  const { history, profile } = await readSaved(page);
  expect(history.nextCursor).toBeNull();
  expect(
    history.matches.map((m) => ({
      matchId: m.matchId,
      levelId: m.levelId,
      score: m.finalScore,
      stars: m.stars,
      ordersCompleted: m.ordersCompleted,
      ordersFailed: m.ordersFailed,
      personalBest: m.personalBest,
    })),
    "GET /api/matches",
  ).toEqual(
    played.map((p) => ({
      matchId: p.matchId,
      levelId: LEVEL,
      score: p.score,
      stars: p.stars,
      ordersCompleted: p.ordersCompleted,
      ordersFailed: p.ordersFailed,
      personalBest: personalBest[p.matchId] ?? false,
    })),
  );
  expect(profile.profile, "GET /api/profile").toMatchObject({
    matchesPlayed: count,
    bestScore,
    totalStars: bestStars,
  });
  expect(profile.levelProgress, "GET /api/profile level progress").toEqual([
    { levelId: LEVEL, bestScore, bestStars, matchesCompleted: count },
  ]);

  // The profile screen.
  await page.getByTestId("menu-profile").click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByTestId("profile-stat-matches")).toHaveAttribute(
    "data-value",
    String(count),
  );
  await expect(page.getByTestId("profile-stat-best-score")).toHaveAttribute(
    "data-value",
    String(bestScore),
  );
  await expect(page.getByTestId("profile-stat-stars")).toHaveAttribute(
    "data-value",
    String(bestStars),
  );
  const level = page.getByTestId(`profile-level-${LEVEL}`);
  await expect(level).toHaveAttribute("data-best-score", String(bestScore));
  await expect(level).toHaveAttribute("data-stars", String(bestStars));
  await expect(level).toHaveAttribute("data-matches", String(count));
  for (const p of played)
    await expect(page.getByTestId(`profile-recent-${p.matchId}`)).toBeVisible();

  // The history screen, through "See all".
  await page.getByTestId("profile-see-all").click();
  await expect(page).toHaveURL(/\/history$/);
  for (const p of played) {
    const row = page.getByTestId(`history-row-${p.matchId}`);
    await expect(row).toHaveAttribute("data-score", String(p.score));
    await expect(row).toHaveAttribute("data-stars", String(p.stars));
    await expect(row).toHaveAttribute("data-level", LEVEL);
    const best = personalBest[p.matchId] ?? false;
    await expect(row).toHaveAttribute("data-personal-best", String(best));
    // The visible badge, in the row's last cell.
    if (best) await expect(row.locator("td").last()).not.toBeEmpty();
    else await expect(row.locator("td").last()).toBeEmpty();
  }
  await expect(page.locator('[data-testid^="history-row-"]')).toHaveCount(count);
  await expect(page.getByTestId("history-empty")).toHaveCount(0);

  await page.goto("/");
  await expect(page.getByTestId("menu-logout")).toBeVisible();
}

/**
 * Restarts the game server (a new process: the old one's exit is reported), then reloads every
 * page: each player is still signed in (the session lives in the database), on the main menu, with
 * the game socket connected to the new server. Of the console messages logged while the server was
 * gone (from the restart request until it answered again), those that match SERVER_DOWN_SIGNATURES
 * are moved to an annotation; every other message, and everything from the reload on, still counts.
 */
async function restartAndSignIn(accounts: readonly Account[], label: string): Promise<void> {
  const marks = accounts.map((a) => a.player.consoleProblems.length);
  const restart = await restartGameServer();
  expect(restart.oldPid, "a game server was running").not.toBeNull();
  expect(restart.oldExit, "the old game server exited").not.toBeNull();
  expect(restart.newPid, "a new game server process").not.toBe(restart.oldPid);

  const whileDown: string[] = [];
  for (const [i, { player }] of accounts.entries()) {
    const logged = player.consoleProblems.splice(marks[i] ?? 0);
    for (const text of logged) {
      if (SERVER_DOWN_SIGNATURES.some((re) => re.test(text)))
        whileDown.push(`client ${i}: ${text}`);
      else player.consoleProblems.push(text);
    }
  }
  for (const { player, username, userId } of accounts) {
    await player.page.reload();
    await expectMainMenu(player.page, username);
    await expect.poll(async () => (await debugSession(player.page))?.userId).toBe(userId);
    await expect.poll(() => debugConnection(player.page)).toBe("connected");
    const me = await player.page.request.get("/api/auth/me");
    expect(me.status(), "GET /api/auth/me after the restart").toBe(200);
  }
  test.info().annotations.push({
    type: label,
    description: JSON.stringify({ ...restart, consoleWhileDown: whileDown }),
  });
}
