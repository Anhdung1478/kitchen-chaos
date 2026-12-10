import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

/** Lints `code` as if it lived at `filePath` and returns the rule ids that fired. */
async function ruleIds(filePath: string, code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result?.messages.map((message) => message.ruleId) ?? [];
}

describe("import boundaries (architecture.md §2)", () => {
  it.each([
    ["packages/game-core/src/probe.ts", 'import "three";'],
    ["packages/game-core/src/probe.ts", 'import "three/addons/geometries/RoundedBoxGeometry.js";'],
    ["packages/game-core/src/probe.ts", 'import "react";'],
    ["packages/game-core/src/probe.ts", 'import "@react-three/fiber";'],
    ["packages/game-core/src/probe.ts", 'import "socket.io-client";'],
    ["packages/game-core/src/probe.ts", 'import "express";'],
    ["packages/game-core/src/probe.ts", 'import "@prisma/client";'],
    ["packages/game-core/src/probe.ts", 'import "node:fs";'],
    ["packages/game-core/src/probe.ts", 'import "path";'],
    ["packages/game-core/src/probe.ts", 'import "@kc/game-renderer";'],
    ["packages/game-content/src/probe.ts", 'import "three";'],
    ["packages/game-content/src/probe.ts", 'import "node:crypto";'],
    ["packages/game-content/src/probe.ts", 'import "@kc/game-core";'],
    ["packages/game-renderer/src/probe.ts", 'import "@kc/game-core";'],
    ["apps/web/src/probe.ts", 'import "@kc/server";'],
    ["apps/web/src/probe.ts", 'import "../../server/src/app";'],
    ["apps/server/src/probe.ts", 'import "@kc/web";'],
    ["apps/server/src/probe.ts", 'import "../../web/src/main";'],
  ])("%s rejects %s", async (filePath, code) => {
    expect(await ruleIds(filePath, code)).toContain("no-restricted-imports");
  });

  it.each([
    ["packages/game-core/src/probe.ts", 'import "@kc/shared";'],
    ["packages/game-core/src/probe.ts", 'import "@kc/game-content";'],
    ["packages/game-content/src/probe.ts", 'import "@kc/shared";'],
    ["packages/game-renderer/src/probe.ts", 'import "three";'],
    ["packages/game-renderer/src/probe.ts", 'import "@kc/game-content";'],
    ["apps/server/src/probe.ts", 'import "node:http";'],
    ["apps/web/src/probe.ts", 'import "react";'],
  ])("%s allows %s", async (filePath, code) => {
    expect(await ruleIds(filePath, code)).not.toContain("no-restricted-imports");
  });
});
