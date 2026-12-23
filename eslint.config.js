// @ts-check
import { builtinModules } from "node:module";
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

/** Node built-in modules, bare (`fs`) and prefixed (`node:fs`). */
const NODE_BUILTINS = [...builtinModules, ...builtinModules.map((name) => `node:${name}`)];

/** Rendering, UI, network and database modules (architecture.md §2). */
const PLATFORM_MODULES = [
  "three",
  "three/**",
  "react",
  "react/**",
  "react-dom",
  "react-dom/**",
  "@react-three/**",
  "socket.io",
  "socket.io/**",
  "socket.io-client",
  "socket.io-client/**",
  "socket.io-msgpack-parser",
  "express",
  "express/**",
  "@prisma/**",
];

/**
 * The import rule for the pure simulation packages: no platform modules, no Node
 * built-ins, and none of the workspace packages listed in `forbiddenPackages`.
 * @param {string} who
 * @param {string[]} forbiddenPackages
 */
function pureImportRule(who, forbiddenPackages) {
  return [
    "error",
    {
      paths: NODE_BUILTINS.map((name) => ({
        name,
        message: `${who} must not use Node built-ins.`,
      })),
      patterns: [
        {
          group: PLATFORM_MODULES,
          message: `${who} must not import rendering, UI, network or database modules.`,
        },
        {
          group: forbiddenPackages.flatMap((name) => [name, `${name}/**`]),
          message: `${who} must not import this workspace package.`,
        },
      ],
    },
  ];
}

export default defineConfig(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/coverage/**",
      "apps/server/src/generated/**",
      "playwright-report/**",
      "test-results/**",
      ".orchestrator/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node },
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ["packages/game-core/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": pureImportRule("game-core", [
        "@kc/game-renderer",
        "@kc/server",
        "@kc/web",
      ]),
    },
  },
  {
    files: ["packages/game-content/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": pureImportRule("game-content", [
        "@kc/game-core",
        "@kc/game-renderer",
        "@kc/server",
        "@kc/web",
      ]),
    },
  },
  {
    files: ["packages/game-renderer/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@kc/game-core", "@kc/game-core/**", "**/game-core/**"],
              message: "game-renderer must not import game-core: it renders a view model.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@kc/server", "@kc/server/**", "**/apps/server/**", "**/server/src/**"],
              message: "apps/web must not import server code.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["apps/server/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@kc/web", "@kc/web/**", "**/apps/web/**", "**/web/src/**"],
              message: "apps/server must not import web client code.",
            },
          ],
        },
      ],
    },
  },
  prettier,
);
