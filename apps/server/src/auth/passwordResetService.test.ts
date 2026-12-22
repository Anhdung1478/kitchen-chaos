import type { PasswordResetRequest } from "@kc/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "../config/limits";
import type { PrismaClient } from "../db/prisma";
import type { Mailer, ResetCodeMail } from "../mail/mailer";
import { MemoryMailer } from "../testing/memoryMailer";
import { ManualClock } from "../time/manualClock";
import type { Logger } from "../util/logger";
import { systemRandom } from "../util/random";
import { AuthStoreError } from "./authService";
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
      findUnique: async ({ where }: { where: { email: string } }) => {
        calls.push("look-up");
        if (options.lookUpFailure !== undefined) throw options.lookUpFailure;
        const known = options.accounts?.includes(where.email) ?? true;
        return known ? { id: `id-of-${where.email}`, email: where.email } : null;
      },
    },
    passwordReset: {
      upsert: ({ create }: { create: { codeHash: string } }) => {
        calls.push("store");
        if (options.storeFailure !== undefined) return Promise.reject(options.storeFailure);
        stored.push(create.codeHash);
        return Promise.resolve({});
      },
      findUnique: () => {
        calls.push("token look-up");
        return Promise.resolve(null);
      },
    },
    $queryRaw: () => {
      calls.push("counted try");
      return Promise.resolve([]);
    },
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
  const verify = (email = EMAIL, ip = IP) => service.verify({ email, code: "123456" }, ip);
  const confirm = (ip = IP) =>
    service.confirm({ resetToken: "a token", newPassword: "correct horse battery" }, ip);
  return { service, clock, calls, lines, stored, memory, request, verify, confirm };
}

const OK = { ok: true };
const BUSY = { ok: false, code: "mail_busy" };
const NOT_FOUND = { ok: false, code: "email_not_found" };
const limited = (retryAfterMs: number) => ({ ok: false, code: "too_many_attempts", retryAfterMs });
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("requesting a code", () => {
  it("looks the account up, answers, then stores and sends one code", async () => {
    const { request, calls, memory, stored, service } = setup();
    expect(await request(" Anna@Example.com ")).toEqual(OK);
    expect(stored).toEqual([]);
    expect(memory.sent).toEqual([]);
    await service.drain(1000);
    expect(calls).toEqual(["look-up", "hash", "store"]);
    expect(memory.sent).toEqual([
      { to: EMAIL, code: expect.stringMatching(/^[0-9]{6}$/) as string, language: "en" },
    ]);
    expect(stored).toEqual([`hash:${memory.sent[0]?.code}`]);
  });

  it("answers email_not_found for an unknown address, and starts no work", async () => {
    const { request, calls, service } = setup({ accounts: [] });
    expect(await request()).toEqual(NOT_FOUND);
    expect(service.pendingMails()).toBe(0);
    expect(calls).toEqual(["look-up"]);
  });

  it("keeps leading zeros", async () => {
    const { request, memory, service } = setup();
    vi.spyOn(systemRandom, "int").mockReturnValueOnce(42);
    await request();
    await service.drain(1000);
    expect(memory.sent[0]?.code).toBe("000042");
    vi.restoreAllMocks();
  });

  it("is mail_unavailable without a sender, and spends no limit", async () => {
    const { request, service, calls } = setup({ mailer: null });
    for (let i = 0; i < 20; i++) {
      expect(await request()).toEqual({ ok: false, code: "mail_unavailable" });
    }
    for (const limiter of service.limiters) expect(limiter.size()).toBe(0);
    expect(calls).toEqual([]);
  });

  it.each([[["anna@example.com"]], [[]]])(
    "allows 3 per address in 15 minutes, with or without an account (%j)",
    async (accounts) => {
      const { request, clock, service, calls } = setup({ accounts });
      const allowed = accounts.length > 0 ? OK : NOT_FOUND;
      // At once: the slots are taken before the look-up.
      const first = await Promise.all([0, 1, 2, 3].map((i) => request(EMAIL, `10.0.0.${i}`)));
      expect(first).toEqual([allowed, allowed, allowed, limited(15 * MINUTE)]);
      await service.drain(1000);
      expect(calls.filter((call) => call === "look-up")).toHaveLength(3);
      expect(await request("ANNA@example.com", "10.0.0.9")).toEqual(limited(15 * MINUTE));
      expect(await request("ben@example.com")).toEqual(NOT_FOUND);
      clock.advance(15 * MINUTE - 1);
      expect(await request()).toEqual(limited(1));
      clock.advance(1);
      expect(await request()).toEqual(allowed);
      await service.drain(1000);
    },
  );

  it("allows 10 per address in 24 hours", async () => {
    const { request, clock, service } = setup();
    for (let i = 0; i < 10; i++) {
      expect(await request(EMAIL, `10.0.0.${i}`)).toEqual(OK);
      clock.advance(HOUR);
    }
    expect(await request()).toEqual(limited(14 * HOUR));
    clock.advance(14 * HOUR);
    expect(await request()).toEqual(OK);
    await service.drain(1000);
  });

  it("allows 10 per client in an hour, and a refused request spends nothing", async () => {
    const { request, clock, service } = setup();
    for (let i = 0; i < 10; i++) expect(await request(`chef${i}@example.com`)).toEqual(OK);
    for (let i = 0; i < 5; i++) expect(await request()).toEqual(limited(HOUR));
    // The five refusals did not count against the address.
    for (let i = 0; i < 3; i++) expect(await request(EMAIL, "10.0.0.1")).toEqual(OK);
    clock.advance(HOUR);
    expect(await request()).toEqual(OK);
    await service.drain(1000);
  });
});

