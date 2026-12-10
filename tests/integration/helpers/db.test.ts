import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../../apps/server/src/db/prisma";
import { assertTestDatabaseUrl, resetDatabase } from "./db";

describe("assertTestDatabaseUrl", () => {
  it("accepts a database whose name ends with _test", () => {
    expect(() =>
      assertTestDatabaseUrl("postgresql://u:p@localhost:5432/kitchen_chaos_test"),
    ).not.toThrow();
    expect(() =>
      assertTestDatabaseUrl("postgresql://u:p@localhost:5432/kitchen_chaos_test?schema=public"),
    ).not.toThrow();
  });

  it.each([
    "postgresql://u:p@localhost:5432/kitchen_chaos",
    "postgresql://u:p@localhost:5432/test_kitchen",
    "postgresql://u:p@localhost:5432/",
    "postgresql://u:p@localhost:5432/kitchen_chaos?x=_test",
    "not a url",
  ])("refuses %s", (url) => {
    expect(() => assertTestDatabaseUrl(url)).toThrow(/_test/);
  });
});

function fakePrisma(databaseName: string) {
  const execute = vi.fn(() => Promise.resolve(0));
  const prisma = {
    $queryRawUnsafe: vi.fn(() => Promise.resolve([{ current_database: databaseName }])),
    $executeRawUnsafe: execute,
  } as unknown as PrismaClient;
  return { prisma, execute };
}

describe("resetDatabase", () => {
  it("refuses to truncate a database whose name does not end with _test", async () => {
    const { prisma, execute } = fakePrisma("kitchen_chaos");
    await expect(resetDatabase(prisma)).rejects.toThrow(/_test/);
    expect(execute).not.toHaveBeenCalled();
  });

  it("truncates a _test database", async () => {
    const { prisma, execute } = fakePrisma("kitchen_chaos_test");
    await resetDatabase(prisma);
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
