import { describe, expect, it } from "vitest";
import { Prisma } from "../generated/prisma/client";
import { isSerializationFailure, isUniqueViolation } from "./prismaErrors";

function knownError(code: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError("test error", { code, clientVersion: "test" });
}

/** The shape Prisma 7 throws when the COMMIT itself fails (seen in tests/integration/match-results). */
function driverAdapterError(originalCode: string): Error {
  const error = new Error("driver adapter error");
  error.name = "DriverAdapterError";
  return Object.assign(error, { cause: { kind: "TransactionWriteConflict", originalCode } });
}

describe("isUniqueViolation", () => {
  it("is true for a known request error with code P2002", () => {
    expect(isUniqueViolation(knownError("P2002"))).toBe(true);
  });

  it("is false for other codes, plain errors and non-errors", () => {
    expect(isUniqueViolation(knownError("P2034"))).toBe(false);
    expect(isUniqueViolation(knownError("P2003"))).toBe(false);
    expect(isUniqueViolation(new Error("P2002"))).toBe(false);
    expect(isUniqueViolation({ code: "P2002" })).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
    expect(isUniqueViolation("P2002")).toBe(false);
  });
});

describe("isSerializationFailure", () => {
  it("is true for a known request error with code P2034", () => {
    expect(isSerializationFailure(knownError("P2034"))).toBe(true);
  });

  it('is true for an Error whose cause has code "40001"', () => {
    expect(isSerializationFailure(new Error("outer", { cause: { code: "40001" } }))).toBe(true);
  });

  it("is true for a deadlock (40P01) in the cause chain", () => {
    expect(isSerializationFailure(new Error("outer", { cause: { code: "40P01" } }))).toBe(true);
  });

  it("is true for the driver adapter error a failed COMMIT throws (40001 and 40P01)", () => {
    expect(isSerializationFailure(driverAdapterError("40001"))).toBe(true);
    expect(isSerializationFailure(driverAdapterError("40P01"))).toBe(true);
  });

  it("follows a cause chain several levels deep", () => {
    const inner = new Error("inner", { cause: { originalCode: "40001" } });
    expect(
      isSerializationFailure(new Error("a", { cause: new Error("b", { cause: inner }) })),
    ).toBe(true);
  });

  it("is false for a plain Error, other codes and non-errors", () => {
    expect(isSerializationFailure(new Error("could not serialize access (40001)"))).toBe(false);
    expect(isSerializationFailure(knownError("P2002"))).toBe(false);
    expect(isSerializationFailure(driverAdapterError("23505"))).toBe(false);
    expect(isSerializationFailure(new Error("outer", { cause: { code: "23503" } }))).toBe(false);
    expect(isSerializationFailure(null)).toBe(false);
    expect(isSerializationFailure("40001")).toBe(false);
  });

  it("stops on a cyclic cause chain", () => {
    const a = new Error("a");
    const b = new Error("b", { cause: a });
    Object.assign(a, { cause: b });
    expect(isSerializationFailure(a)).toBe(false);
  });
});
