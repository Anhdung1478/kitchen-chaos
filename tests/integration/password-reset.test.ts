import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_MAILS } from "../../apps/server/src/auth/passwordResetService";
import { hashToken, PasswordChangedError } from "../../apps/server/src/auth/sessionService";
import { LIMITS } from "../../apps/server/src/config/limits";
import type { Mailer } from "../../apps/server/src/mail/mailer";
import { MemoryMailer } from "../../apps/server/src/testing/memoryMailer";
import { createConsoleLogger, type Logger } from "../../apps/server/src/util/logger";
import { ApiErrorSchema, PasswordResetVerifyResponseSchema } from "../../packages/shared/src";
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
const VERIFY = "/api/auth/password-reset/verify";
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
const verify = (code: string, email = EMAIL) => post(VERIFY, { email, code });
const confirm = (resetToken: string, newPassword = NEW) =>
  post(CONFIRM, { resetToken, newPassword });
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

function tokenOf(res: request.Response): string {
  expect(res.status).toBe(200);
  return PasswordResetVerifyResponseSchema.parse(res.body).resetToken;
}

/** Asks for a code, types it in and returns the token. */
async function newToken(email = EMAIL): Promise<string> {
  return tokenOf(await verify(await newCode(email), email));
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
    expect(row.tokenHash).toBeNull();
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(10 * 60_000);

    const verified = await verify(` ${code} `, " Anna@Example.com ");
    expect(verified.headers["set-cookie"]).toBeUndefined();
    expect(verified.headers["cache-control"]).toBe("no-store");
    const token = tokenOf(verified);
    expect(verified.body).toEqual({ resetToken: token });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes
    const spent = await prisma.passwordReset.findUniqueOrThrow({ where: { userId: anna.user.id } });
    expect(spent).toMatchObject({ codeHash: null, tokenHash: hashToken(token) });
    expect(await sessionsOfAnna()).toBe(2); // nothing has changed yet
    expect((await login(OLD)).status).toBe(200);

    const done = await confirm(token);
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
    const token = await newToken();
    expect((await login(OLD)).status).toBe(429); // a code alone clears nothing
    expect((await confirm(token)).status).toBe(204);
    expect((await login(NEW)).status).toBe(200);
    expect((await login(NEW, "ChefAnna")).status).toBe(200);
  });

  it("leaves other accounts alone", async () => {
    const ben = await seedUser(server, { username: "ChefBen", email: "ben@example.com" });
    const bensCode = await newCode("ben@example.com");
    expect((await confirm(await newToken())).status).toBe(204);
    expect(await prisma.session.count({ where: { userId: ben.user.id } })).toBe(1);
    expect((await login(OLD, "ben@example.com")).status).toBe(200);
    await newCode();
    expect((await verify(bensCode)).status).toBe(400);
    expect((await confirm(tokenOf(await verify(bensCode, "ben@example.com")))).status).toBe(204);
  });
});