describe("bounds on the work after the answer", () => {
  it("is mail_busy beyond 2 running and 50 waiting, and recovers", async () => {
    let send: () => void = () => undefined;
    const sending = new Promise<void>((resolve) => (send = resolve));
    const { request, service, lines, stored } = setup({
      mailer: { sendResetCode: () => sending },
    });
    const ask = (i: number) => request(`chef${i}@example.com`, `10.0.0.${i}`);
    for (let i = 0; i < 52; i++) expect(await ask(i)).toEqual(OK);
    for (let i = 52; i < 60; i++) expect(await ask(i)).toEqual(BUSY);
    expect(service.pendingMails()).toBe(52);
    const refused = lines.filter((line) => line.includes("queue_full"));
    expect(refused).toHaveLength(1); // eight refusals, one line
    expect(refused[0]).not.toContain("@");
    send();
    await service.drain(1000);
    expect(stored).toHaveLength(52);
    // Only the accepted ones count for the day.
    expect(service.limiters.map((limiter) => limiter.count(ALL_MAILS))).toContain(52);
    // The queue has drained: the next request is served again.
    expect(await ask(60)).toEqual(OK);
    await service.drain(1000);
    expect(stored).toHaveLength(53);
  });

  it("sends at most 200 mails in 24 hours, then is mail_busy, and recovers", async () => {
    const { request, service, clock, memory, stored, lines } = setup();
    const ask = async (i: number, answer: object = OK) => {
      expect(await request(`chef${i}@example.com`, `10.0.${i}.1`)).toEqual(answer);
      await service.drain(1000);
    };
    for (let i = 0; i < 200; i++) await ask(i);
    expect(memory.sent).toHaveLength(200);
    for (let i = 200; i < 205; i++) await ask(i, BUSY);
    expect(memory.sent).toHaveLength(200);
    expect(stored).toHaveLength(200); // an earlier code is not replaced by one nobody gets
    const reached = lines.filter((line) => line.includes("daily_limit"));
    expect(reached).toHaveLength(1);
    expect(reached[0]).not.toContain("@");
    clock.advance(24 * HOUR);
    await ask(205);
    expect(memory.sent).toHaveLength(201);
  });

  it.each(["queue", "daily limit"])(
    "mail_busy (%s) costs the client a request, but not the address",
    async (reason) => {
      let send: () => void = () => undefined;
      const sending = new Promise<void>((resolve) => (send = resolve));
      const { request, service, clock } = setup({ mailer: { sendResetCode: () => sending } });
      const fill = reason === "queue" ? 52 : 200;
      for (let i = 0; i < fill; i++) {
        expect(await request(`chef${i}@example.com`, `10.0.${i}.1`)).toEqual(OK);
        if (reason !== "queue") {
          send();
          await service.drain(1000);
        }
      }
      // Far more than the 3 and the 10 requests an address has.
      for (let i = 0; i < 10; i++) expect(await request()).toEqual(BUSY);
      expect(await request()).toEqual(limited(HOUR)); // this client has used its 10
      expect(await request(EMAIL, "10.1.0.1")).toEqual(BUSY);
      send();
      await service.drain(1000);
      clock.advance(24 * HOUR);
      for (let i = 0; i < 3; i++) expect(await request()).toEqual(OK);
      expect(await request()).toEqual(limited(15 * MINUTE));
      await service.drain(1000);
    },
  );

  it("counts no mail for an unknown address or a failed store", async () => {
    for (const options of [{ accounts: [] }, { storeFailure: new Error("down") }]) {
      const { request, service } = setup(options);
      await request();
      await service.drain(1000);
      for (const limiter of service.limiters) expect(limiter.count(ALL_MAILS)).toBe(0);
    }
  });
});

