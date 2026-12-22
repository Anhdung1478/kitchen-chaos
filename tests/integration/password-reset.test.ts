import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_MAILS } from "../../apps/server/src/auth/passwordResetService";
import { PasswordChangedError } from "../../apps/server/src/auth/sessionService";
import { LIMITS } from "../../apps/server/src/config/limits";
import type { Mailer } from "../../apps/server/src/mail/mailer";
import { MemoryMailer } from "../../apps/server/src/testing/memoryMailer";
import { createConsoleLogger, type Logger } from "../../apps/server/src/util/logger";
import { ApiErrorSchema } from "../../packages/shared/src";
import { getTestPrisma, resetDatabase } from "./helpers/db";
import {
  closeSockets,
  connectSocket,
  nextEvent,
  openSocket,
  pendingEvents,
  settle,
  waitForDisconnect,
  type ClientSocket,
} from "./helpers/sockets";
import { startTestServer, type TestServer } from "./helpers/testServer";
import { seedUser } from "./helpers/users";

const prisma = getTestPrisma();

const REQUEST = "/api/auth/password-reset/request";
const CONFIRM = "/api/auth/password-reset/confirm";
const EMAIL = "anna@example.com";
const OLD = "correct horse battery";
const NEW = "brand new password";

let server: TestServer;
let mailer: MemoryMailer;
let anna: Awaited<ReturnType<typeof seedUser>>;
const servers: TestServer[] = [];
const sockets: ClientSocket[] = [];

async function start(overrides: Parameters<typeof startTestServer>[0] = {}): Promise<TestServer> {
  const started = await startTestServer(overrides);
  servers.push(started);
  return started;
}

beforeEach(async () => {
  await resetDatabase(prisma);
  mailer = new MemoryMailer();
  server = await start({ mailer });
  anna = await seedUser(server, { username: "ChefAnna", email: EMAIL, password: OLD });
});