describe("answers", () => {
  it("tells whether an address has an account, and counts both towards the limits", async () => {
    const known = await ask();
    expect(known.status).toBe(202);
    expect(known.body).toEqual({});
    for (let i = 0; i < 3; i++) {
      expect(errorOf(await ask("nobody@example.com"))).toEqual({
        status: 404,
        code: "email_not_found",
        message: "No account uses this email.",
      });
    }
    // The limit comes before the look-up: a fourth try learns nothing.
    const lookUp = vi.spyOn(prisma.user, "findUnique");
    expect(errorOf(await ask("nobody@example.com"))).toMatchObject({ status: 429 });
    for (let i = 0; i < 6; i++) expect((await ask(`nobody${i}@example.com`)).status).toBe(404);
    lookUp.mockClear();
    expect(errorOf(await ask("nobody9@example.com"))).toMatchObject({ status: 429 }); // 10 an hour
    expect(lookUp).not.toHaveBeenCalled();
    await mailsDone();
    expect(mailer.sent.map((mail) => mail.to)).toEqual([EMAIL]);
    expect(await prisma.passwordReset.count()).toBe(1);
  });

  it("answers the request while the code is not even made", async () => {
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
    const neverIssued = await verify("123456");
    answers.push(answer(await verify("123456", "nobody@example.com")));
    const replaced = await newCode();
    let code = await newCode();
    while (code === replaced) code = await newCode();
    answers.push(answer(await verify(replaced)));
    answers.push(answer(await verify(wrong(code))));
    expect((await verify(code)).status).toBe(200);
    answers.push(answer(await verify(code)));
    server.clock.advance(LIMITS.passwordResetRequestsPerEmail.windowMs);
    const expired = await newCode();
    server.clock.advance(LIMITS.passwordResetCodeTtlMs);
    answers.push(answer(await verify(expired)));

    expect(errorOf(neverIssued)).toEqual({
      status: 400,
      code: "invalid_reset_code",
      message: "That code is wrong or no longer valid.",
    });
    for (const other of answers) expect(other).toEqual(answer(neverIssued));
  });

  it("costs one Argon2 check whether or not a code is open", async () => {
    const real = vi.spyOn(server.services.passwords, "verify");
    const dummy = vi.spyOn(server.services.passwords, "dummyVerify");
    const checks = async (sent: request.Test) => {
      const before = [real.mock.calls.length, dummy.mock.calls.length];
      expect((await sent).status).toBe(400);
      return [real.mock.calls.length, dummy.mock.calls.length].map((n, i) => n - (before[i] ?? 0));
    };
    expect(await checks(verify("123456"))).toEqual([0, 1]);
    expect(await checks(verify("123456", "nobody@example.com"))).toEqual([0, 1]);
    const code = await newCode();
    expect(await checks(verify(wrong(code)))).toEqual([1, 0]);
    expect((await verify(code)).status).toBe(200);
    expect(await checks(verify(code))).toEqual([0, 1]);
  });

  it("gives the same answer for an unknown, expired, used and replaced token", async () => {
    const unknown = await confirm("a".repeat(43));
    expect(errorOf(unknown)).toMatchObject({ status: 400, code: "invalid_reset_code" });
    const answers: unknown[] = [];
    const replaced = await newToken();
    const token = await newToken();
    answers.push(answer(await confirm(replaced)));
    // Neither the stored hash nor the code opens anything.
    answers.push(answer(await confirm(hashToken(token))));
    expect((await confirm(token)).status).toBe(204);
    answers.push(answer(await confirm(token)));
    server.clock.advance(LIMITS.passwordResetRequestsPerEmail.windowMs);
    const expired = await newToken();
    server.clock.advance(LIMITS.passwordResetTokenTtlMs);
    answers.push(answer(await confirm(expired)));
    const code = await newCode();
    answers.push(answer(await confirm(code)));
    for (const other of answers) expect(other).toEqual(answer(unknown));
    expect((await login(NEW)).status).toBe(200);
  });

  it("validates the bodies, the password with the registration's rules", async () => {
    expect(errorOf(await ask("nope"))).toMatchObject({
      status: 400,
      code: "validation",
      fields: { email: "invalid_format" },
    });
    expect(errorOf(await ask(EMAIL, "fr"))).toMatchObject({ fields: { language: "invalid" } });
    expect(errorOf(await ask("a@example.com\r\nBcc: b@example.com")).status).toBe(400);
    expect(errorOf(await verify("12345"))).toMatchObject({ fields: { code: "invalid_format" } });
    expect(errorOf(await confirm(""))).toMatchObject({ fields: { resetToken: "invalid" } });
    const token = await newToken();
    expect(errorOf(await confirm(token, "short"))).toMatchObject({
      status: 400,
      fields: { newPassword: "too_short" },
    });
    expect(errorOf(await confirm(token, "password123"))).toMatchObject({
      fields: { newPassword: "too_common" },
    });
    // The first version's body: a code changes no password.
    const old = { email: EMAIL, code: await newCode(), newPassword: NEW };
    expect(errorOf(await post(CONFIRM, old)).code).toBe("validation");
    expect((await login(OLD)).status).toBe(200);
  });

  it("tells only the holder of a token that the password equals the username", async () => {
    // "ChefAnna" is long enough to be a password.
    const token = await newToken();
    expect(errorOf(await confirm("a".repeat(43), "chefanna")).code).toBe("invalid_reset_code");
    expect(errorOf(await confirm(token, "chefanna"))).toMatchObject({
      status: 400,
      code: "validation",
      fields: { newPassword: "same_as_username" },
    });
    expect((await login(OLD)).status).toBe(200);
    expect((await confirm(token)).status).toBe(204); // the token was not spent
  });

  it("answers 503 without a mail sender, for any address", async () => {
    const off = await start({ mailer: null });
    for (const email of [EMAIL, "nobody@example.com"]) {
      const res = await post(REQUEST, { email, language: "en" }, undefined, off);
      expect(errorOf(res)).toMatchObject({ status: 503, code: "mail_unavailable" });
    }
    expect(await prisma.passwordReset.count()).toBe(0);
  });

  it("answers 429 with Retry-After on every route, and 403 to a foreign page", async () => {
    for (let i = 0; i < 3; i++) await ask("nobody@example.com");
    const refused = [await ask("nobody@example.com")];
    for (let i = 0; i < 20; i++) expect((await verify("123456")).status).toBe(400);
    refused.push(await verify("123456"));
    // Used-up codes do not keep the holder of a token from saving the password.
    for (let i = 0; i < 20; i++) expect((await confirm("a token")).status).toBe(400);
    refused.push(await confirm("a token"));
    for (const res of refused) {
      expect(errorOf(res)).toMatchObject({ status: 429, code: "too_many_attempts" });
      expect(res.headers["retry-after"]).toBe("900");
    }

    for (const path of [REQUEST, VERIFY, CONFIRM]) {
      const foreign = await request(server.url).post(path).set("Origin", "https://evil.example");
      expect(errorOf(foreign)).toMatchObject({ status: 403, code: "forbidden_origin" });
      expect(foreign.headers["cache-control"]).toBe("no-store");
    }
  });
});

