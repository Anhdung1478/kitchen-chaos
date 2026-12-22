import type { PasswordResetRequest } from "@kc/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../config/limits";
import type { PrismaClient } from "../db/prisma";
import type { Mailer, ResetCodeMail } from "../mail/mailer";
import { MemoryMailer } from "../testing/memoryMailer";
import { ManualClock } from "../time/manualClock";
import type { Logger } from "../util/logger";
import { systemRandom } from "../util/random";
import { ALL_MAILS, PasswordResetService } from "./passwordResetService";

// The limits and the background work, without a database. The code itself (expiry, tries, races) is
// tested on PostgreSQL in tests/integration/password-reset.test.ts.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const EMAIL = "anna@example.com";
const IP = "203.0.113.7";

const unhandled: unknown[] = [];
process.on("unhandledRejection", (reason) => unhandled.push(reason));
afterEach(() => {
  expect(unhandled).toEqual([]);
});

interface SetupOptions {
  mailer?: Mailer | null;
  /** Addresses with an account; default all. */
  accounts?: readonly string[];
  lookUpFailure?: Error;
  storeFailure?: Error;
}

function setup(options: SetupOptions = {}) {
  const clock = new ManualClock();
  const calls: string[] = [];
  const lines: string[] = [];
  const keep = (msg: string, fields?: Record<string, unknown>) => {
    lines.push(JSON.stringify({ msg, ...fields }));
  };
  const logger: Logger = { info: keep, warn: keep, error: keep };
  const stored: string[] = [];
  const prisma = {
    user: {
      findUnique: ({ where }: { where: { email: string } }) => {
        calls.push("look-up");
        if (options.lookUpFailure !== undefined) return Promise.reject(options.lookUpFailure);
        const known = options.accounts?.includes(where.email) ?? true;
        return Promise.resolve(known ? { id: `id-of-${where.email}`, email: where.email } : null);
      },
    },
    passwordReset: {
      upsert: ({ create }: { create: { codeHash: string } }) => {
        calls.push("store");
        if (options.storeFailure !== undefined) return Promise.reject(options.storeFailure);
        stored.push(create.codeHash);
        return Promise.resolve({});
      },
    },
    $executeRaw: () => Promise.resolve(0),
    $queryRaw: () => Promise.resolve([]),
    $transaction: () => Promise.resolve([0, []]),
  } as unknown as PrismaClient;
  const memory = new MemoryMailer();
  const service = new PasswordResetService({
    prisma,
    clock,
    random: systemRandom,
    passwords: {
      hash: (plain) => {
        calls.push("hash");
        return Promise.resolve(`hash:${plain}`);
      },
      verify: () => Promise.resolve(false),
      dummyVerify: () => {
        calls.push("dummy verify");
        return Promise.resolve();
      },
    },
    mailer: options.mailer === undefined ? memory : options.mailer,
    logger,
    auth: { clearLoginFailures: () => undefined },
  });
  const request = (email = EMAIL, ip = IP) => {
    const body: PasswordResetRequest = { email, language: "en" };
    return service.request(body, ip);
  };
  const confirm = (email = EMAIL, ip = IP) =>
    service.confirm({ email, code: "123456", newPassword: "correct horse battery" }, ip);
  return { service, clock, calls, lines, stored, memory, request, confirm };
}

