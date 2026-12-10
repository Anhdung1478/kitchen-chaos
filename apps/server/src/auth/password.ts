import { hash, verify, type Options } from "@node-rs/argon2";
import { systemRandom } from "../util/random.js";

// `algorithm: 2` is Argon2id. The library's `Algorithm` is a `declare const enum`
// with no runtime value, so the numeric literal must be used.
export const ARGON2_OPTIONS = {
  algorithm: 2,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const satisfies Options;

export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  verify(storedHash: string, plain: string): Promise<boolean>;
  dummyVerify(plain: string): Promise<void>;
}

export interface Argon2Functions {
  hash(plain: string, options: Options): Promise<string>;
  verify(storedHash: string, plain: string): Promise<boolean>;
}

const realArgon2: Argon2Functions = { hash, verify };

function isMalformedHashError(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "code" in error && error.code === "InvalidArg"
  );
}

export function createPasswordHasher(argon2: Argon2Functions = realArgon2): PasswordHasher {
  let dummyHash: Promise<string> | undefined;
  const getDummyHash = (): Promise<string> => {
    const pending = argon2.hash(systemRandom.bytes(32).toString("base64url"), ARGON2_OPTIONS);
    dummyHash = pending;
    // A failed computation must not stay cached, or later calls would never retry.
    pending.catch(() => {
      if (dummyHash === pending) dummyHash = undefined;
    });
    return pending;
  };

  const verifyStored = async (storedHash: string, plain: string): Promise<boolean> => {
    try {
      return await argon2.verify(storedHash, plain);
    } catch (error) {
      if (isMalformedHashError(error)) return false;
      throw error;
    }
  };

  return {
    hash: (plain) => argon2.hash(plain, ARGON2_OPTIONS),
    verify: verifyStored,
    async dummyVerify(plain) {
      try {
        await verifyStored(await (dummyHash ?? getDummyHash()), plain);
      } catch {
        // Timing-equalisation only; never surface a failure.
      }
    },
  };
}

const defaultHasher = createPasswordHasher();

export function hashPassword(plain: string): Promise<string> {
  return defaultHasher.hash(plain);
}

export function verifyPassword(storedHash: string, plain: string): Promise<boolean> {
  return defaultHasher.verify(storedHash, plain);
}