describe("the code", () => {
  it("is valid until one millisecond before ten minutes", async () => {
    const code = await newCode();
    server.clock.advance(LIMITS.passwordResetCodeTtlMs - 1);
    expect((await verify(code)).status).toBe(200);
  });

  it("ends after five wrong tries, and a new request gives five more", async () => {
    const code = await newCode();
    for (let i = 1; i <= 5; i++) expect((await verify(wrong(code, i))).status).toBe(400);
    expect(errorOf(await verify(code)).code).toBe("invalid_reset_code");
    const next = await newCode();
    for (let i = 1; i <= 4; i++) expect((await verify(wrong(next, i))).status).toBe(400);
    expect((await verify(next)).status).toBe(200);
  });

  it("is checked at most five times, however many guesses arrive at once", async () => {
    const code = await newCode();
    const check = vi.spyOn(server.services.passwords, "verify");
    const results = await Promise.all(
      Array.from({ length: 19 }, (_, i) => verify(wrong(code, i + 1))),
    );
    expect(results.map((res) => res.status)).toEqual(Array(19).fill(400));
    expect(check).toHaveBeenCalledTimes(5);
    const row = await prisma.passwordReset.findUniqueOrThrow({ where: { userId: anna.user.id } });
    expect(row.tries).toBe(5);
    expect((await verify(code)).status).toBe(400);
  });
});

