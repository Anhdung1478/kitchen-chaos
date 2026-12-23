import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SERVER = fileURLToPath(new URL("./server.ts", import.meta.url));
const PASSWORD = "s3cret-pw-never-logged";

describe("the server entry point", () => {
  it("exits 1 with one JSON error line naming PORT and no password", () => {
    const result = spawnSync(process.execPath, ["--import", "tsx", SERVER], {
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        PORT: "abc",
        NODE_ENV: "test",
        DATABASE_URL: `postgresql://kitchen:${PASSWORD}@127.0.0.1:1/entry_test`,
      },
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
      timeout: 30_000,
    });
    expect(result.status).toBe(1);
    const output = `${result.stdout}${result.stderr}`;
    expect(output).not.toContain(PASSWORD);
    const lines = output.split(/\r?\n/).filter((line) => line.trim() !== "");
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? "") as { level: string; message?: string; msg?: string };
    expect(entry.level).toBe("error");
    expect(lines[0]).toContain("PORT");
    // Starting a process through tsx takes seconds on a busy machine.
  }, 40_000);
});
