// Runs the e2e game server as a child process and restarts it on request, so the persistence spec
// can stop the server for real and start a fresh one (in-memory rooms gone, the database kept).
//
// Playwright starts this script as the "server" web server (playwright.config.ts), with the game
// server's environment (PORT, DATABASE_URL = kitchen_chaos_test, NODE_ENV=test, ...), from
// apps/server. It starts `tsx src/server.ts` there with that environment and serves a control API
// on 127.0.0.1:KC_E2E_CONTROL_PORT:
//
//   GET  /status   -> 200 { pid, healthy, restarting }   pid null while no server runs
//   POST /restart  -> 200 { oldPid, newPid, oldExit } once the old server's process tree has exited,
//                     its port is free, and the new server answers GET /api/health;
//                     500 { error } otherwise. A restart with no server running just starts one; a
//                     request while a restart runs waits for that one and gets its answer.
//   GET  /reset-mails?to=<address>
//                  -> 200 { codes, noAccount }   the reset codes the server's development sender
//                     printed for that address, oldest first, and how many reset requests (for any
//                     address) ended without an account. Both are read from the server's output
//                     (support/resetMail.ts) and kept in memory only.
//   anything else  -> 404; a request with an Origin header or another Host -> 403, so a web page on
//                     this machine cannot restart the server.
//
// Its events (server started, exited by itself, restarted, a failed kill) go to the file
// KC_E2E_SUPERVISOR_LOG (test-results/e2e-supervisor.log, emptied when the supervisor starts):
// Playwright does not show a web server's output, and the game server's own log would flood the
// run's.
//
// When Playwright ends the run it kills this process tree (taskkill /T /F on Windows), which takes
// the game server with it; a SIGINT or SIGTERM here also kills the game server's tree first.

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";

const GAME_PORT = Number(process.env.PORT);
const CONTROL_PORT = Number(process.env.KC_E2E_CONTROL_PORT);
if (!Number.isInteger(GAME_PORT) || !Number.isInteger(CONTROL_PORT)) {
  throw new Error("gameServerSupervisor: PORT and KC_E2E_CONTROL_PORT must be set");
}
const LOG_FILE = process.env.KC_E2E_SUPERVISOR_LOG;
const SERVER_DIR = process.cwd();
const TSX_CLI = createRequire(join(SERVER_DIR, "package.json")).resolve("tsx/cli");

/** The old server's process tree must be gone within this. */
const STOP_TIMEOUT_MS = 15_000;
/** The new server must answer GET /api/health within this (tsx compiles the server on start). */
const START_TIMEOUT_MS = 60_000;
/** taskkill must finish within this. */
const KILL_TIMEOUT_MS = 10_000;
/** The only Host values the control API answers. */
const CONTROL_HOSTS: ReadonlySet<string> = new Set([
  `127.0.0.1:${CONTROL_PORT}`,
  `localhost:${CONTROL_PORT}`,
]);

type Exit = { code: number | null; signal: string | null };
type Restarted = { oldPid: number | null; newPid: number; oldExit: Exit | null };

let child: ChildProcess | null = null;
/** The restart under way, which a second request waits for. */
let running: Promise<Restarted> | null = null;
/** Processes this script is stopping: their exit is not "on its own". */
const stopping = new WeakSet<ChildProcess>();

// One run's events: the file starts empty each time the supervisor starts.
if (LOG_FILE !== undefined) {
  mkdirSync(dirname(LOG_FILE), { recursive: true });
  writeFileSync(LOG_FILE, "");
}

function log(message: string): void {
  const line = `${new Date().toISOString()} [supervisor ${process.pid}] ${message}\n`;
  if (LOG_FILE === undefined) {
    process.stdout.write(line);
    return;
  }
  try {
    appendFileSync(LOG_FILE, line);
  } catch {
    process.stdout.write(line);
  }
}

/** Reset codes by address, as the server's development sender printed them. */
const resetCodes = new Map<string, string[]>();
/** Reset requests that ended without an account. */
let noAccount = 0;

/** Picks the two password-reset lines out of the server's JSON log. */
function noteResetMail(line: string): void {
  if (!line.includes("password reset")) return;
  let entry: { msg?: unknown; to?: unknown; code?: unknown; outcome?: unknown };
  try {
    entry = JSON.parse(line) as typeof entry;
  } catch {
    return;
  }
  if (typeof entry.to === "string" && typeof entry.code === "string") {
    resetCodes.set(entry.to, [...(resetCodes.get(entry.to) ?? []), entry.code]);
  } else if (entry.outcome === "no_account") {
    noAccount += 1;
  }
}

function startServer(): ChildProcess {
  const env = { ...process.env };
  delete env.KC_E2E_CONTROL_PORT;
  delete env.KC_E2E_SUPERVISOR_LOG;
  const started = spawn(process.execPath, [TSX_CLI, "src/server.ts"], {
    cwd: SERVER_DIR,
    env,
    // stdout is read here (for the reset codes) and passed on.
    stdio: ["inherit", "pipe", "inherit"],
    windowsHide: true,
    // Its own process group on POSIX, so the whole tree (tsx and the server) can be killed.
    detached: process.platform !== "win32",
  });
  if (started.stdout !== null) {
    started.stdout.pipe(process.stdout, { end: false });
    createInterface({ input: started.stdout }).on("line", noteResetMail);
  }
  started.on("exit", (code, signal) => {
    if (child === started) child = null;
    if (!stopping.has(started)) {
      log(`the game server exited on its own (code ${code}, signal ${signal})`);
    }
  });
  log(`started the game server, pid ${started.pid}`);
  return started;
}