afterEach(async () => {
  vi.restoreAllMocks();
  closeSockets(sockets.splice(0));
  for (const s of servers.splice(0)) await s.close();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function track(socket: ClientSocket): ClientSocket {
  sockets.push(socket);
  return socket;
}

function post(path: string, body: object, cookie?: string, target = server) {
  const req = request(target.url).post(path).set("Origin", target.origin);
  return (cookie === undefined ? req : req.set("Cookie", cookie)).send(body);
}

const ask = (email = EMAIL, language = "en") => post(REQUEST, { email, language });
const confirm = (code: string, newPassword = NEW, email = EMAIL) =>
  post(CONFIRM, { email, code, newPassword });
const login = (password: string, identifier = EMAIL, cookie?: string) =>
  post("/api/auth/login", { identifier, password }, cookie);

/** Waits for the work after the answer (the drain's clock is manual: it never times out here). */
const mailsDone = () => server.services.passwordReset.drain(60_000);

/** Asks for a code and returns the one that was mailed. */
async function newCode(email = EMAIL): Promise<string> {
  const before = mailer.sent.length;
  expect((await ask(email)).status).toBe(202);
  await mailsDone();
  expect(mailer.sent).toHaveLength(before + 1);
  return mailer.sent[before]?.code ?? "";
}

/** A well-formed code that is not `code`. */
function wrong(code: string, step = 1): string {
  return String((Number(code) + step) % 1_000_000).padStart(6, "0");
}

function errorOf(res: request.Response) {
  return { status: res.status, ...ApiErrorSchema.parse(res.body).error };
}

/** Status, body and headers: everything a client can compare. */
function answer(res: request.Response) {
  const headers = { ...(res.headers as Record<string, unknown>) };
  delete headers.date;
  return { status: res.status, body: res.text, headers };
}

const sessionsOfAnna = () => prisma.session.count({ where: { userId: anna.user.id } });

/** A promise and the function that settles it. */
function gate(): { open: () => void; opened: Promise<void> } {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

describe("the whole flow", () => {
  it("mails a code, changes the password once and ends every session", async () => {
    const second = await login(OLD);
    expect(second.status).toBe(200);
    expect(await sessionsOfAnna()).toBe(2);

    const asked = await ask(" Anna@Example.com ", "vi");
    expect(asked.status).toBe(202);
    expect(asked.body).toEqual({});
    await mailsDone();
    expect(mailer.sent).toEqual([
      { to: EMAIL, code: expect.stringMatching(/^\d{6}$/) as string, language: "vi" },
    ]);
    const code = mailer.sent[0]?.code ?? "";
    const row = await prisma.passwordReset.findUniqueOrThrow({ where: { userId: anna.user.id } });
    expect(row.codeHash).toMatch(/^\$argon2id\$/);
    expect(row.codeHash).not.toContain(code);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(10 * 60_000);

    const done = await confirm(code);
    expect(done.status).toBe(204);
    expect(done.headers["set-cookie"]).toBeUndefined();
    expect(done.headers["cache-control"]).toBe("no-store");

    expect(await sessionsOfAnna()).toBe(0);
    expect(await prisma.passwordReset.count()).toBe(0);
    const me = await request(server.url).get("/api/auth/me").set("Cookie", anna.cookie);
    expect(me.status).toBe(401);
    expect((await login(OLD)).status).toBe(401);
    expect((await login(NEW)).status).toBe(200);
    expect((await login(NEW, "chefanna")).status).toBe(200);
  });

  it("clears the login lock of the username and of the address", async () => {
    for (let i = 0; i < 5; i++) {
      await login("wrong password");
      await login("wrong password", "ChefAnna");
    }
    expect((await login(OLD)).status).toBe(429);
    expect((await login(OLD, "ChefAnna")).status).toBe(429);
    expect((await confirm(await newCode())).status).toBe(204);
    expect((await login(NEW)).status).toBe(200);
    expect((await login(NEW, "ChefAnna")).status).toBe(200);
  });

  it("leaves other accounts alone", async () => {
    const ben = await seedUser(server, { username: "ChefBen", email: "ben@example.com" });
    const bensCode = await newCode("ben@example.com");
    expect((await confirm(await newCode())).status).toBe(204);
    expect(await prisma.session.count({ where: { userId: ben.user.id } })).toBe(1);
    expect((await confirm(bensCode)).status).toBe(400);
    expect((await confirm(bensCode, NEW, "ben@example.com")).status).toBe(204);
  });
});

describe("answers", () => {
  it("does not show whether an address has an account", async () => {
    const known = await ask();
    const unknown = await ask("nobody@example.com");
    expect(answer(known)).toEqual(answer(unknown));
    await mailsDone();
    expect(mailer.sent.map((mail) => mail.to)).toEqual([EMAIL]);
  });

  it("answers the request while the look-up has not finished", async () => {
    const hash = gate();
    const real = server.services.passwords.hash.bind(server.services.passwords);
    vi.spyOn(server.services.passwords, "hash").mockImplementationOnce(async (plain) => {
      await hash.opened;
      return real(plain);
    });
    expect((await ask()).status).toBe(202);
    expect(mailer.sent).toEqual([]);
    hash.open();
    await mailsDone();
    expect(mailer.sent).toHaveLength(1);
  });

  it("gives one answer for a wrong, expired, used, replaced and never-issued code", async () => {
    const answers: unknown[] = [];
    const neverIssued = await confirm("123456");
    answers.push(answer(await confirm("123456", NEW, "nobody@example.com")));
    const replaced = await newCode();
    let code = await newCode();
    while (code === replaced) code = await newCode();
    answers.push(answer(await confirm(replaced)));
    answers.push(answer(await confirm(wrong(code))));
    expect((await confirm(code)).status).toBe(204);
    answers.push(answer(await confirm(code)));
    server.clock.advance(LIMITS.passwordResetRequestsPerEmail.windowMs);
    const expired = await newCode();
    server.clock.advance(LIMITS.passwordResetCodeTtlMs);
    answers.push(answer(await confirm(expired)));

    expect(errorOf(neverIssued)).toEqual({
      status: 400,
      code: "invalid_reset_code",
      message: "That code is wrong or no longer valid.",
    });
    for (const other of answers) expect(other).toEqual(answer(neverIssued));
  });

  it("costs one Argon2 verify and one transaction, whatever is wrong", async () => {
    const { passwords } = server.services;
    const code = await newCode();
    const verify = vi.spyOn(passwords, "verify");
    const dummy = vi.spyOn(passwords, "dummyVerify");
    const hash = vi.spyOn(passwords, "hash");
    const transaction = vi.spyOn(prisma, "$transaction");
    const query = vi.spyOn(prisma.user, "findUnique");
    const work = async (res: request.Test) => {
      const before = [verify, dummy, hash, transaction, query].map((spy) => spy.mock.calls.length);
      expect((await res).status).toBe(400);
      const [v = 0, d = 0, h = 0, t = 0, q = 0] = [verify, dummy, hash, transaction, query].map(
        (spy, i) => spy.mock.calls.length - (before[i] ?? 0),
      );
      return { argon2: v + d, hashes: h, transactions: t, lookUps: q };
    };
    const once = { argon2: 1, hashes: 0, transactions: 1, lookUps: 0 };
    expect(await work(confirm(wrong(code)))).toEqual(once);
    expect(await work(confirm("123456", NEW, "nobody@example.com"))).toEqual(once);
    await prisma.passwordReset.deleteMany();
    expect(await work(confirm("123456"))).toEqual(once);
  });

  it("validates both bodies with the registration's password rules", async () => {
    expect(errorOf(await ask("nope"))).toMatchObject({
      status: 400,
      code: "validation",
      fields: { email: "invalid_format" },
    });
    expect(errorOf(await ask(EMAIL, "fr"))).toMatchObject({ fields: { language: "invalid" } });
    expect(errorOf(await ask("a@example.com\r\nBcc: b@example.com")).status).toBe(400);
    expect(errorOf(await confirm("12345"))).toMatchObject({ fields: { code: "invalid_format" } });
    expect(errorOf(await confirm("123456", "short"))).toMatchObject({
      status: 400,
      fields: { newPassword: "too_short" },
    });
    expect(errorOf(await confirm("123456", "password123"))).toMatchObject({
      fields: { newPassword: "too_common" },
    });
  });

  it("tells only the holder of the right code that the password equals the username", async () => {
    // "ChefAnna" is long enough to be a password.
    const code = await newCode();
    expect(errorOf(await confirm(wrong(code), "chefanna")).code).toBe("invalid_reset_code");
    expect(errorOf(await confirm(code, "chefanna"))).toMatchObject({
      status: 400,
      code: "validation",
      fields: { newPassword: "same_as_username" },
    });
    expect((await login(OLD)).status).toBe(200);
    expect((await confirm(code)).status).toBe(204); // the code was not spent
  });

  it("answers 503 without a mail sender, for any address", async () => {
    const off = await start({ mailer: null });
    for (const email of [EMAIL, "nobody@example.com"]) {
      const res = await post(REQUEST, { email, language: "en" }, undefined, off);
      expect(errorOf(res)).toMatchObject({ status: 503, code: "mail_unavailable" });
    }
    expect(await prisma.passwordReset.count()).toBe(0);
  });

  it("answers 429 with Retry-After on both routes, and 403 to a foreign page", async () => {
    for (let i = 0; i < 3; i++) await ask("nobody@example.com");
    const requests = await ask("nobody@example.com");
    expect(errorOf(requests)).toMatchObject({ status: 429, code: "too_many_attempts" });
    expect(requests.headers["retry-after"]).toBe("900");
    for (let i = 0; i < 20; i++) expect((await confirm("123456")).status).toBe(400);
    const confirms = await confirm("123456");
    expect(errorOf(confirms)).toMatchObject({ status: 429, code: "too_many_attempts" });
    expect(confirms.headers["retry-after"]).toBe("900");

    for (const path of [REQUEST, CONFIRM]) {
      const foreign = await request(server.url).post(path).set("Origin", "https://evil.example");
      expect(errorOf(foreign)).toMatchObject({ status: 403, code: "forbidden_origin" });
      expect(foreign.headers["cache-control"]).toBe("no-store");
    }
    await mailsDone();
  });
});

describe("the code", () => {
  it("is valid until one millisecond before ten minutes", async () => {
    const code = await newCode();
    server.clock.advance(LIMITS.passwordResetCodeTtlMs - 1);
    expect((await confirm(code)).status).toBe(204);
  });

  it("ends after five wrong tries, and a new request gives five more", async () => {
    const code = await newCode();
    for (let i = 1; i <= 5; i++) expect((await confirm(wrong(code, i))).status).toBe(400);
    expect(errorOf(await confirm(code)).code).toBe("invalid_reset_code");
    expect((await login(OLD)).status).toBe(200);
    const next = await newCode();
    for (let i = 1; i <= 4; i++) expect((await confirm(wrong(next, i))).status).toBe(400);
    expect((await confirm(next)).status).toBe(204);
  });

  it("is checked at most five times, however many guesses arrive at once", async () => {
    const code = await newCode();
    const verify = vi.spyOn(server.services.passwords, "verify");
    const results = await Promise.all(
      Array.from({ length: 19 }, (_, i) => confirm(wrong(code, i + 1))),
    );
    expect(results.map((res) => res.status)).toEqual(Array(19).fill(400));
    expect(verify).toHaveBeenCalledTimes(5);
    const row = await prisma.passwordReset.findUniqueOrThrow({ where: { userId: anna.user.id } });
    expect(row.tries).toBe(5);
    expect((await confirm(code)).status).toBe(400);
  });

  it("is deleted by the purge job once it has expired", async () => {
    const code = await newCode();
    const ben = await seedUser(server, { username: "ChefBen", email: "ben@example.com" });
    const now = server.clock.now();
    await prisma.passwordReset.create({
      data: {
        userId: ben.user.id,
        codeHash: "x",
        createdAt: new Date(now),
        expiresAt: new Date(now + LIMITS.sessionPurgeIntervalMs + 1),
      },
    });
    await server.clock.advanceAsync(LIMITS.sessionPurgeIntervalMs);
    await vi.waitFor(async () => {
      const left = await prisma.passwordReset.findMany();
      expect(left.map((row) => row.userId)).toEqual([ben.user.id]);
    });
    expect((await confirm(code)).status).toBe(400);
  });
});

describe("races", () => {
  it("two confirmations with the right code change the password once", async () => {
    const code = await newCode();
    const passwords = ["first new password", "second new password"];
    // Both have checked the code before either of them changes anything.
    const both = gate();
    let hashing = 0;
    const real = server.services.passwords.hash.bind(server.services.passwords);
    vi.spyOn(server.services.passwords, "hash").mockImplementation(async (plain) => {
      hashing += 1;
      if (hashing === 2) both.open();
      await both.opened;
      return real(plain);
    });
    const results = await Promise.all(passwords.map((password) => confirm(code, password)));
    expect(results.map((res) => res.status).sort()).toEqual([204, 400]);
    const winner = results.findIndex((res) => res.status === 204);
    expect((await login(passwords[winner] ?? "")).status).toBe(200);
    expect((await login(passwords[1 - winner] ?? "")).status).toBe(401);
  });

  it("a new request that lands during a confirmation cancels the old code", async () => {
    const code = await newCode();
    const checked = gate();
    const goOn = gate();
    const real = server.services.passwords.hash.bind(server.services.passwords);
    vi.spyOn(server.services.passwords, "hash").mockImplementationOnce(async (plain) => {
      checked.open();
      await goOn.opened;
      return real(plain);
    });
    const confirming = confirm(code).then((res) => res);
    await checked.opened; // the code was right a moment ago
    const next = await newCode();
    goOn.open();
    expect(errorOf(await confirming).code).toBe("invalid_reset_code");
    expect((await login(OLD)).status).toBe(200);
    expect((await confirm(next)).status).toBe(204);
  });

  it("two requests at once leave the code of the last mail valid", async () => {
    // The first mail is slow: the second must not overtake it with a newer code.
    const send = mailer.sendResetCode.bind(mailer);
    vi.spyOn(mailer, "sendResetCode").mockImplementationOnce(async (mail) => {
      await settle(150);
      return send(mail);
    });
    await Promise.all([ask(), ask()]);
    await mailsDone();
    expect(mailer.sent).toHaveLength(2);
    expect((await confirm(mailer.sent[1]?.code ?? "")).status).toBe(204);
  });

  it("a login that checked the old password before the reset gets no session after it", async () => {
    const code = await newCode();
    const { sessions } = server.services;
    const checked = gate();
    const goOn = gate();
    const real = sessions.create.bind(sessions);
    vi.spyOn(sessions, "create").mockImplementationOnce(async (...args) => {
      checked.open();
      await goOn.opened;
      return real(...args);
    });
    const loggingIn = login(OLD).then((res) => res);
    await checked.opened; // the old password was right a moment ago
    expect((await confirm(code)).status).toBe(204);
    goOn.open();
    const res = await loggingIn;
    expect(errorOf(res)).toMatchObject({ status: 401, code: "invalid_credentials" });
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(await sessionsOfAnna()).toBe(0);
  });

  it("a login waits for a reset that has not committed, then fails", async () => {
    const { sessions } = server.services;
    const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: anna.user.id } });
    let settled = false;
    let creating: Promise<unknown> = Promise.resolve();
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: anna.user.id }, data: { passwordHash: "changed" } });
      creating = sessions.create(anna.user.id, passwordHash).catch((error: unknown) => error);
      void creating.then(() => (settled = true));
      await settle(150);
      expect(settled).toBe(false);
      await tx.session.deleteMany({ where: { userId: anna.user.id } });
    });
    expect(await creating).toBeInstanceOf(PasswordChangedError);
    expect(await sessionsOfAnna()).toBe(0);
  });

  it("logins, logouts and a reset at the same time never leave an old session", async () => {
    for (let round = 0; round < 8; round++) {
      const password = round === 0 ? OLD : `password of round ${round - 1}`;
      server.clock.advance(LIMITS.passwordResetRequestsPerEmailDaily.windowMs / 4);
      const code = await newCode();
      const cookie = (await login(password)).headers["set-cookie"]?.[0]?.split(";")[0];
      const [reset] = await Promise.all([
        confirm(code, `password of round ${round}`),
        ...Array.from({ length: 4 }, () => login(password)),
        post("/api/auth/logout", {}, cookie),
      ]);
      expect(reset.status).toBe(204);
      expect(await sessionsOfAnna(), `round ${round}`).toBe(0);
    }
  });
});