describe("the token", () => {
  it("is valid for ten minutes from the moment the code was typed", async () => {
    const code = await newCode();
    server.clock.advance(LIMITS.passwordResetCodeTtlMs - 1);
    const token = tokenOf(await verify(code));
    server.clock.advance(LIMITS.passwordResetTokenTtlMs - 1);
    expect((await confirm(token)).status).toBe(204);
  });

  it("survives codes typed after it, wrong ones and the spent one", async () => {
    const code = await newCode();
    const token = tokenOf(await verify(code));
    const check = vi.spyOn(server.services.passwords, "verify");
    for (let i = 0; i <= 6; i++) expect((await verify(wrong(code, i))).status).toBe(400);
    expect(check).not.toHaveBeenCalled();
    expect((await confirm(token)).status).toBe(204);
  });

  it("ends when a new code is asked for", async () => {
    const token = await newToken();
    const code = await newCode();
    expect((await confirm(token)).status).toBe(400);
    expect((await login(OLD)).status).toBe(200);
    expect((await confirm(tokenOf(await verify(code)))).status).toBe(204);
  });

  it("and the code are deleted by the purge job once they have expired", async () => {
    const seed = async (name: string) =>
      (await seedUser(server, { username: name, email: `${name}@example.com` })).user.id;
    const now = server.clock.now();
    const soon = now + LIMITS.sessionPurgeIntervalMs;
    const row = async (name: string, expiresAt: number, secret: object) =>
      prisma.passwordReset.create({
        data: {
          userId: await seed(name),
          createdAt: new Date(now),
          expiresAt: new Date(expiresAt),
          ...secret,
        },
      });
    await row("old_code", soon, { codeHash: "x" });
    await row("old_token", soon, { tokenHash: hashToken("old") });
    const kept = [
      await row("live_code", soon + 1, { codeHash: "x" }),
      await row("live_token", soon + 1, { tokenHash: hashToken("live") }),
    ].map(({ userId }) => userId);
    await server.clock.advanceAsync(LIMITS.sessionPurgeIntervalMs);
    await vi.waitFor(async () => {
      const left = await prisma.passwordReset.findMany();
      expect(left.map(({ userId }) => userId).sort()).toEqual(kept.sort());
    });
  });
});

describe("races", () => {
  it("the right code sent several times at once gives one token", async () => {
    const code = await newCode();
    // All four have checked the code before any of them spends it.
    const all = gate();
    let checked = 0;
    const real = server.services.passwords.verify.bind(server.services.passwords);
    vi.spyOn(server.services.passwords, "verify").mockImplementation(async (hash, plain) => {
      const right = await real(hash, plain);
      checked += 1;
      if (checked === 4) all.open();
      await all.opened;
      return right;
    });
    const results = await Promise.all(Array.from({ length: 4 }, () => verify(code)));
    expect(results.map((res) => res.status).sort()).toEqual([200, 400, 400, 400]);
    const winner = results.find((res) => res.status === 200);
    const { resetToken } = PasswordResetVerifyResponseSchema.parse(winner?.body);
    expect((await confirm(resetToken)).status).toBe(204);
  });

  it("a new request that lands while the old code is checked cancels it", async () => {
    const code = await newCode();
    const checked = gate();
    const goOn = gate();
    const real = server.services.passwords.verify.bind(server.services.passwords);
    vi.spyOn(server.services.passwords, "verify").mockImplementationOnce(async (hash, plain) => {
      const right = await real(hash, plain);
      checked.open();
      await goOn.opened;
      return right;
    });
    const verifying = verify(code).then((res) => res);
    await checked.opened; // the code was right a moment ago
    const next = await newCode();
    goOn.open();
    expect(errorOf(await verifying).code).toBe("invalid_reset_code");
    expect((await confirm(tokenOf(await verify(next)))).status).toBe(204);
  });

  it("two confirmations with one token change the password once", async () => {
    const token = await newToken();
    const passwords = ["first new password", "second new password"];
    // Both have looked the token up before either of them changes anything.
    const both = gate();
    let hashing = 0;
    const real = server.services.passwords.hash.bind(server.services.passwords);
    vi.spyOn(server.services.passwords, "hash").mockImplementation(async (plain) => {
      hashing += 1;
      if (hashing === 2) both.open();
      await both.opened;
      return real(plain);
    });
    const results = await Promise.all(passwords.map((password) => confirm(token, password)));
    expect(results.map((res) => res.status).sort()).toEqual([204, 400]);
    const winner = results.findIndex((res) => res.status === 204);
    expect((await login(passwords[winner] ?? "")).status).toBe(200);
    expect((await login(passwords[1 - winner] ?? "")).status).toBe(401);
  });

  it("a new request that lands during a confirmation cancels the token", async () => {
    const token = await newToken();
    const checked = gate();
    const goOn = gate();
    const real = server.services.passwords.hash.bind(server.services.passwords);
    vi.spyOn(server.services.passwords, "hash").mockImplementationOnce(async (plain) => {
      checked.open();
      await goOn.opened;
      return real(plain);
    });
    const confirming = confirm(token).then((res) => res);
    await checked.opened; // the token was live a moment ago
    const next = await newCode();
    goOn.open();
    expect(errorOf(await confirming).code).toBe("invalid_reset_code");
    expect((await login(OLD)).status).toBe(200);
    expect((await confirm(tokenOf(await verify(next)))).status).toBe(204);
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
    expect((await verify(mailer.sent[1]?.code ?? "")).status).toBe(200);
  });

  it("a login that checked the old password before the reset gets no session after it", async () => {
    const token = await newToken();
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
    expect((await confirm(token)).status).toBe(204);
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
      const token = await newToken();
      const cookie = (await login(password)).headers["set-cookie"]?.[0]?.split(";")[0];
      const [reset] = await Promise.all([
        confirm(token, `password of round ${round}`),
        ...Array.from({ length: 4 }, () => login(password)),
        post("/api/auth/logout", {}, cookie),
      ]);
      expect(reset.status).toBe(204);
      expect(await sessionsOfAnna(), `round ${round}`).toBe(0);
    }
  });
});