const OK = { ok: true };
const limited = (retryAfterMs: number) => ({ ok: false, code: "too_many_attempts", retryAfterMs });
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("requesting a code", () => {
  it("answers before any hash, look-up or mail, then stores and sends one code", async () => {
    const { request, calls, memory, stored, service } = setup();
    expect(request(" Anna@Example.com ")).toEqual(OK);
    expect(calls).toEqual([]);
    await service.drain(1000);
    expect(calls).toEqual(["hash", "look-up", "store"]);
    expect(memory.sent).toEqual([
      { to: EMAIL, code: expect.stringMatching(/^[0-9]{6}$/) as string, language: "en" },
    ]);
    expect(stored).toEqual([`hash:${memory.sent[0]?.code}`]);
  });

  it("does the same hashing for an unknown address, and stores and sends nothing", async () => {
    const { request, calls, memory, service, lines } = setup({ accounts: [] });
    expect(request()).toEqual(OK);
    await service.drain(1000);
    expect(calls).toEqual(["hash", "look-up"]);
    expect(memory.sent).toEqual([]);
    expect(lines.join()).toContain("no_account");
    expect(lines.join()).not.toContain("anna");
  });

  it("keeps leading zeros", async () => {
    const { request, memory, service } = setup();
    vi.spyOn(systemRandom, "int").mockReturnValueOnce(42);
    request();
    await service.drain(1000);
    expect(memory.sent[0]?.code).toBe("000042");
    vi.restoreAllMocks();
  });

  it("is mail_unavailable without a sender, and spends no limit", () => {
    const { request, service, calls } = setup({ mailer: null });
    for (let i = 0; i < 20; i++) {
      expect(request()).toEqual({ ok: false, code: "mail_unavailable" });
    }
    for (const limiter of service.limiters) expect(limiter.size()).toBe(0);
    expect(calls).toEqual([]);
  });

  it.each([[["anna@example.com"]], [[]]])(
    "allows 3 per address in 15 minutes, with or without an account (%j)",
    async (accounts) => {
      const { request, clock, service } = setup({ accounts });
      for (let i = 0; i < 3; i++) expect(request(EMAIL, `10.0.0.${i}`)).toEqual(OK);
      expect(request("ANNA@example.com", "10.0.0.9")).toEqual(limited(15 * MINUTE));
      expect(request("ben@example.com")).toEqual(OK);
      clock.advance(15 * MINUTE - 1);
      expect(request()).toEqual(limited(1));
      clock.advance(1);
      expect(request()).toEqual(OK);
      await service.drain(1000);
    },
  );

  it("allows 10 per address in 24 hours", async () => {
    const { request, clock, service } = setup();
    for (let i = 0; i < 10; i++) {
      expect(request(EMAIL, `10.0.0.${i}`)).toEqual(OK);
      clock.advance(HOUR);
    }
    expect(request()).toEqual(limited(14 * HOUR));
    clock.advance(14 * HOUR);
    expect(request()).toEqual(OK);
    await service.drain(1000);
  });

  it("allows 10 per client in an hour, and a refused request spends nothing", async () => {
    const { request, clock, service } = setup();
    for (let i = 0; i < 10; i++) expect(request(`chef${i}@example.com`)).toEqual(OK);
    for (let i = 0; i < 5; i++) expect(request()).toEqual(limited(HOUR));
    // The five refusals did not count against the address.
    for (let i = 0; i < 3; i++) expect(request(EMAIL, "10.0.0.1")).toEqual(OK);
    clock.advance(HOUR);
    expect(request()).toEqual(OK);
    await service.drain(1000);
  });
});

describe("bounds on the work after the answer", () => {
  it.each([[undefined], [[]]])(
    "drops requests beyond 2 running and 50 waiting with the same answer (accounts: %j)",
    async (accounts) => {
      const { request, service, calls, lines } = setup({ accounts });
      const ask = (i: number) => request(`chef${i}@example.com`, `10.0.0.${i}`);
      for (let i = 0; i < 60; i++) expect(ask(i)).toEqual(OK);
      expect(service.pendingMails()).toBe(52);
      expect(calls).toEqual([]); // dropped before any hash or look-up
      const dropped = lines.filter((line) => line.includes("queue_full"));
      expect(dropped).toHaveLength(1); // eight drops, one line
      expect(dropped[0]).not.toContain("@");
      await service.drain(1000);
      expect(calls.filter((call) => call === "look-up")).toHaveLength(52);
      // The queue has drained: the next request is served again.
      expect(ask(60)).toEqual(OK);
      await service.drain(1000);
      expect(calls.filter((call) => call === "look-up")).toHaveLength(53);
    },
  );

  it("sends at most 200 mails in 24 hours, says so only in the log, and recovers", async () => {
    const { request, service, clock, memory, stored, lines } = setup();
    const ask = async (i: number) => {
      expect(request(`chef${i}@example.com`, `10.0.${i}.1`)).toEqual(OK);
      await service.drain(1000);
    };
    for (let i = 0; i < 200; i++) await ask(i);
    expect(memory.sent).toHaveLength(200);
    for (let i = 200; i < 205; i++) await ask(i);
    expect(memory.sent).toHaveLength(200);
    expect(stored).toHaveLength(200); // an earlier code is not replaced by one nobody gets
    const reached = lines.filter((line) => line.includes("daily_limit"));
    expect(reached).toHaveLength(1);
    expect(reached[0]).not.toContain("@");
    clock.advance(24 * HOUR);
    await ask(205);
    expect(memory.sent).toHaveLength(201);
  });

  it("counts no mail for an unknown address or a failed store", async () => {
    for (const options of [{ accounts: [] }, { storeFailure: new Error("down") }]) {
      const { request, service } = setup(options);
      request();
      await service.drain(1000);
      expect(service.limiters.map((limiter) => limiter.count(ALL_MAILS))).toEqual([
        0, 0, 0, 0, 0, 0,
      ]);
    }
  });
});