describe("too many requests at once", () => {
  /** Fills the background queue (2 running, 50 waiting) from many client addresses. */
  function fillQueue(target = server): void {
    for (let i = 0; i < 52; i++) {
      const body = { email: `flood${i}@example.com`, language: "en" } as const;
      expect(target.services.passwordReset.request(body, `10.0.0.${i}`)).toEqual({ ok: true });
    }
    expect(target.services.passwordReset.pendingMails()).toBe(52);
  }

  it("answers known and unknown addresses alike while the queue is full, then recovers", async () => {
    const normal = await ask("ben@example.com");
    await mailsDone();
    const hashing = gate();
    const real = server.services.passwords.hash.bind(server.services.passwords);
    const spy = vi.spyOn(server.services.passwords, "hash").mockImplementation(async (plain) => {
      await hashing.opened;
      return real(plain);
    });
    fillQueue();
    const known = await ask();
    const unknown = await ask("nobody@example.com");
    expect(answer(known)).toEqual(answer(normal));
    expect(answer(unknown)).toEqual(answer(normal));
    expect(server.services.passwordReset.pendingMails()).toBe(52);
    hashing.open();
    await mailsDone();
    spy.mockRestore();
    expect(mailer.sent).toEqual([]); // both were dropped
    expect((await confirm(await newCode())).status).toBe(204);
  });

  it("answers alike at the daily mail limit, and an earlier code stays valid", async () => {
    const code = await newCode();
    const normal = await ask("nobody@example.com");
    const daily = server.services.passwordReset.limiters.find((l) => l.count(ALL_MAILS) === 1);
    for (let i = 1; i < LIMITS.passwordResetMailsDaily.limit; i++) daily?.record(ALL_MAILS);
    expect(answer(await ask())).toEqual(answer(normal));
    expect(answer(await ask("nobody@example.com"))).toEqual(answer(normal));
    await mailsDone();
    expect(mailer.sent).toHaveLength(1);
    expect((await confirm(code)).status).toBe(204);
  });

  it("lets a login finish while the queue is still full of work", async () => {
    fillQueue();
    expect((await login(OLD)).status).toBe(200);
    // Two of four hashing threads work on the queue: a login does not wait for its end.
    expect(server.services.passwordReset.pendingMails()).toBeGreaterThan(20);
    await mailsDone();
  });

  it("closes cleanly with a full queue and starts none of the waiting work", async () => {
    const other = await start({ mailer });
    const hashing = gate();
    const hash = vi.spyOn(other.services.passwords, "hash").mockImplementation(async () => {
      await hashing.opened;
      return "a hash";
    });
    fillQueue(other);
    await settle(0);
    await other.close();
    hashing.open();
    await other.services.passwordReset.drain(1000);
    await settle();
    expect(hash).toHaveBeenCalledTimes(2);
    expect(other.services.passwordReset.pendingMails()).toBe(0);
    expect(other.clock.pendingTimers()).toBe(0);
    expect(mailer.sent).toEqual([]);
  });
});

