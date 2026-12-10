import { Prisma } from "../generated/prisma/client";

// Classifies Prisma 7 errors by code, never by message text. The shapes were checked against
// Prisma 7.10.1 with @prisma/adapter-pg by provoking the real errors (tests/integration/match-results):
// - a unique violation is a PrismaClientKnownRequestError with code P2002;
// - a serialization failure raised by a statement is a PrismaClientKnownRequestError with code P2034;
// - a serialization failure raised by COMMIT is a bare DriverAdapterError whose `cause` carries
//   `originalCode: "40001"` (the PostgreSQL SQLSTATE) and no Prisma code at all.

/** PostgreSQL SQLSTATEs after which the whole transaction may simply be run again. */
const RETRYABLE_SQLSTATES: ReadonlySet<string> = new Set([
  "40001", // serialization_failure
  "40P01", // deadlock_detected
]);

/** Prisma's code for "Transaction failed due to a write conflict or a deadlock". */
const PRISMA_WRITE_CONFLICT = "P2034";

/** A cause chain longer than this is not followed further (and a cycle cannot loop forever). */
const MAX_CAUSE_DEPTH = 8;

/** True for Prisma's unique-constraint violation (code P2002). */
export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/**
 * True for a serialization failure or a deadlock: Prisma code P2034, or SQLSTATE 40001 / 40P01 as
 * `code` or `originalCode` on the error or anywhere in its `cause` chain.
 */
export function isSerializationFailure(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth++) {
    if (typeof current !== "object" || current === null) return false;
    if (current instanceof Prisma.PrismaClientKnownRequestError) {
      if (current.code === PRISMA_WRITE_CONFLICT) return true;
    }
    if (hasRetryableCode(current, "code") || hasRetryableCode(current, "originalCode")) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function hasRetryableCode(value: object, key: "code" | "originalCode"): boolean {
  const code: unknown = (value as Record<string, unknown>)[key];
  return typeof code === "string" && RETRYABLE_SQLSTATES.has(code);
}