describe("the work after the answer", () => {
  it("logs a failed look-up by class and does not reject", async () => {
    const lookUpFailure = new RangeError("no row for anna@example.com");
    const { request, service, lines, memory } = setup({ lookUpFailure });
    request();
    await service.drain(1000);
    expect(lines.join()).toContain("store_failed");
    expect(lines.join()).toContain("RangeError");
    expect(lines.join()).not.toContain("anna@example.com");
    expect(memory.sent).toEqual([]);
  });

  it("logs a failed send by its code, and the player can ask again", async () => {
    const sent: ResetCodeMail[] = [];
    const mailer: Mailer = {
      sendResetCode(mail) {
        sent.push(mail);
        const error = new Error(`550 ${mail.to} ${mail.code}`);
        return Promise.reject(Object.assign(error, { code: "EENVELOPE" }));
      },
    };
    const { request, service, lines } = setup({ mailer });
    request();
    await service.drain(1000);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("send_failed");
    expect(lines[0]).toContain("EENVELOPE");
    expect(lines[0]).toContain(`id-of-${EMAIL}`); // the user id of this fake database
    expect(lines[0]?.replaceAll(`id-of-${EMAIL}`, "")).not.toContain(EMAIL);
    expect(lines[0]).not.toContain(sent[0]?.code);
    expect(request()).toEqual(OK);
    await service.drain(1000);
    expect(sent).toHaveLength(2);
  });

  /** A sender that only ever ends when it is aborted. */
  function hangingMailer() {
    const state = { started: 0 };
    const mailer: Mailer = {
      sendResetCode: (_mail, signal) =>
        new Promise((_resolve, reject) => {
          state.started += 1;
          signal.addEventListener("abort", () => {
            reject(Object.assign(new Error("aborted"), { code: "EABORT" }));
          });
        }),
    };
    return { state, mailer };
  }

  it("gives up on a mail after 30 seconds and leaves no timer", async () => {
    const { mailer, state } = hangingMailer();
    const { request, clock, lines } = setup({ mailer });
    request();
    await vi.waitFor(() => expect(state.started).toBe(1));
    await clock.advanceAsync(LIMITS.mailSendTimeoutMs - 1);
    await turn();
    expect(lines).toEqual([]);
    await clock.advanceAsync(1);
    await turn();
    expect(lines.join()).toContain("EABORT");
    expect(clock.pendingTimers()).toBe(0);
  });

  it("stop aborts the mail on its way, and nothing starts afterwards", async () => {
    const { mailer, state } = hangingMailer();
    const { request, service, clock, calls } = setup({ mailer });
    request();
    await vi.waitFor(() => expect(state.started).toBe(1));
    service.stop();
    await turn();
    expect(clock.pendingTimers()).toBe(0);
    calls.length = 0;
    expect(request()).toEqual(OK);
    await turn();
    expect(calls).toEqual([]);
  });
});

describe("confirming", () => {
  it("allows 20 per client in 15 minutes and does no work for the 21st", async () => {
    const { confirm, clock, calls } = setup();
    const invalid = { ok: false, code: "invalid_reset_code" };
    for (let i = 0; i < 20; i++) expect(await confirm(`chef${i}@example.com`)).toEqual(invalid);
    expect(calls).toEqual(Array(20).fill("dummy verify"));
    expect(await confirm()).toEqual(limited(15 * MINUTE));
    expect(calls).toHaveLength(20);
    expect(await confirm(EMAIL, "10.0.0.1")).toEqual(invalid);
    clock.advance(15 * MINUTE);
    expect(await confirm()).toEqual(invalid);
  });

  it("rejects input that was not validated, before any limit or query", async () => {
    const { service, calls } = setup();
    expect(() => service.request({ email: "nope", language: "en" }, IP)).toThrow(TypeError);
    await expect(
      service.confirm({ email: EMAIL, code: "1", newPassword: "x" }, IP),
    ).rejects.toThrow(TypeError);
    expect(calls).toEqual([]);
    for (const limiter of service.limiters) expect(limiter.size()).toBe(0);
  });
});