describe("live sockets", () => {
  it("disconnects the account's socket at once and nobody else's", async () => {
    const ben = await seedUser(server, { username: "ChefBen", email: "ben@example.com" });
    const annas = track(await connectSocket(server, { cookie: anna.cookie }));
    const bens = track(await connectSocket(server, { cookie: ben.cookie }));
    expect((await confirm(await newCode())).status).toBe(204);
    expect(await nextEvent(annas, "session:expired")).toEqual({});
    await waitForDisconnect(annas);
    await settle();
    expect(bens.connected).toBe(true);
    expect(pendingEvents(bens)).not.toContain("session:expired");
  });

  it("disconnects a socket whose session a login had already replaced", async () => {
    const socket = track(await connectSocket(server, { cookie: anna.cookie }));
    expect((await login(OLD, EMAIL, anna.cookie)).status).toBe(200); // revokes the socket's session
    expect(socket.connected).toBe(true); // it would live until its next re-check
    expect((await confirm(await newCode())).status).toBe(204);
    await waitForDisconnect(socket);
  });

  it("refuses a handshake that read its session just before the reset", async () => {
    const code = await newCode();
    const { sessions } = server.services;
    const read = gate();
    const goOn = gate();
    const real = sessions.resolve.bind(sessions);
    vi.spyOn(sessions, "resolve").mockImplementationOnce(async (token) => {
      const resolved = await real(token);
      read.open();
      await goOn.opened;
      return resolved;
    });
    const socket = track(openSocket(server, { cookie: anna.cookie }));
    socket.connect();
    await read.opened;
    expect((await confirm(code)).status).toBe(204);
    goOn.open();
    expect(await nextEvent(socket, "session:expired")).toEqual({});
    await waitForDisconnect(socket);
    expect(server.realtime.connections.size()).toBe(0);
  });
});

