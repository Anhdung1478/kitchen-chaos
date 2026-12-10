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

async function safeVerify(storedHash: string, plain: string): Promise<boolean> {
  try {
    return await verify(storedHash, plain);
  } catch {
    return false;
  }
}

export function createPasswordHasher(): PasswordHasher {
  let dummyHash: Promise<string> | undefined;
  const getDummyHash = (): Promise<string> => {
    dummyHash ??= hash(systemRandom.bytes(32).toString("base64url"), ARGON2_OPTIONS);
    return dummyHash;
  };

  return {
    hash: (plain) => hash(plain, ARGON2_OPTIONS),
    verify: safeVerify,
    async dummyVerify(plain) {
      try {
        await safeVerify(await getDummyHash(), plain);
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