describe("the work after the answer", () => {
  it("a failed look-up fails the request without its message", async () => {
    const { request, service } = setup({ lookUpFailure: new RangeError(`no row for ${EMAIL}`) });
    const error: unknown = await request().catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(AuthStoreError);
    expect(String(error)).toContain("RangeError");
    expect(String(error)).not.toContain(EMAIL);
    expect(service.pendingMails()).toBe(0);
  });

  it("logs a failed store by class and sends nothing", async () => {
    const storeFailure = new RangeError("no row for anna@example.com");
    const { request, service, lines, memory } = setup({ storeFailure });
    await request();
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
    await request();
    await service.drain(1000);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("send_failed");
    expect(lines[0]).toContain("EENVELOPE");
    expect(lines[0]).toContain(`id-of-${EMAIL}`); // the user id of this fake database
    expect(lines[0]?.replaceAll(`id-of-${EMAIL}`, "")).not.toContain(EMAIL);
    expect(lines[0]).not.toContain(sent[0]?.code);
    expect(await request()).toEqual(OK);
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
    await request();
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
    await request();
    await vi.waitFor(() => expect(state.started).toBe(1));
    service.stop();
    await turn();
    expect(clock.pendingTimers()).toBe(0);
    calls.length = 0;
    expect(await request()).toEqual(BUSY);
    await turn();
    expect(calls).toEqual(["look-up"]);
  });
});

describe("verifying and confirming", () => {
  const invalid = { ok: false, code: "invalid_reset_code" };

  it("allows 20 codes per client in 15 minutes and does no work for the 21st", async () => {
    const { verify, clock, calls } = setup();
    for (let i = 0; i < 20; i++) expect(await verify(`chef${i}@example.com`)).toEqual(invalid);
    expect(calls).toEqual(Array(20).fill(["counted try", "dummy verify"]).flat());
    expect(await verify()).toEqual(limited(15 * MINUTE));
    expect(calls).toHaveLength(40);
    expect(await verify(EMAIL, "10.0.0.1")).toEqual(invalid);
    clock.advance(15 * MINUTE);
    expect(await verify()).toEqual(invalid);
  });

  it("allows 20 tokens per client in 15 minutes, counted apart from the codes", async () => {
    const { verify, confirm, clock, calls } = setup();
    for (let i = 0; i < 20; i++) await verify();
    calls.length = 0;
    for (let i = 0; i < 20; i++) expect(await confirm()).toEqual(invalid);
    // An unknown token costs one look-up and no hash.
    expect(calls).toEqual(Array(20).fill("token look-up"));
    expect(await confirm()).toEqual(limited(15 * MINUTE));
    expect(calls).toHaveLength(20);
    expect(await confirm("10.0.0.1")).toEqual(invalid);
    clock.advance(15 * MINUTE);
    expect(await confirm()).toEqual(invalid);
  });

  it("rejects input that was not validated, before any limit or query", async () => {
    const { service, calls } = setup();
    for (const call of [
      () => service.request({ email: "nope", language: "en" }, IP),
      () => service.verify({ email: EMAIL, code: "1" }, IP),
      () => service.confirm({ resetToken: "a token", newPassword: "x" }, IP),
    ]) {
      await expect(call()).rejects.toThrow(TypeError);
    }
    expect(calls).toEqual([]);
    for (const limiter of service.limiters) expect(limiter.size()).toBe(0);
  });
});