describe("too many requests at once", () => {
  /**
   * Fills the background queue (2 running, 50 waiting) from many clients. No code is hashed before
   * the returned function is called.
   */
  async function fillQueue(target = server): Promise<() => void> {
    const users = Array.from({ length: 52 }, (_, i) => `flood${i}`);
    await prisma.user.createMany({
      data: users.map((name) => ({
        username: name,
        usernameLower: name,
        email: `${name}@example.com`,
        passwordHash: "x",
      })),
    });
    const hashing = gate();
    const real = target.services.passwords.hash.bind(target.services.passwords);
    vi.spyOn(target.services.passwords, "hash").mockImplementation(async (plain) => {
      await hashing.opened;
      return real(plain);
    });
    const { passwordReset } = target.services;
    const results = await Promise.all(
      users.map((name, i) =>
        passwordReset.request({ email: `${name}@example.com`, language: "en" }, `10.0.0.${i}`),
      ),
    );
    expect(results).toEqual(Array(52).fill({ ok: true }));
    expect(passwordReset.pendingMails()).toBe(52);
    return hashing.open;
  }

  const BUSY = {
    status: 503,
    code: "mail_busy",
    message: "Mail cannot be sent right now. Try again later.",
  };

  it("answers mail_busy while the queue is full, then recovers", async () => {
    const open = await fillQueue();
    expect(errorOf(await ask())).toEqual(BUSY);
    expect(errorOf(await ask("nobody@example.com")).code).toBe("email_not_found");
    expect(server.services.passwordReset.pendingMails()).toBe(52);
    open();
    await mailsDone();
    expect(mailer.sent).toHaveLength(52);
    expect(mailer.sent.map((mail) => mail.to)).not.toContain(EMAIL);
    expect((await verify(await newCode())).status).toBe(200);
  });

  it("answers mail_busy at the daily mail limit, and an earlier code stays valid", async () => {
    const code = await newCode();
    const daily = server.services.passwordReset.limiters.find((l) => l.count(ALL_MAILS) === 1);
    for (let i = 1; i < LIMITS.passwordResetMailsDaily.limit; i++) daily?.record(ALL_MAILS);
    expect(errorOf(await ask())).toEqual(BUSY);
    await mailsDone();
    expect(mailer.sent).toHaveLength(1);
    expect((await verify(code)).status).toBe(200);
  });

  it("lets a login finish while the queue is still full of work", async () => {
    const open = await fillQueue();
    open();
    expect((await login(OLD)).status).toBe(200);
    // Two of four hashing threads work on the queue: a login does not wait for its end.
    expect(server.services.passwordReset.pendingMails()).toBeGreaterThan(20);
    await mailsDone();
  });

  it("closes cleanly with a full queue and starts none of the waiting work", async () => {
    const other = await start({ mailer });
    const open = await fillQueue(other);
    const { hash } = other.services.passwords;
    await settle(0);
    await other.close();
    open();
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
    expect((await confirm(await newToken())).status).toBe(204);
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
    expect((await confirm(await newToken())).status).toBe(204);
    await waitForDisconnect(socket);
  });

  it("refuses a handshake that read its session just before the reset", async () => {
    const token = await newToken();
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
    expect((await confirm(token)).status).toBe(204);
    goOn.open();
    expect(await nextEvent(socket, "session:expired")).toEqual({});
    await waitForDisconnect(socket);
    expect(server.realtime.connections.size()).toBe(0);
  });
});

