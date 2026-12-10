import { describe, expect, it } from "vitest";
import { ARGON2_OPTIONS, createPasswordHasher, hashPassword, verifyPassword } from "./password.js";

const PLAIN = "correct horse battery";

describe("password hashing", () => {
  it("uses the OWASP Argon2id parameters", () => {
    expect(ARGON2_OPTIONS).toEqual({
      algorithm: 2,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  });

  it("hashes with Argon2id, a random salt and no plaintext", async () => {
    const a = await hashPassword(PLAIN);
    const b = await hashPassword(PLAIN);
    expect(a.startsWith("$argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
    expect(a).not.toContain(PLAIN);
    expect(a).not.toBe(b);
  });

  it("verifies right and wrong passwords, including a 128-character one", async () => {
    const h = await hashPassword(PLAIN);
    expect(await verifyPassword(h, PLAIN)).toBe(true);
    expect(await verifyPassword(h, "wrong")).toBe(false);
    const long = "p".repeat(128);
    expect(await verifyPassword(await hashPassword(long), long)).toBe(true);
  });

  it("returns false for a malformed stored hash", async () => {
    expect(await verifyPassword("garbage", "x")).toBe(false);
  });

  it("dummyVerify resolves to undefined, also for concurrent first calls", async () => {
    const hasher = createPasswordHasher();
    const results = await Promise.all([
      hasher.dummyVerify("anything"),
      hasher.dummyVerify("other"),
    ]);
    expect(results).toEqual([undefined, undefined]);
    expect(await hasher.dummyVerify("again")).toBeUndefined();
  });

  it("rethrows failures that are not a malformed hash", async () => {
    const failure = Object.assign(new Error("out of memory"), { code: "GenericFailure" });
    const hasher = createPasswordHasher({
      hash: () => Promise.resolve("unused"),
      verify: () => Promise.reject(failure),
    });
    await expect(hasher.verify("whatever", "x")).rejects.toBe(failure);
  });

  it("retries the dummy hash after a failed computation, without throwing", async () => {
    let hashCalls = 0;
    const hasher = createPasswordHasher({
      hash: () => {
        hashCalls += 1;
        return hashCalls === 1 ? Promise.reject(new Error("transient")) : Promise.resolve("$bad");
      },
      verify: () => Promise.resolve(false),
    });
    await expect(hasher.dummyVerify("a")).resolves.toBeUndefined();
    await expect(hasher.dummyVerify("b")).resolves.toBeUndefined();
    expect(hashCalls).toBe(2);
    await hasher.dummyVerify("c");
    expect(hashCalls).toBe(2);
  });
});
