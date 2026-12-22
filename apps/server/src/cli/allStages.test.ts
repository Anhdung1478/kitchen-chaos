import { describe, expect, it } from "vitest";
import { databaseKind } from "./allStages";

describe("databaseKind", () => {
  it.each([
    ["postgresql://u:p@localhost:5432/db", "local"],
    ["postgresql://u:p@127.0.0.1/db", "local"],
    ["postgresql://u:p@[::1]:5432/db", "local"],
    ["postgresql:///db?host=/var/run/postgresql", "local"],
    ["postgresql://u:p@db.example.org:5432/db", "remote"],
    ["postgresql://u:p@localhost/db?host=db.example.org", "remote"],
    ["not a URL", "remote"],
  ])("%s is %s", (url, kind) => {
    expect(databaseKind(url)).toBe(kind);
  });
});