/** Kills the process and everything it started (tsx runs the server in a child process). */
function killTree(pid: number): void {
  if (process.platform === "win32") {
    const result = spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
      windowsHide: true,
      timeout: KILL_TIMEOUT_MS,
    });
    // 128: the process is already gone.
    if (result.error !== undefined || (result.status !== 0 && result.status !== 128)) {
      log(
        `taskkill of pid ${pid}: status ${result.status}, ${result.error?.message ?? "no error"}`,
      );
    }
  } else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  }
}

function exitOf(proc: ChildProcess): Promise<Exit> {
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return Promise.resolve({ code: proc.exitCode, signal: proc.signalCode });
  }
  return new Promise((resolve) => {
    proc.once("exit", (code, signal) => resolve({ code, signal }));
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took over ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** True while something accepts connections on the game port. */
function portTaken(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port: GAME_PORT });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

async function healthy(): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${GAME_PORT}/api/health`, {
      signal: AbortSignal.timeout(2_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function stopServer(proc: ChildProcess): Promise<Exit> {
  stopping.add(proc);
  const exited = exitOf(proc);
  if (proc.pid !== undefined) killTree(proc.pid);
  const exit = await withTimeout(exited, STOP_TIMEOUT_MS, "stopping the game server");
  // The server itself runs in tsx's child process: the port is free once that one is gone too.
  await withTimeout(
    (async () => {
      while (await portTaken()) await delay(100);
    })(),
    STOP_TIMEOUT_MS,
    `freeing port ${GAME_PORT}`,
  );
  return exit;
}

async function waitUntilHealthy(proc: ChildProcess): Promise<void> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null || proc.signalCode !== null) {
      throw new Error(`the new game server exited with code ${proc.exitCode}`);
    }
    if (await healthy()) return;
    await delay(200);
  }
  throw new Error(`the new game server did not answer /api/health within ${START_TIMEOUT_MS} ms`);
}

async function restart(): Promise<Restarted> {
  // `child` stays the old server until it is gone, so a failed stop can be retried.
  const old = child;
  const oldExit = old === null ? null : await stopServer(old);
  child = null;
  if (await portTaken()) throw new Error(`port ${GAME_PORT} is taken by another process`);
  const fresh = startServer();
  child = fresh;
  await waitUntilHealthy(fresh);
  if (fresh.pid === undefined) throw new Error("the new game server has no pid");
  log(`restarted the game server: pid ${old?.pid ?? "none"} -> ${fresh.pid}`);
  return { oldPid: old?.pid ?? null, newPid: fresh.pid, oldExit };
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

/** Only this machine's own tools: the expected Host, and no Origin (which every browser sends). */
function fromTool(req: IncomingMessage): boolean {
  return req.headers.origin === undefined && CONTROL_HOSTS.has(req.headers.host ?? "");
}

const control = createServer((req, res) => {
  void (async () => {
    if (!fromTool(req)) {
      reply(res, 403, { error: "forbidden" });
      return;
    }
    if (req.method === "GET" && req.url === "/status") {
      reply(res, 200, {
        pid: child?.pid ?? null,
        healthy: child !== null && (await healthy()),
        restarting: running !== null,
      });
      return;
    }
    // A target such as "//" is no URL at all; it falls through to the 404.
    const target = req.url ?? "/";
    const base = "http://127.0.0.1";
    const url = URL.canParse(target, base) ? new URL(target, base) : null;
    if (req.method === "GET" && url?.pathname === "/reset-mails") {
      const to = url.searchParams.get("to") ?? "";
      reply(res, 200, { codes: resetCodes.get(to) ?? [], noAccount });
      return;
    }
    if (req.method === "POST" && req.url === "/restart") {
      if (running === null) {
        running = restart()
          .catch((error: unknown) => {
            log(`restart failed: ${error instanceof Error ? error.message : String(error)}`);
            throw error;
          })
          .finally(() => {
            running = null;
          });
      }
      try {
        reply(res, 200, await running);
      } catch (error) {
        reply(res, 500, { error: error instanceof Error ? error.message : String(error) });
      }
      return;
    }
    reply(res, 404, { error: "not found" });
  })();
});

function shutdown(): void {
  const running = child;
  child = null;
  if (running?.pid !== undefined) killTree(running.pid);
  control.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("exit", () => {
  if (child?.pid !== undefined) killTree(child.pid);
});

control.once("error", (error) => {
  console.error(`[supervisor] cannot listen on 127.0.0.1:${CONTROL_PORT}: ${error.message}`);
  process.exit(1);
});
control.listen(CONTROL_PORT, "127.0.0.1", () => {
  log(`control API on http://127.0.0.1:${CONTROL_PORT}, game server port ${GAME_PORT}`);
  child = startServer();
});
