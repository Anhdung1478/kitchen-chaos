import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// Everything the e2e run needs from the machine, in one place: the ports, the database and the
// optional match length. playwright.config.ts and the specs both read it from here.

/** A port of the run: its usual one, or that of the variable, for a second run beside another. */
function port(variable: string, usual: number): number {
  const asked = process.env[variable];
  if (asked === undefined) return usual;
  const chosen = Number(asked);
  if (!Number.isInteger(chosen) || chosen < 1024 || chosen > 65_535) {
    throw new Error(`e2e: ${variable} must be a port from 1024 to 65535, got "${asked}".`);
  }
  return chosen;
}

/** The e2e game server. Not 122 (dev server), never 3000 (the owner's unrelated app). */
export const E2E_SERVER_PORT = port("KC_E2E_SERVER_PORT", 4122);
/** The e2e Vite server (`vite --mode test`). Not 5173 (dev Vite) or 1278 (the live site). */
export const E2E_WEB_PORT = port("KC_E2E_WEB_PORT", 4173);
export const E2E_BASE_URL = `http://localhost:${E2E_WEB_PORT}`;
/**
 * The game-server supervisor's control port (support/gameServerSupervisor.ts), on 127.0.0.1 only:
 * the persistence spec asks it to restart the game server.
 */
export const E2E_CONTROL_PORT = port("KC_E2E_CONTROL_PORT", 4124);
export const E2E_CONTROL_URL = `http://127.0.0.1:${E2E_CONTROL_PORT}`;
/**
 * The production-mode smoke suite (playwright.prod.config.ts): the real server entry with
 * NODE_ENV=production serving the built web app and the API on this one port, as in the container.
 */
export const E2E_PROD_PORT = 4822;
export const E2E_PROD_BASE_URL = `http://localhost:${E2E_PROD_PORT}`;

/** The only database the e2e server may use. */
export const E2E_DATABASE_NAME = "kitchen_chaos_test";
const DEFAULT_TEST_DATABASE_URL = `postgresql://kitchen:kitchen@localhost:5432/${E2E_DATABASE_NAME}`;

const FORBIDDEN_PORTS: ReadonlySet<number> = new Set([3000, 122, 5173, 1278]);
for (const used of [E2E_SERVER_PORT, E2E_WEB_PORT, E2E_CONTROL_PORT, E2E_PROD_PORT]) {
  if (FORBIDDEN_PORTS.has(used)) throw new Error(`e2e: port ${used} is reserved; pick another.`);
}

const LOCAL_DATABASE_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

/** Throws unless the URL names exactly the `kitchen_chaos_test` database on this machine. */
export function assertE2eDatabaseUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("e2e: the test database URL is not a valid URL.");
  }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) {
    throw new Error("e2e: refusing to start: the test database URL must be postgresql://.");
  }
  if (!LOCAL_DATABASE_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `e2e: refusing to start: the database host must be localhost or 127.0.0.1, got "${parsed.hostname}".`,
    );
  }
  const name = decodeURIComponent(parsed.pathname.slice(1));
  if (name !== E2E_DATABASE_NAME) {
    throw new Error(
      `e2e: refusing to start: the database must be "${E2E_DATABASE_NAME}", got "${name}". ` +
        "Check TEST_DATABASE_URL.",
    );
  }
}

// The guard checks itself every time the config loads: these must pass and fail as listed.
for (const [url, accepted] of [
  ["postgresql://u:p@localhost:5432/kitchen_chaos_test", true],
  ["postgres://u:p@127.0.0.1:5432/kitchen_chaos_test?schema=public", true],
  ["postgresql://u:p@localhost:5432/kitchen_chaos", false],
  ["postgresql://u:p@localhost:5432/kitchen_chaos_test_2", false],
  ["postgresql://u:p@localhost:5432/", false],
  ["postgresql://u:p@db.example.com:5432/kitchen_chaos_test", false],
  ["postgresql://u:p@192.168.1.5:5432/kitchen_chaos_test", false],
  ["postgresql://u:p@localhost.example.com/kitchen_chaos_test", false],
  ["mysql://u:p@localhost:3306/kitchen_chaos_test", false],
  ["not a url", false],
] as const) {
  let ok = true;
  try {
    assertE2eDatabaseUrl(url);
  } catch {
    ok = false;
  }
  if (ok !== accepted) throw new Error(`e2e: the database guard misjudged ${url}`);
}

/**
 * TEST_DATABASE_URL from the environment, else from the repository's .env (read, not loaded: the
 * dev DATABASE_URL and PORT in it must not reach the e2e servers), else the docker-compose default.
 */
export function resolveTestDatabaseUrl(): string {
  let url = process.env.TEST_DATABASE_URL;
  if (url === undefined && existsSync(".env")) {
    url = parseEnv(readFileSync(".env", "utf8")).TEST_DATABASE_URL;
  }
  url ??= DEFAULT_TEST_DATABASE_URL;
  assertE2eDatabaseUrl(url);
  return url;
}

/**
 * The play length (after the 3 s countdown) of every e2e match, in seconds: the server's
 * KC_TEST_MATCH_SECONDS (NODE_ENV=test only, 5..600). Long enough for the lobby spec's ~8 s walk
 * and the reconnect spec's reload; short enough that a match left running ends during the run.
 */
export const E2E_MATCH_SECONDS = 45;