describe("handshakes around a reset", () => {
  it("refuses one whose session a login replaced before the reset; a new login connects", async () => {
    const token = await newToken();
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
    expect((await confirm(token)).status).toBe(204);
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

  it("never logs an address, a code, a token, a password or a hash", async () => {
    const lines: string[] = [];
    server = await start({ mailer, logger: capturing(lines) });
    const code = await newCode();
    await ask("nobody@example.com");
    await verify(wrong(code));
    await verify("123456", "nobody@example.com");
    const token = tokenOf(await verify(code));
    await confirm("a.wrong.token");
    await confirm(token, "chefanna");
    expect((await confirm(token)).status).toBe(204);
    expect((await confirm(token)).status).toBe(400);
    for (let i = 0; i < 4; i++) await ask("nobody@example.com");
    await mailsDone();

    const log = lines.join("\n");
    expect(log).toContain(anna.user.id);
    for (const outcome of [
      "accepted",
      "sent",
      "email_not_found",
      "too_many_attempts",
      "invalid_reset_code",
      "same_as_username",
      "ok",
    ]) {
      expect(log).toContain(`"outcome":"${outcome}"`);
    }
    for (const secret of [
      "example.com",
      "hefanna",
      "hefAnna",
      code,
      "123456",
      token,
      hashToken(token),
      "a.wrong.token",
      OLD,
      NEW,
      "argon2",
    ]) {
      expect(log).not.toContain(secret);
    }
  });

  it("answers a database failure on any route with a generic 500 and logs nothing secret", async () => {
    const lines: string[] = [];
    server = await start({ mailer, logger: capturing(lines) });
    const code = await newCode();
    const failure = (secret: string) => new Error(`failed for ${EMAIL} ${secret}`);
    const expect500 = (res: request.Response) => {
      expect(errorOf(res)).toEqual({
        status: 500,
        code: "internal_error",
        message: "Internal error",
      });
    };
    vi.spyOn(prisma.user, "findUnique").mockRejectedValueOnce(failure(code));
    expect500(await ask());
    vi.spyOn(prisma, "$queryRaw").mockRejectedValueOnce(failure(code));
    expect500(await verify(code));
    vi.spyOn(prisma.passwordReset, "updateMany").mockRejectedValueOnce(failure(code));
    expect500(await verify(code));
    const token = tokenOf(await verify(code)); // the failures did not spend it
    vi.spyOn(prisma.passwordReset, "findUnique").mockRejectedValueOnce(failure(token));
    expect500(await confirm(token));
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(failure(token));
    expect500(await confirm(token));
    for (const secret of ["example.com", code, token]) {
      expect(lines.join("\n")).not.toContain(secret);
    }
    expect((await confirm(token)).status).toBe(204);
  });

  it("changes nothing when the transaction fails half-way", async () => {
    const token = await newToken();
    const real = prisma.$transaction.bind(prisma) as (work: unknown) => Promise<unknown>;
    const spy = vi.spyOn(prisma, "$transaction").mockImplementation(((work: unknown) => {
      return real(async (tx: unknown) => {
        await (work as (client: unknown) => Promise<unknown>)(tx);
        throw new Error("the connection was lost");
      });
    }) as never);
    expect((await confirm(token)).status).toBe(500);
    spy.mockRestore();
    expect(await sessionsOfAnna()).toBe(1);
    expect((await login(OLD)).status).toBe(200);
    expect((await confirm(token)).status).toBe(204);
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