describe("handshakes around a reset", () => {
  it("refuses one whose session a login replaced before the reset; a new login connects", async () => {
    const code = await newCode();
    const { sessions } = server.services;
    const read = gate();
    const goOn = gate();
    const real = sessions.resolve.bind(sessions);
    vi.spyOn(sessions, "resolve").mockImplementationOnce(async (token) => {
      const resolved = await real(token);
      read.open();
      await goOn.opened;
      return resolved;
    });
    const socket = track(openSocket(server, { cookie: anna.cookie }));
    socket.connect();
    await read.opened;
    // The login revokes the session the handshake has just read, so the reset does not find it.
    expect((await login(OLD, EMAIL, anna.cookie)).status).toBe(200);
    expect((await confirm(code)).status).toBe(204);
    goOn.open();
    expect(await nextEvent(socket, "session:expired")).toEqual({});
    await waitForDisconnect(socket);

    const cookie = (await login(NEW)).headers["set-cookie"]?.[0]?.split(";")[0];
    const fresh = track(await connectSocket(server, { cookie }));
    await settle();
    expect(fresh.connected).toBe(true);
  });
});

describe("logs and failures", () => {
  function capturing(lines: string[]): Logger {
    return createConsoleLogger({ includeStack: true, sink: (_level, line) => lines.push(line) });
  }

  it("never logs an address, a code, a password or a hash", async () => {
    const lines: string[] = [];
    server = await start({ mailer, logger: capturing(lines) });
    const first = await newCode();
    await ask("nobody@example.com");
    await confirm(wrong(first));
    await confirm("123456", NEW, "nobody@example.com");
    await confirm(first, "chefanna");
    expect((await confirm(first)).status).toBe(204);
    for (let i = 0; i < 4; i++) await ask("nobody@example.com");
    await mailsDone();

    const log = lines.join("\n");
    expect(log).toContain(anna.user.id);
    for (const outcome of ["accepted", "sent", "no_account", "invalid_reset_code", "ok"]) {
      expect(log).toContain(`"outcome":"${outcome}"`);
    }
    for (const secret of [
      "example.com",
      "hefanna",
      "hefAnna",
      first,
      "123456",
      OLD,
      NEW,
      "argon2",
    ]) {
      expect(log).not.toContain(secret);
    }
  });

  it("answers a database failure with a generic 500 and logs no address", async () => {
    const lines: string[] = [];
    server = await start({ mailer, logger: capturing(lines) });
    const code = await newCode();
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(
      new Error(`failed for ${EMAIL} ${code}`),
    );
    const res = await confirm(code);
    expect(errorOf(res)).toEqual({
      status: 500,
      code: "internal_error",
      message: "Internal error",
    });
    expect(lines.join("\n")).not.toContain("example.com");
    expect(lines.join("\n")).not.toContain(code);
    expect((await confirm(code)).status).toBe(204);
  });

  it("changes nothing when the transaction fails half-way", async () => {
    const code = await newCode();
    const real = prisma.$transaction.bind(prisma) as (work: unknown) => Promise<unknown>;
    const spy = vi.spyOn(prisma, "$transaction").mockImplementation(((work: unknown) => {
      if (typeof work !== "function") return real(work); // the counted try
      return real(async (tx: unknown) => {
        await (work as (client: unknown) => Promise<unknown>)(tx);
        throw new Error("the connection was lost");
      });
    }) as never);
    expect((await confirm(code)).status).toBe(500);
    spy.mockRestore();
    expect(await sessionsOfAnna()).toBe(1);
    expect((await login(OLD)).status).toBe(200);
    expect((await confirm(code)).status).toBe(204);
  });

  it("closes cleanly while a mail is still on its way", async () => {
    let sending = false;
    const hanging: Mailer = {
      sendResetCode: (_mail, signal) =>
        new Promise((_resolve, reject) => {
          sending = true;
          signal.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    };
    const other = await start({ mailer: hanging });
    const asked = await post(REQUEST, { email: EMAIL, language: "en" }, undefined, other);
    expect(asked.status).toBe(202);
    await vi.waitFor(() => expect(sending).toBe(true));
    await other.close();
    await other.services.passwordReset.drain(1000);
    expect(other.clock.pendingTimers()).toBe(0);
  });
});
