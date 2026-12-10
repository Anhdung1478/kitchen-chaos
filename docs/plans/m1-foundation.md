# Milestone 1 — Project Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the docs-only repository into a working pnpm monorepo where a fresh clone can run `pnpm install`, `pnpm db:up`, `pnpm db:migrate`, `pnpm dev` and `pnpm check` with no errors.

**Architecture:** A pnpm workspace with four TypeScript source packages (`@kc/shared`, `@kc/game-content`, `@kc/game-core`, `@kc/game-renderer`) and two apps (`@kc/server`: Express + Socket.IO with the msgpack parser, WebSocket only; `@kc/web`: React + Vite + React Three Fiber). PostgreSQL 17 runs in Docker Compose and is reached through Prisma 7 (`prisma-client` generator, `pg` driver adapter). `@kc/shared` holds every network-protocol type with a zod schema. Tasks 1–2 build the workspace and run the only `pnpm install`; Tasks 3–6 then run **at the same time** in the same working tree, each touching only its own paths; Task 7 verifies everything from a fresh clone.

**Tech Stack (exact versions, all verified with `npm view` on 2026-12-10 and tested together):** Node 24.19.0, pnpm 12.28.0, TypeScript 6.0.3, ESLint 10.16.0 + @eslint/js 10.0.1 + typescript-eslint 8.75.0 + eslint-config-prettier 10.2.0 + globals 17.15.0, Prettier 3.10.2, Vitest 5.1.2, @types/node 24.19.4, Prisma / @prisma/client / @prisma/adapter-pg 7.10.1, PostgreSQL 17 (`postgres:17-alpine`), zod 4.6.7, Express 5.3.0 + @types/express 5.0.6, helmet 9.0.0, Socket.IO + socket.io-client 4.8.4, socket.io-msgpack-parser 3.0.2, tsx 4.23.15, React + React DOM 19.3.1, @types/react 19.3.3, @types/react-dom 19.3.0, Vite 8.4.2, @vitejs/plugin-react 6.3.1, three + @types/three 0.187.0, @react-three/fiber 9.8.2, Zustand 5.1.0.

Version notes: TypeScript 7.0.2 is npm `latest`, but typescript-eslint 8.75.0 requires `typescript >=4.8.4 <6.1.0`, so this plan uses 6.0.3 (newest 6.x). Prisma's npm `latest` is 8.0.0-rc.42 (a pre-release); this plan uses 7.10.1 (newest 7.x). @types/node 24.19.5 was published less than a day ago, and pnpm 12 refuses packages younger than its one-day minimum release age, so this plan uses 24.19.4 (matches the Node 24 runtime). No Playwright in this milestone: the `e2e` script exists, and Playwright itself is added with the first e2e test in Milestone 2.

**Spec:** docs/implementation-plan.md, docs/architecture.md, docs/database-schema.md, docs/network-protocol.md

## Global Constraints

- Node 24 or newer, pnpm 12, PostgreSQL 17.
- Dependency versions are the latest **stable** at install time and are pinned by `pnpm-lock.yaml`. Never install a pre-release. Prisma stays on 7.x.
- TypeScript `strict` everywhere, including `noUncheckedIndexedAccess`. No `any` in `game-core`, `game-content` or `shared`.
- `game-core` and `game-content` import no rendering, UI, network, database or Node-only modules (ESLint enforces this).
- `game-renderer` must not import `game-core`. `apps/web` must not import server code, and the reverse.
- Never store or log plaintext passwords or session tokens. Never commit secrets: `.env` is git-ignored and `.env.example` holds placeholders (the local-only Compose credentials `kitchen`/`kitchen`).
- Every task is test-first where it has logic (write the failing test, see it fail, implement, see it pass, commit).
- Each milestone ends with `pnpm check` green, then a push to `origin/main` (the orchestrator pushes; tasks never run `git push`).
- ES modules everywhere (`"type": "module"`). Named exports only (default exports only where a tool requires one, such as a config file). Tests are Vitest, colocated as `<name>.test.ts`; DB integration tests live in `tests/integration/`.
- Workspace packages export TypeScript source directly (`"exports": { ".": "./src/index.ts" }`); there is no per-package build step.
- Commands in this plan run in **Git Bash** from the repository root `E:\Project\kitchen-chaos` (`/e/Project/kitchen-chaos`) unless a step says otherwise. `package.json` scripts use no shell-specific syntax.
- Only Tasks 1 and 2 may run `pnpm install` or change any `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, root config file or `.gitignore`. Tasks 3–6 run in parallel and change only the paths listed as theirs.
- Every commit stages explicit paths (`git add <paths>`; never `git add -A` or `git add .`). If `git add` or `git commit` fails because `.git/index.lock` exists, wait 5 seconds and retry (up to 10 times); never delete the lock file. The commit message's last line is exactly `Claude-Session: https://claude.ai/code/session_013QapQ3JW2gWseoepfNXLnN`. Never `git push`.
- Do not edit or commit `docs/plans/README.md` or `docs/plans/id-registry.md`.

---

### Task 1: Workspace

**Difficulty:** easy — every file is given in full; the only concern is running pnpm 12 and ESLint on an empty tree.

**Milestone:** 1.1

**Owns (only these paths may change):** `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tsconfig.base.json`, `tsconfig.json`, `eslint.config.js`, `.prettierrc`, `.prettierignore`, `.editorconfig`, `.gitattributes`, `.gitignore`, `scripts/postinstall.mjs`.

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `tsconfig.json`, `eslint.config.js`, `.prettierrc`, `.prettierignore`, `.editorconfig`, `.gitattributes`, `scripts/postinstall.mjs`
- Modify: `.gitignore`
- Generated by `pnpm install`: `pnpm-lock.yaml` (commit it), `node_modules/` (ignored)

**Interfaces:**
- Consumes: nothing (the repo holds only `README.md`, `.gitignore` and `docs/`).
- Produces:
  - Root scripts (names are binding for every later task): `postinstall`, `db:up`, `db:down`, `db:migrate`, `dev`, `lint`, `format`, `typecheck`, `test`, `test:integration`, `check`, `e2e`, `build`, `start` (exact commands in `package.json` below).
  - Root devDependencies installed at the exact versions below (ESLint stack, Prettier, TypeScript 6.0.3, Vitest 5.1.2, @types/node 24.19.4, Prisma CLI 7.10.1).
  - `tsconfig.base.json`: the compiler options every package extends (`strict`, `noUncheckedIndexedAccess`, `moduleResolution: "Bundler"`, `verbatimModuleSyntax`, `noEmit`, `types: []`).
  - `tsconfig.json` (root): type-checks root `*.ts` files and `tests/**/*.ts` with Node types.
  - `eslint.config.js`: flat config with the import-boundary rules from architecture.md §2.
  - `scripts/postinstall.mjs`: runs `prisma generate` after every install once `prisma/schema.prisma` exists (Task 3 adds it); skips before that.
  - `pnpm-workspace.yaml`: workspace globs `packages/*`, `apps/*`, and the `allowBuilds` list pnpm 12 needs (`@prisma/engines`, `esbuild`, `prisma`).

- [ ] **Step 1: Check the tools**

Run:
```bash
cd /e/Project/kitchen-chaos && node -v && pnpm -v && git status --short
```
Expected: `v24.x` (24.19.0 on this machine), `12.28.0`, and a clean working tree (no output from `git status --short`). If pnpm is not 12.x, stop and report.

- [ ] **Step 2: Write `package.json`**

Create `package.json`:
```json
{
  "name": "kitchen-chaos",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@12.28.0",
  "engines": {
    "node": ">=24"
  },
  "scripts": {
    "postinstall": "node scripts/postinstall.mjs",
    "db:up": "docker compose up -d --wait",
    "db:down": "docker compose down",
    "db:migrate": "prisma migrate dev",
    "dev": "pnpm --parallel --filter @kc/server --filter @kc/web dev",
    "lint": "eslint . && prettier --check .",
    "format": "prettier --write .",
    "typecheck": "pnpm -r typecheck && tsc --noEmit -p tsconfig.json",
    "test": "vitest run",
    "test:integration": "vitest run --config vitest.integration.config.ts",
    "check": "pnpm lint && pnpm typecheck && pnpm test && pnpm test:integration",
    "e2e": "playwright test",
    "build": "pnpm -r --if-present build",
    "start": "pnpm --filter @kc/server start"
  },
  "devDependencies": {
    "@eslint/js": "10.0.1",
    "@types/node": "24.19.4",
    "eslint": "10.16.0",
    "eslint-config-prettier": "10.2.0",
    "globals": "17.15.0",
    "prettier": "3.10.2",
    "prisma": "7.10.1",
    "typescript": "6.0.3",
    "typescript-eslint": "8.75.0",
    "vitest": "5.1.2"
  }
}
```

Notes: `pnpm -r typecheck` runs the `typecheck` script of every workspace package (the root is not included); `tsc -p tsconfig.json` then checks root-level TypeScript files. `test` runs the unit-test projects from `vitest.config.ts` and `test:integration` the database tests from `vitest.integration.config.ts` (both configs are added in Task 2). `e2e` needs Playwright, which Milestone 2 adds.

- [ ] **Step 3: Write `pnpm-workspace.yaml`**

Create `pnpm-workspace.yaml`:
```yaml
packages:
  - "packages/*"
  - "apps/*"

# pnpm runs dependency build scripts only for the packages listed here.
allowBuilds:
  "@prisma/engines": true
  esbuild: true
  prisma: true
```

pnpm 12 stops `pnpm install` with `ERR_PNPM_IGNORED_BUILDS` when a dependency has a build script that is not listed under `allowBuilds`; these three are the ones this milestone needs (esbuild arrives with tsx and Vite in Task 2).

- [ ] **Step 4: Write the TypeScript configs**

Create `tsconfig.base.json`:
```json
{
  "compilerOptions": {
    "target": "ES2023",
    "lib": ["ES2023"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "moduleDetection": "force",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true,
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": []
  }
}
```

Create `tsconfig.json` (root files: Vitest configs, `prisma.config.ts`, and everything under `tests/`):
```json
{
  "extends": "./tsconfig.base.json",
  "compilerOptions": {
    "types": ["node"]
  },
  "include": ["*.ts", "tests/**/*.ts"]
}
```

- [ ] **Step 5: Write the ESLint flat config**

Create `eslint.config.js`:
```js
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
      ".superpowers/**",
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
```

- [ ] **Step 6: Write the Prettier and editor files**

Create `.prettierrc`:
```json
{
  "printWidth": 100,
  "endOfLine": "lf"
}
```

Create `.prettierignore` (Prettier also skips everything in `.gitignore`):
```
pnpm-lock.yaml
apps/server/src/generated/
prisma/migrations/
docs/
```

Create `.editorconfig`:
```ini
root = true

[*]
charset = utf-8
end_of_line = lf
indent_style = space
indent_size = 2
insert_final_newline = true
trim_trailing_whitespace = true

[*.md]
trim_trailing_whitespace = false
```

Create `.gitattributes` (normalises text files to LF in the repository and the working tree):
```
* text=auto eol=lf
*.png binary
*.jpg binary
*.ico binary
```

- [ ] **Step 7: Replace `.gitignore`**

Replace the whole content of `.gitignore` with:
```
# OS / editor
.DS_Store
Thumbs.db
.vscode/
.idea/

# Dependencies and builds
node_modules/
dist/
build/
coverage/
*.tsbuildinfo

# Env
.env
.env.*
!.env.example

# Generated Prisma client
apps/server/src/generated/

# Playwright output
test-results/
playwright-report/
blob-report/
playwright/.cache/

# Local agent workspace
.superpowers/
```

- [ ] **Step 8: Write `scripts/postinstall.mjs`**

Create `scripts/postinstall.mjs`:
```js
// Runs after `pnpm install`: generates the Prisma client into apps/server/src/generated/prisma
// (git-ignored). Skips while prisma/schema.prisma does not exist yet.
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync("prisma/schema.prisma")) {
  execSync("prisma generate", { stdio: "inherit" });
} else {
  console.log("postinstall: prisma/schema.prisma not found, skipping prisma generate.");
}
```

- [ ] **Step 9: Install**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm install
```
Expected: ends with `Done in …s using pnpm v12.28.0`, reports `1 project script ran: . postinstall` (the script prints `postinstall: prisma/schema.prisma not found, skipping prisma generate.`), and creates `pnpm-lock.yaml`. No `ERR_PNPM_IGNORED_BUILDS`. pnpm may print `· 2 dependencies have newer versions: prisma and typescript`; that is expected (they are the pre-release Prisma 8 and TypeScript 7 this plan deliberately avoids). If pnpm adds a `minimumReleaseAgeExclude` entry to `pnpm-workspace.yaml`, a version above is younger than one day: stop and report instead of committing that entry.

- [ ] **Step 10: Lint the empty tree**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm lint; echo "exit $?"
```
Expected output ends with:
```
Checking formatting...
All matched files use Prettier code style!
exit 0
```

- [ ] **Step 11: Check line endings and ignores**

Run:
```bash
cd /e/Project/kitchen-chaos && git ls-files --eol | grep -v "i/lf" ; git check-ignore -v .env .env.local apps/server/src/generated/prisma/client.ts test-results/x playwright-report/x .superpowers/x node_modules/x ; git check-ignore .env.example; echo "env.example ignored? exit $? (1 = not ignored)"
```
Expected: the first command prints nothing (every tracked file is LF); each of the seven `check-ignore -v` paths is printed with the `.gitignore` line that ignores it; the last line says `exit 1 (1 = not ignored)`.

- [ ] **Step 12: Commit**

```bash
cd /e/Project/kitchen-chaos && git add package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json tsconfig.json eslint.config.js .prettierrc .prettierignore .editorconfig .gitattributes .gitignore scripts/postinstall.mjs && git commit -m "Set up the pnpm workspace, TypeScript, ESLint and Prettier" -m "Claude-Session: https://claude.ai/code/session_013QapQ3JW2gWseoepfNXLnN"
```
Expected: one commit with these 12 files. `git status --short` is then empty.

---

### Task 2: Packages

**Difficulty:** easy — all files are given in full; the work is creating them, one install and running the checks.

**Milestone:** 1.2

**Owns (only these paths may change):** `packages/**`, `apps/server/package.json`, `apps/web/package.json`, `vitest.config.ts`, `vitest.integration.config.ts`, `tests/lint/**`, `pnpm-lock.yaml`.

**Files:**
- Create: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/constants.ts`, `packages/shared/src/index.ts`, `packages/shared/src/index.test.ts`
- Create: `packages/game-content/package.json`, `packages/game-content/tsconfig.json`, `packages/game-content/src/index.ts`, `packages/game-content/src/index.test.ts`
- Create: `packages/game-core/package.json`, `packages/game-core/tsconfig.json`, `packages/game-core/src/index.ts`, `packages/game-core/src/index.test.ts`
- Create: `packages/game-renderer/package.json`, `packages/game-renderer/tsconfig.json`, `packages/game-renderer/src/index.ts`, `packages/game-renderer/src/index.test.ts`
- Create: `apps/server/package.json`, `apps/web/package.json` (complete, with every Milestone 1 dependency; their source files come in Tasks 3–5)
- Create: `vitest.config.ts`, `vitest.integration.config.ts`, `tests/lint/import-boundaries.test.ts`
- Modify (by `pnpm install`): `pnpm-lock.yaml`

**Interfaces:**
- Consumes (Task 1): root `package.json` scripts `test`, `typecheck`, `lint`; `tsconfig.base.json`; `tsconfig.json`; `eslint.config.js`; `pnpm-workspace.yaml` (globs `packages/*`, `apps/*`).
- Produces:
  - Workspace packages `@kc/shared`, `@kc/game-content`, `@kc/game-core`, `@kc/game-renderer`, each with `"exports": { ".": "./src/index.ts" }` and a `typecheck` script (`tsc --noEmit`).
  - `@kc/shared` exports `TICK_RATE = 60` from `packages/shared/src/constants.ts` (Task 6 keeps it and adds the rest).
  - `@kc/game-content` exports `DEFAULT_CHEF_ID = "tomato"`; `@kc/game-core` exports `FIXED_DT = 1 / TICK_RATE`; `@kc/game-renderer` exports `TILE_SIZE = 1`.
  - `apps/server/package.json` (`@kc/server`) with scripts `dev` = `tsx watch src/server.ts`, `start` = `tsx src/server.ts`, `typecheck` = `tsc --noEmit`, and all server dependencies.
  - `apps/web/package.json` (`@kc/web`) with scripts `dev` = `vite`, `build` = `vite build`, `preview`, `typecheck`, and all web dependencies.
  - `vitest.config.ts`: one Vitest project per directory in `packages/*` and `apps/*` (project name = the package name, e.g. `@kc/server`), plus the `repo` project for `tests/lint/**/*.test.ts`. Run one project with `pnpm exec vitest run --project <name>`.
  - `vitest.integration.config.ts`: project `integration`, files `tests/integration/**/*.test.ts`, global setup `tests/integration/global-setup.ts` (Task 3 writes it), `DATABASE_URL` set to `TEST_DATABASE_URL` from `.env` (fallback `postgresql://kitchen:kitchen@localhost:5432/kitchen_chaos_test`), `NODE_ENV=test`, files run one at a time.

- [ ] **Step 1: Write the Vitest configs**

Create `vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";

// Unit tests: one Vitest project per workspace package, plus the repo-level lint tests.
// Integration tests (tests/integration) have their own config: vitest.integration.config.ts.
export default defineConfig({
  test: {
    projects: [
      "packages/*",
      "apps/*",
      {
        test: {
          name: "repo",
          include: ["tests/lint/**/*.test.ts"],
        },
      },
    ],
  },
});
```

Create `vitest.integration.config.ts` (used from Task 3 on; nothing runs it in this task):
```ts
import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

// Integration tests run against the kitchen_chaos_test database (TEST_DATABASE_URL).
// tests/integration/global-setup.ts applies the migrations to it before any test runs.
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? "postgresql://kitchen:kitchen@localhost:5432/kitchen_chaos_test";

export default defineConfig({
  test: {
    name: "integration",
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/global-setup.ts"],
    fileParallelism: false,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: testDatabaseUrl,
    },
  },
});
```

- [ ] **Step 2: Write the four package manifests and tsconfigs**

Create `packages/shared/package.json`:
```json
{
  "name": "@kc/shared",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "zod": "4.6.7"
  }
}
```

Create `packages/game-content/package.json`:
```json
{
  "name": "@kc/game-content",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@kc/shared": "workspace:*"
  }
}
```

Create `packages/game-core/package.json`:
```json
{
  "name": "@kc/game-core",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@kc/game-content": "workspace:*",
    "@kc/shared": "workspace:*"
  }
}
```

Create `packages/game-renderer/package.json`:
```json
{
  "name": "@kc/game-renderer",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@kc/game-content": "workspace:*"
  }
}
```

Create the same `tsconfig.json` in each of the four packages: `packages/shared/tsconfig.json`, `packages/game-content/tsconfig.json`, `packages/game-core/tsconfig.json`, `packages/game-renderer/tsconfig.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "include": ["src"]
}
```

- [ ] **Step 3: Write the two app manifests**

These hold every dependency the server and web tasks (Tasks 3, 4, 5) need, because those tasks may not install anything. Do not create any other file under `apps/` in this task.

Create `apps/server/package.json`:
```json
{
  "name": "@kc/server",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "start": "tsx src/server.ts",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@kc/game-content": "workspace:*",
    "@kc/game-core": "workspace:*",
    "@kc/shared": "workspace:*",
    "@prisma/adapter-pg": "7.10.1",
    "@prisma/client": "7.10.1",
    "express": "5.3.0",
    "helmet": "9.0.0",
    "socket.io": "4.8.4",
    "socket.io-msgpack-parser": "3.0.2",
    "zod": "4.6.7"
  },
  "devDependencies": {
    "@types/express": "5.0.6",
    "socket.io-client": "4.8.4",
    "tsx": "4.23.15"
  }
}
```

Create `apps/web/package.json`:
```json
{
  "name": "@kc/web",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@kc/game-content": "workspace:*",
    "@kc/game-core": "workspace:*",
    "@kc/game-renderer": "workspace:*",
    "@kc/shared": "workspace:*",
    "@react-three/fiber": "9.8.2",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "three": "0.187.0",
    "zustand": "5.1.0"
  },
  "devDependencies": {
    "@types/react": "19.3.3",
    "@types/react-dom": "19.3.0",
    "@types/three": "0.187.0",
    "@vitejs/plugin-react": "6.3.1",
    "vite": "8.4.2"
  }
}
```

- [ ] **Step 4: Install (the last install of the milestone)**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm install
```
Expected: ends with `Done in …s using pnpm v12.28.0`, lists `2 dependencies were built: esbuild@0.28.2 and prisma@7.10.1` (or reports them as cached), no `ERR_PNPM_IGNORED_BUILDS`, and `pnpm-lock.yaml` changes. `pnpm-workspace.yaml` must not change (check with `git diff --stat pnpm-workspace.yaml`: no output). If pnpm added a `minimumReleaseAgeExclude` entry, stop and report.

- [ ] **Step 5: Write the failing smoke tests**

Create `packages/shared/src/index.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { TICK_RATE } from "./index";

describe("@kc/shared", () => {
  it("exports the simulation tick rate", () => {
    expect(TICK_RATE).toBe(60);
  });
});
```

Create `packages/game-content/src/index.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { DEFAULT_CHEF_ID } from "./index";

describe("@kc/game-content", () => {
  it("exports the default chef id", () => {
    expect(DEFAULT_CHEF_ID).toBe("tomato");
  });
});
```

Create `packages/game-core/src/index.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { FIXED_DT } from "./index";

describe("@kc/game-core", () => {
  it("derives the fixed step from the shared tick rate", () => {
    expect(FIXED_DT).toBeCloseTo(1 / 60, 12);
  });
});
```

Create `packages/game-renderer/src/index.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { TILE_SIZE } from "./index";

describe("@kc/game-renderer", () => {
  it("uses one world unit per tile", () => {
    expect(TILE_SIZE).toBe(1);
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm test
```
Expected: FAIL. Four failed suites, each with `Error: Cannot find module './index' imported from …/src/index.test.ts`.

- [ ] **Step 6: Write the package entry points**

Create `packages/shared/src/constants.ts`:
```ts
/** Simulation ticks per second, on the server and in client prediction. */
export const TICK_RATE = 60;
```

Create `packages/shared/src/index.ts`:
```ts
export * from "./constants";
```

Create `packages/game-content/src/index.ts`:
```ts
/** The chef preset a new player starts with (matches the database default). */
export const DEFAULT_CHEF_ID = "tomato";
```

Create `packages/game-core/src/index.ts` (imports `@kc/shared`, which proves workspace resolution works):
```ts
import { TICK_RATE } from "@kc/shared";

/** Length of one fixed simulation step, in seconds. */
export const FIXED_DT = 1 / TICK_RATE;
```

Create `packages/game-renderer/src/index.ts`:
```ts
/** One level tile is one world unit. */
export const TILE_SIZE = 1;
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm test
```
Expected: PASS — `Test Files  4 passed (4)`, `Tests  4 passed (4)`.

- [ ] **Step 7: Add the import-boundary test**

This test runs ESLint (with the config from Task 1) on probe snippets, so the architecture rules are checked by `pnpm test`.

Create `tests/lint/import-boundaries.test.ts`:
```ts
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
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run --project repo
```
Expected: PASS — `Tests  25 passed (25)`. This test checks the rules already written in `eslint.config.js` (Task 1), so it passes at once. If any case fails, do not change `eslint.config.js` (Task 1 owns it): stop and report which case failed.

- [ ] **Step 8: Run the checks for this task**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm test && pnpm --filter "./packages/*" typecheck && pnpm exec tsc --noEmit -p tsconfig.json && pnpm lint; echo "exit $?"
```
Expected: `Test Files  5 passed (5)`, `Tests  29 passed (29)`; four `typecheck: Done` lines; no output from the root `tsc`; `All matched files use Prettier code style!`; `exit 0`.

The full `pnpm typecheck` is not run here on purpose: `@kc/server` and `@kc/web` have no `tsconfig.json` or sources until Tasks 4 and 5, so `tsc` in those folders would fail with "No inputs were found". Task 7 runs the full check.

- [ ] **Step 9: Commit**

```bash
cd /e/Project/kitchen-chaos && git add packages/shared packages/game-content packages/game-core packages/game-renderer apps/server/package.json apps/web/package.json vitest.config.ts vitest.integration.config.ts tests/lint/import-boundaries.test.ts pnpm-lock.yaml && git commit -m "Add the four workspace packages, app manifests and Vitest projects" -m "Claude-Session: https://claude.ai/code/session_013QapQ3JW2gWseoepfNXLnN"
```
Expected: one commit; `git status --short` is empty afterwards.

---

### Task 3: Database

**Difficulty:** medium — Docker, a Prisma 7 migration with hand-added SQL, the driver adapter and a real database test have to fit together.

**Milestone:** 1.3

**Runs in parallel with Tasks 4, 5 and 6 in the same working tree.**

**Owns (only these paths may change):** `docker-compose.yml`, `docker/**`, `.env.example`, `prisma.config.ts`, `prisma/**`, `apps/server/src/db/**`, `tests/integration/global-setup.ts`, `tests/integration/database.test.ts`. It also writes two git-ignored things: `.env` (copied from `.env.example`) and the generated client in `apps/server/src/generated/prisma/`.

**Rules for a parallel task:** Do not run `pnpm install`, `pnpm add`, or edit any `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, root config file or `.gitignore`: every dependency is already installed. Do not run the whole-repo `pnpm check`, `pnpm lint` or `pnpm typecheck`: other tasks' files are half-written. Use the scoped commands in the steps. If a command reports errors only in files outside your paths, they belong to another task: ignore them.

**Files:**
- Create: `docker-compose.yml`, `docker/postgres-init/01-create-test-db.sql`, `.env.example`
- Create: `prisma/schema.prisma`, `prisma.config.ts`
- Create (by Prisma, then edited): `prisma/migrations/<timestamp>_init/migration.sql`, `prisma/migrations/migration_lock.toml`
- Create: `apps/server/src/db/prisma.ts`
- Create: `tests/integration/global-setup.ts`, `tests/integration/database.test.ts`

**Interfaces:**
- Consumes (Tasks 1–2): root scripts `db:up` (`docker compose up -d --wait`), `db:migrate` (`prisma migrate dev`), `test:integration` (`vitest run --config vitest.integration.config.ts`); root devDependency `prisma` 7.10.1; `@kc/server` dependencies `@prisma/client` 7.10.1 and `@prisma/adapter-pg` 7.10.1 (installed); `vitest.integration.config.ts`, which sets `DATABASE_URL` to the test database for every integration test and calls `tests/integration/global-setup.ts`; `scripts/postinstall.mjs`, which runs `prisma generate` on later installs once `prisma/schema.prisma` exists.
- Produces:
  - Compose service `postgres` (`postgres:17-alpine`, project `kitchen-chaos`, host `127.0.0.1:5432`, user/password `kitchen`/`kitchen`, volume `pgdata`) with databases `kitchen_chaos` and `kitchen_chaos_test`.
  - `.env.example` keys: `DATABASE_URL`, `TEST_DATABASE_URL`, `PORT`, `NODE_ENV`.
  - `prisma/schema.prisma` exactly as database-schema.md §2; the generated client at `apps/server/src/generated/prisma` (import `PrismaClient` from `apps/server/src/generated/prisma/client`).
  - The first migration, including the 10 check constraints of database-schema.md §3.
  - `apps/server/src/db/prisma.ts`: `export function createPrismaClient(databaseUrl: string): PrismaClient` and `export type { PrismaClient }`.
  - `tests/integration/global-setup.ts`: `export function setup(project: TestProject): void` — runs `prisma migrate deploy` against the test database before integration tests.
  - Later milestones' integration tests import `createPrismaClient` from `../../apps/server/src/db/prisma` and use `process.env.DATABASE_URL` (already the test database).

- [ ] **Step 1: Write the Compose file and the init script**

Create `docker-compose.yml`:
```yaml
name: kitchen-chaos

services:
  postgres:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: kitchen
      POSTGRES_PASSWORD: kitchen
      POSTGRES_DB: kitchen_chaos
    ports:
      - "127.0.0.1:5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
      - ./docker/postgres-init:/docker-entrypoint-initdb.d:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U kitchen -d kitchen_chaos"]
      interval: 2s
      timeout: 5s
      retries: 30

volumes:
  pgdata:
```

The health check connects over TCP (`-h 127.0.0.1`) on purpose: while the image runs its init scripts, PostgreSQL listens only on a Unix socket, so a socket-based check would report healthy before `kitchen_chaos_test` exists.

Create `docker/postgres-init/01-create-test-db.sql`:
```sql
-- Runs once, when the Compose volume is first created.
-- The development database (kitchen_chaos) is created by POSTGRES_DB.
CREATE DATABASE kitchen_chaos_test;
```

- [ ] **Step 2: Write `.env.example` and a local `.env`**

Create `.env.example`:
```dotenv
# Copy this file to .env for local development: cp .env.example .env
# These values match docker-compose.yml. They are for local development only.

# Development database (pnpm db:migrate, pnpm dev)
DATABASE_URL=postgresql://kitchen:kitchen@localhost:5432/kitchen_chaos

# Test database (pnpm test:integration)
TEST_DATABASE_URL=postgresql://kitchen:kitchen@localhost:5432/kitchen_chaos_test

# Server
PORT=3000
NODE_ENV=development
```

Run:
```bash
cd /e/Project/kitchen-chaos && cp .env.example .env && git check-ignore .env
```
Expected: prints `.env` (it is ignored and will not be committed).

- [ ] **Step 3: Start PostgreSQL and check both databases exist**

Run:
```bash
cd /e/Project/kitchen-chaos && docker info --format '{{.ServerVersion}}' && pnpm db:up && docker compose exec -T postgres psql -U kitchen -d kitchen_chaos -Atc "select datname from pg_database where datname like 'kitchen%' order by 1"
```
Expected: the Docker version (if `docker info` fails, Docker Desktop is not running: start it and retry), then `Container kitchen-chaos-postgres-1 Healthy`, then:
```
kitchen_chaos
kitchen_chaos_test
```
If `kitchen_chaos_test` is missing, the volume existed before the init script was added: run `docker compose down -v` (deletes local data) and `pnpm db:up` again.

- [ ] **Step 4: Write the Prisma schema and config**

Create `prisma/schema.prisma` (copied exactly from database-schema.md §2):
```prisma
// Prisma 7 layout: the generated client is written into the server app, the
// connection URL lives in prisma.config.ts (read from DATABASE_URL), and the
// client connects through the pg driver adapter (@prisma/adapter-pg).
generator client {
  provider = "prisma-client"
  output   = "../apps/server/src/generated/prisma"
}

datasource db {
  provider = "postgresql"
}

model User {
  id            String   @id @default(uuid()) @db.Uuid
  /// As typed by the user (3–20 chars: letters, digits, underscore).
  username      String   @db.VarChar(20)
  /// Lowercased copy. Uniqueness is case-insensitive.
  usernameLower String   @unique @db.VarChar(20)
  /// Stored lowercased and trimmed.
  email         String   @unique @db.VarChar(254)
  /// Argon2id PHC string. Never a plaintext password.
  passwordHash  String
  createdAt     DateTime @default(now()) @db.Timestamptz(3)
  updatedAt     DateTime @updatedAt @db.Timestamptz(3)

  profile       PlayerProfile?
  settings      PlayerSettings?
  sessions      Session[]
  participations MatchParticipant[]
  levelProgress LevelProgress[]
}

model PlayerProfile {
  userId          String   @id @db.Uuid
  displayName     String   @db.VarChar(24)
  /// Chef preset id from game-content, e.g. "tomato".
  chefId          String   @default("tomato") @db.VarChar(32)

  // Lifetime statistics, updated once per finished match.
  matchesPlayed   Int      @default(0)
  ordersCompleted Int      @default(0)
  ordersFailed    Int      @default(0)
  totalScore      Int      @default(0)
  bestScore       Int      @default(0)
  /// Sum of each level's highest star rating.
  totalStars      Int      @default(0)

  /// Free-form profile preferences (e.g. favourite level). Validated by zod.
  preferences     Json     @default("{}")
  updatedAt       DateTime @updatedAt @db.Timestamptz(3)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model PlayerSettings {
  userId      String   @id @db.Uuid
  /// { master: 0..1, music: 0..1, sfx: 0..1 }
  audio       Json     @default("{\"master\":0.8,\"music\":0.6,\"sfx\":0.9}")
  /// { quality: "low" | "medium" | "high" }
  graphics    Json     @default("{\"quality\":\"medium\"}")
  /// { moveUp: "KeyW", ..., interact: "KeyE", ... }. Empty = defaults.
  keyBindings Json     @default("{}")
  /// "en" | "vi"
  language    String   @default("en") @db.VarChar(5)
  updatedAt   DateTime @updatedAt @db.Timestamptz(3)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model Session {
  id         String   @id @default(uuid()) @db.Uuid
  /// SHA-256 (hex) of the cookie token. The raw token is never stored.
  tokenHash  String   @unique @db.Char(64)
  userId     String   @db.Uuid
  createdAt  DateTime @default(now()) @db.Timestamptz(3)
  lastUsedAt DateTime @default(now()) @db.Timestamptz(3)
  expiresAt  DateTime @db.Timestamptz(3)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([expiresAt])
}

model Match {
  /// Random UUID chosen by the server when the match STARTS, not when it is
  /// saved. That makes saving idempotent: the same match can only insert once.
  id              String   @id @db.Uuid
  /// Level id from game-content, e.g. "starter-kitchen".
  levelId         String   @db.VarChar(48)
  playerCount     Int      @db.SmallInt
  startedAt       DateTime @db.Timestamptz(3)
  endedAt         DateTime @db.Timestamptz(3)
  finalScore      Int
  stars           Int      @db.SmallInt
  ordersCompleted Int
  ordersFailed    Int
  tipsTotal       Int      @default(0)
  bestCombo       Int      @default(1) @db.SmallInt

  participants MatchParticipant[]

  @@index([levelId, finalScore(sort: Desc)])
  @@index([endedAt(sort: Desc)])
}

model MatchParticipant {
  matchId          String  @db.Uuid
  userId           String  @db.Uuid
  slot             Int     @db.SmallInt
  chefId           String  @db.VarChar(32)

  // Per-player statistics for the match.
  ordersDelivered  Int     @default(0)
  itemsChopped     Int     @default(0)
  itemsCooked      Int     @default(0)
  dishesWashed     Int     @default(0)
  itemsThrown      Int     @default(0)
  /// True if this was the player's best score on this level so far.
  personalBest     Boolean @default(false)

  match Match @relation(fields: [matchId], references: [id], onDelete: Cascade)
  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([matchId, userId])
  @@unique([matchId, slot])
  @@index([userId, matchId])
}

model LevelProgress {
  userId           String   @db.Uuid
  levelId          String   @db.VarChar(48)
  bestScore        Int      @default(0)
  bestStars        Int      @default(0) @db.SmallInt
  matchesCompleted Int      @default(0)
  updatedAt        DateTime @updatedAt @db.Timestamptz(3)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, levelId])
}
```

Create `prisma.config.ts` (Prisma 7 reads the connection URL from here, not from the schema):
```ts
import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Load .env for local development. In production the variables come from the environment.
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL ?? "",
  },
});
```

`process.loadEnvFile` never overrides a variable that is already set, so a `DATABASE_URL` passed on the command line (as the integration test setup does) wins over `.env`. The `?? ""` fallback lets `prisma generate` run without any `.env` (it needs no database).

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec prisma validate && pnpm exec prisma generate && ls apps/server/src/generated/prisma
```
Expected: `The schema at prisma\schema.prisma is valid 🚀`, then `✔ Generated Prisma Client (7.10.1) to .\apps\server\src\generated\prisma`, then a listing that includes `client.ts`, `models.ts`, `enums.ts`, `browser.ts`, `commonInputTypes.ts`, `internal` and `models`. This folder is git-ignored.

- [ ] **Step 5: Create the first migration and add the check constraints**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec prisma migrate dev --create-only --name init && ls prisma/migrations
```
Expected: Prisma prints the datasource line (`PostgreSQL database "kitchen_chaos", schema "public" at "localhost:5432"`) and creates `prisma/migrations/<timestamp>_init/migration.sql` and `prisma/migrations/migration_lock.toml`, without applying anything. (`<timestamp>` is the current UTC time, such as `20261210153749`.)

Open `prisma/migrations/<timestamp>_init/migration.sql` and append this block at the end of the file (after the last `-- AddForeignKey` statement, separated by one blank line):
```sql
-- Check constraints (database-schema.md §3). Prisma can't express these, so they are added by hand.
ALTER TABLE "Match"
  ADD CONSTRAINT match_player_count_chk CHECK ("playerCount" BETWEEN 2 AND 4),
  ADD CONSTRAINT match_stars_chk        CHECK ("stars" BETWEEN 0 AND 3),
  ADD CONSTRAINT match_score_chk        CHECK ("finalScore" >= 0),
  ADD CONSTRAINT match_orders_chk       CHECK ("ordersCompleted" >= 0 AND "ordersFailed" >= 0),
  ADD CONSTRAINT match_time_chk         CHECK ("endedAt" >= "startedAt");

ALTER TABLE "MatchParticipant"
  ADD CONSTRAINT participant_slot_chk CHECK ("slot" BETWEEN 0 AND 3);

ALTER TABLE "LevelProgress"
  ADD CONSTRAINT progress_stars_chk CHECK ("bestStars" BETWEEN 0 AND 3),
  ADD CONSTRAINT progress_score_chk CHECK ("bestScore" >= 0);

ALTER TABLE "User"
  ADD CONSTRAINT user_username_lower_chk CHECK ("usernameLower" = lower("username")),
  ADD CONSTRAINT user_email_lower_chk    CHECK ("email" = lower("email"));
```

The complete file must then be exactly this (Prisma 7.10.1 generates everything above the `-- Check constraints` comment; if your generated part differs, stop and report):
```sql
-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "username" VARCHAR(20) NOT NULL,
    "usernameLower" VARCHAR(20) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerProfile" (
    "userId" UUID NOT NULL,
    "displayName" VARCHAR(24) NOT NULL,
    "chefId" VARCHAR(32) NOT NULL DEFAULT 'tomato',
    "matchesPlayed" INTEGER NOT NULL DEFAULT 0,
    "ordersCompleted" INTEGER NOT NULL DEFAULT 0,
    "ordersFailed" INTEGER NOT NULL DEFAULT 0,
    "totalScore" INTEGER NOT NULL DEFAULT 0,
    "bestScore" INTEGER NOT NULL DEFAULT 0,
    "totalStars" INTEGER NOT NULL DEFAULT 0,
    "preferences" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PlayerProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "PlayerSettings" (
    "userId" UUID NOT NULL,
    "audio" JSONB NOT NULL DEFAULT '{"master":0.8,"music":0.6,"sfx":0.9}',
    "graphics" JSONB NOT NULL DEFAULT '{"quality":"medium"}',
    "keyBindings" JSONB NOT NULL DEFAULT '{}',
    "language" VARCHAR(5) NOT NULL DEFAULT 'en',
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PlayerSettings_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Match" (
    "id" UUID NOT NULL,
    "levelId" VARCHAR(48) NOT NULL,
    "playerCount" SMALLINT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3) NOT NULL,
    "finalScore" INTEGER NOT NULL,
    "stars" SMALLINT NOT NULL,
    "ordersCompleted" INTEGER NOT NULL,
    "ordersFailed" INTEGER NOT NULL,
    "tipsTotal" INTEGER NOT NULL DEFAULT 0,
    "bestCombo" SMALLINT NOT NULL DEFAULT 1,

    CONSTRAINT "Match_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchParticipant" (
    "matchId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "slot" SMALLINT NOT NULL,
    "chefId" VARCHAR(32) NOT NULL,
    "ordersDelivered" INTEGER NOT NULL DEFAULT 0,
    "itemsChopped" INTEGER NOT NULL DEFAULT 0,
    "itemsCooked" INTEGER NOT NULL DEFAULT 0,
    "dishesWashed" INTEGER NOT NULL DEFAULT 0,
    "itemsThrown" INTEGER NOT NULL DEFAULT 0,
    "personalBest" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "MatchParticipant_pkey" PRIMARY KEY ("matchId","userId")
);

-- CreateTable
CREATE TABLE "LevelProgress" (
    "userId" UUID NOT NULL,
    "levelId" VARCHAR(48) NOT NULL,
    "bestScore" INTEGER NOT NULL DEFAULT 0,
    "bestStars" SMALLINT NOT NULL DEFAULT 0,
    "matchesCompleted" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LevelProgress_pkey" PRIMARY KEY ("userId","levelId")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_usernameLower_key" ON "User"("usernameLower");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "Match_levelId_finalScore_idx" ON "Match"("levelId", "finalScore" DESC);

-- CreateIndex
CREATE INDEX "Match_endedAt_idx" ON "Match"("endedAt" DESC);

-- CreateIndex
CREATE INDEX "MatchParticipant_userId_matchId_idx" ON "MatchParticipant"("userId", "matchId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchParticipant_matchId_slot_key" ON "MatchParticipant"("matchId", "slot");

-- AddForeignKey
ALTER TABLE "PlayerProfile" ADD CONSTRAINT "PlayerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerSettings" ADD CONSTRAINT "PlayerSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchParticipant" ADD CONSTRAINT "MatchParticipant_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchParticipant" ADD CONSTRAINT "MatchParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LevelProgress" ADD CONSTRAINT "LevelProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Check constraints (database-schema.md §3). Prisma can't express these, so they are added by hand.
ALTER TABLE "Match"
  ADD CONSTRAINT match_player_count_chk CHECK ("playerCount" BETWEEN 2 AND 4),
  ADD CONSTRAINT match_stars_chk        CHECK ("stars" BETWEEN 0 AND 3),
  ADD CONSTRAINT match_score_chk        CHECK ("finalScore" >= 0),
  ADD CONSTRAINT match_orders_chk       CHECK ("ordersCompleted" >= 0 AND "ordersFailed" >= 0),
  ADD CONSTRAINT match_time_chk         CHECK ("endedAt" >= "startedAt");

ALTER TABLE "MatchParticipant"
  ADD CONSTRAINT participant_slot_chk CHECK ("slot" BETWEEN 0 AND 3);

ALTER TABLE "LevelProgress"
  ADD CONSTRAINT progress_stars_chk CHECK ("bestStars" BETWEEN 0 AND 3),
  ADD CONSTRAINT progress_score_chk CHECK ("bestScore" >= 0);

ALTER TABLE "User"
  ADD CONSTRAINT user_username_lower_chk CHECK ("usernameLower" = lower("username")),
  ADD CONSTRAINT user_email_lower_chk    CHECK ("email" = lower("email"));
```

`prisma/migrations/migration_lock.toml` must contain:
```toml
# Please do not edit this file manually
# It should be added in your version-control system (e.g., Git)
provider = "postgresql"
```

- [ ] **Step 6: Apply the migration to the development database**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm db:migrate && pnpm db:migrate && docker compose exec -T postgres psql -U kitchen -d kitchen_chaos -Atc "select conname from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace order by 1"
```
Expected: the first run prints ``Applying migration `<timestamp>_init` `` and `Your database is now in sync with your schema.`; the second prints `Already in sync, no schema change or pending migration was found.` (so the hand-written constraints cause no drift); then these 10 lines:
```
match_orders_chk
match_player_count_chk
match_score_chk
match_stars_chk
match_time_chk
participant_slot_chk
progress_score_chk
progress_stars_chk
user_email_lower_chk
user_username_lower_chk
```
Prisma sometimes prints an "Update available 7.10.1 -> 8.x" box: ignore it (8.x is a pre-release; this project stays on 7.x).

- [ ] **Step 7: Write the integration-test setup and the failing database test**

Create `tests/integration/global-setup.ts`:
```ts
import { execSync } from "node:child_process";
import type { TestProject } from "vitest/node";

/** Applies every migration to the test database before the integration tests run. */
export function setup(project: TestProject): void {
  const databaseUrl = project.config.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set for the integration tests.");
  }
  execSync("pnpm exec prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
}
```

Create `tests/integration/database.test.ts`:
```ts
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createPrismaClient } from "../../apps/server/src/db/prisma";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set for the integration tests.");
}
const prisma = createPrismaClient(databaseUrl);

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "MatchParticipant", "Match", "LevelProgress", "Session", "PlayerSettings", "PlayerProfile", "User" CASCADE',
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

const alice = {
  username: "Alice_01",
  usernameLower: "alice_01",
  email: "alice@example.com",
  passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2g",
};

describe("database", () => {
  it("inserts a user and reads it back", async () => {
    const created = await prisma.user.create({ data: alice });
    const found = await prisma.user.findUnique({ where: { usernameLower: "alice_01" } });
    expect(found).not.toBeNull();
    expect(found?.id).toBe(created.id);
    expect(found?.username).toBe("Alice_01");
    expect(found?.email).toBe("alice@example.com");
  });

  it("rejects a second user whose username differs only in letter case", async () => {
    await prisma.user.create({ data: alice });
    await expect(
      prisma.user.create({
        data: { ...alice, username: "ALICE_01", email: "other@example.com" },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("enforces the raw-SQL check constraints", async () => {
    await expect(
      prisma.user.create({ data: { ...alice, usernameLower: "someone_else" } }),
    ).rejects.toThrow(/user_username_lower_chk/);
    await expect(
      prisma.match.create({
        data: {
          id: "00000000-0000-4000-8000-000000000001",
          levelId: "starter-kitchen",
          playerCount: 5,
          startedAt: new Date("2026-01-01T10:00:00Z"),
          endedAt: new Date("2026-01-01T10:04:00Z"),
          finalScore: 100,
          stars: 1,
          ordersCompleted: 5,
          ordersFailed: 0,
        },
      }),
    ).rejects.toThrow(/match_player_count_chk/);
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm test:integration
```
Expected: the global setup applies the migration to `kitchen_chaos_test` (`Applying migration` … `All migrations have been successfully applied.`), then FAIL: `Error: Cannot find module '../../apps/server/src/db/prisma' imported from …/tests/integration/database.test.ts`.

- [ ] **Step 8: Write the Prisma client factory**

Create `apps/server/src/db/prisma.ts`:
```ts
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

export type { PrismaClient };

/** Creates a Prisma client that connects through the pg driver adapter. */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  return new PrismaClient({ adapter });
}
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm test:integration
```
Expected: `No pending migrations to apply.`, then PASS — `Test Files  1 passed (1)`, `Tests  3 passed (3)`.

- [ ] **Step 9: Type-check and lint this task's files**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec tsc --noEmit -p tsconfig.json && pnpm exec eslint prisma.config.ts apps/server/src/db tests/integration && pnpm exec prettier --check docker-compose.yml prisma.config.ts apps/server/src/db tests/integration; echo "exit $?"
```
Expected: no output from `tsc` (the root tsconfig checks `prisma.config.ts` and `tests/**`, and follows the test's import into `apps/server/src/db/prisma.ts` and the generated client), no ESLint output, `All matched files use Prettier code style!`, `exit 0`. (`.env.example`, `prisma/schema.prisma` and the SQL files are not listed because Prettier has no parser for them; the repo-wide `pnpm lint` skips them the same way.)

- [ ] **Step 10: Commit**

```bash
cd /e/Project/kitchen-chaos && git add docker-compose.yml docker/postgres-init/01-create-test-db.sql .env.example prisma.config.ts prisma/schema.prisma prisma/migrations apps/server/src/db/prisma.ts tests/integration/global-setup.ts tests/integration/database.test.ts && git commit -m "Add PostgreSQL Compose service, Prisma schema, first migration and DB test" -m "Claude-Session: https://claude.ai/code/session_013QapQ3JW2gWseoepfNXLnN"
```
If `git add` or `git commit` fails because `.git/index.lock` exists, another task is committing: wait 5 seconds and retry (up to 10 times); never delete the lock. Expected: one commit with these files; `.env` and `apps/server/src/generated/` are not in it (`git show --stat HEAD` to check).

---

### Task 4: Server skeleton

**Difficulty:** medium — three modules with real HTTP and Socket.IO tests, an ESM entry point, and parallel-work constraints.

**Milestone:** 1.4

**Runs in parallel with Tasks 3, 5 and 6 in the same working tree.**

**Owns (only these paths may change):** `apps/server/**` except `apps/server/package.json` (Task 2), `apps/server/src/db/**` (Task 3) and `apps/server/src/generated/**` (generated by Task 3).

**Rules for a parallel task:** Do not run `pnpm install`, `pnpm add`, or edit any `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, root config file or `.gitignore`: every dependency is already installed. Do not run the whole-repo `pnpm check`, `pnpm lint` or `pnpm typecheck`: other tasks' files are half-written. Use the scoped commands in the steps. If a command reports errors only in files outside your paths, they belong to another task: ignore them. In particular, `apps/server/src/db/prisma.ts` and `apps/server/src/generated/` are written by Task 3 while you work; this task does not import them.

**This task needs no database and nothing from Task 3.** The health and Socket.IO tests start the real server on a random free port, next to the code (`apps/server/src/*.test.ts`), so they run in `pnpm test` without PostgreSQL. (The database integration tests are Task 3's, in `tests/integration/`.)

**Files:**
- Create: `apps/server/tsconfig.json`
- Create: `apps/server/src/config/env.ts`, `apps/server/src/config/env.test.ts`
- Create: `apps/server/src/app.ts`, `apps/server/src/app.test.ts`
- Create: `apps/server/src/server.ts`, `apps/server/src/server.test.ts`

**Interfaces:**
- Consumes (Task 2): `apps/server/package.json` (`@kc/server`) with scripts `dev` = `tsx watch src/server.ts`, `start` = `tsx src/server.ts`, `typecheck` = `tsc --noEmit`, and installed dependencies `express` 5.3.0, `helmet` 9.0.0, `socket.io` 4.8.4, `socket.io-msgpack-parser` 3.0.2, `zod` 4.6.7; devDependencies `@types/express`, `socket.io-client` 4.8.4, `tsx`. Vitest project `@kc/server` (from `vitest.config.ts`). `tsconfig.base.json` at the repo root.
- Produces (binding for later milestones):
  - `apps/server/src/config/env.ts`: `export type Env = { NODE_ENV: "development" | "test" | "production"; PORT: number; DATABASE_URL: string }` (inferred from a zod schema) and `export function parseEnv(source: Record<string, string | undefined>): Env` — throws `Error("Invalid environment: …")` naming every bad variable. Defaults: `NODE_ENV` `development`, `PORT` `3000`. `DATABASE_URL` is required and must start with `postgres://` or `postgresql://`.
  - `apps/server/src/app.ts`: `export const JSON_BODY_LIMIT = "16kb"` and `export function createApp(): Express` — `helmet()`, `express.json({ limit: "16kb" })`, `GET /api/health` → `200 { ok: true }`.
  - `apps/server/src/server.ts`: `export interface RunningServer { httpServer: http.Server; io: socket.io Server; port: number; close(): Promise<void> }` and `export async function startServer(port: number, host?: string): Promise<RunningServer>` — Express and Socket.IO on one HTTP server; Socket.IO with `parser: socket.io-msgpack-parser`, `transports: ["websocket"]`, `serveClient: false`. When run as the entry file (`import.meta.main`), it loads the repo-root `.env` if present, validates with `parseEnv(process.env)` and listens on `PORT`.
  - A Socket.IO client must connect with `{ transports: ["websocket"], parser: msgpackParser }` (`import * as msgpackParser from "socket.io-msgpack-parser"`).

- [ ] **Step 1: Write the server tsconfig**

Create `apps/server/tsconfig.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "types": ["node"]
  },
  "include": ["src"]
}
```

- [ ] **Step 2: Write the failing env test**

Create `apps/server/src/config/env.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { parseEnv } from "./env";

const DATABASE_URL = "postgresql://kitchen:kitchen@localhost:5432/kitchen_chaos";

describe("parseEnv", () => {
  it("applies defaults for NODE_ENV and PORT", () => {
    expect(parseEnv({ DATABASE_URL })).toEqual({
      NODE_ENV: "development",
      PORT: 3000,
      DATABASE_URL,
    });
  });

  it("reads PORT as a number", () => {
    expect(parseEnv({ DATABASE_URL, PORT: "4100" }).PORT).toBe(4100);
  });

  it("accepts test and production as NODE_ENV", () => {
    expect(parseEnv({ DATABASE_URL, NODE_ENV: "test" }).NODE_ENV).toBe("test");
    expect(parseEnv({ DATABASE_URL, NODE_ENV: "production" }).NODE_ENV).toBe("production");
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  it("rejects a DATABASE_URL that is not a postgresql URL", () => {
    expect(() => parseEnv({ DATABASE_URL: "mysql://localhost/db" })).toThrow(/DATABASE_URL/);
  });

  it("rejects a PORT that is not a valid port number", () => {
    expect(() => parseEnv({ DATABASE_URL, PORT: "70000" })).toThrow(/PORT/);
    expect(() => parseEnv({ DATABASE_URL, PORT: "abc" })).toThrow(/PORT/);
  });

  it("rejects an unknown NODE_ENV", () => {
    expect(() => parseEnv({ DATABASE_URL, NODE_ENV: "staging" })).toThrow(/NODE_ENV/);
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run apps/server/src/config
```
Expected: FAIL — `Error: Cannot find module './env' imported from …/apps/server/src/config/env.test.ts`.

- [ ] **Step 3: Implement `config/env.ts`**

Create `apps/server/src/config/env.ts`:
```ts
import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "DATABASE_URL must be a postgresql:// connection URL"),
});

/** The server's validated configuration. */
export type Env = z.infer<typeof EnvSchema>;

/**
 * Validates environment variables. Throws one error listing every problem.
 * Pass `process.env` in production code and a plain object in tests.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment: ${problems}`);
  }
  return result.data;
}
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run apps/server/src/config
```
Expected: PASS — `Tests  7 passed (7)`.

- [ ] **Step 4: Write the failing app test**

Create `apps/server/src/app.test.ts`:
```ts
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = createApp();
  app.post("/api/test-echo", (req, res) => {
    res.json({ received: req.body as unknown });
  });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

describe("createApp", () => {
  it("GET /api/health returns 200 { ok: true }", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/application\/json/);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("sets helmet security headers", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-powered-by")).toBeNull();
  });

  it("parses a JSON body up to 16 kB", async () => {
    const response = await fetch(`${baseUrl}/api/test-echo`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "a".repeat(15_000) }),
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { received: { text: string } }).received.text).toHaveLength(
      15_000,
    );
  });

  it("rejects a JSON body over 16 kB with 413", async () => {
    const response = await fetch(`${baseUrl}/api/test-echo`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "a".repeat(17_000) }),
    });
    expect(response.status).toBe(413);
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run apps/server/src/app.test.ts
```
Expected: FAIL — `Error: Cannot find module './app' imported from …/apps/server/src/app.test.ts`.

- [ ] **Step 5: Implement `app.ts`**

Create `apps/server/src/app.ts`:
```ts
import express, { type Express } from "express";
import helmet from "helmet";

/** Largest accepted JSON request body (architecture.md §4). */
export const JSON_BODY_LIMIT = "16kb";

/** Builds the Express application: security headers, JSON parsing and the API routes. */
export function createApp(): Express {
  const app = express();
  app.use(helmet());
  app.use(express.json({ limit: JSON_BODY_LIMIT }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  return app;
}
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run apps/server/src/app.test.ts
```
Expected: PASS — `Tests  4 passed (4)`.

- [ ] **Step 6: Write the failing server test**

Create `apps/server/src/server.test.ts`:
```ts
import { io as connectClient, type Socket } from "socket.io-client";
import * as msgpackParser from "socket.io-msgpack-parser";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startServer, type RunningServer } from "./server";

let server: RunningServer;
let baseUrl: string;

beforeAll(async () => {
  server = await startServer(0, "127.0.0.1");
  baseUrl = `http://127.0.0.1:${server.port}`;
});

afterAll(async () => {
  await server.close();
});

/** Resolves "connected" or the connect_error message, then closes the client. */
function tryConnect(socket: Socket): Promise<string> {
  return new Promise((resolve) => {
    socket.on("connect", () => {
      socket.close();
      resolve("connected");
    });
    socket.on("connect_error", (error) => {
      socket.close();
      resolve(`error: ${error.message}`);
    });
  });
}

describe("startServer", () => {
  it("serves GET /api/health over HTTP", async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("accepts a Socket.IO client using the msgpack parser over WebSocket", async () => {
    const socket = connectClient(baseUrl, {
      transports: ["websocket"],
      parser: msgpackParser,
      reconnection: false,
    });
    expect(await tryConnect(socket)).toBe("connected");
  });

  it("refuses the HTTP long-polling transport", async () => {
    const socket = connectClient(baseUrl, {
      transports: ["polling"],
      parser: msgpackParser,
      reconnection: false,
    });
    expect(await tryConnect(socket)).toMatch(/^error:/);
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run apps/server/src/server.test.ts
```
Expected: FAIL — `Error: Cannot find module './server' imported from …/apps/server/src/server.test.ts`.

- [ ] **Step 7: Implement `server.ts`**

Create `apps/server/src/server.ts`:
```ts
import { existsSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { Server as SocketServer } from "socket.io";
import * as msgpackParser from "socket.io-msgpack-parser";
import { createApp } from "./app";
import { parseEnv } from "./config/env";

/** A started server: HTTP (Express) and Socket.IO on one port. */
export interface RunningServer {
  httpServer: HttpServer;
  io: SocketServer;
  /** The port actually bound (useful when 0 was requested). */
  port: number;
  close(): Promise<void>;
}

/**
 * Starts Express and Socket.IO on one HTTP server.
 * Socket.IO uses the msgpack parser and the WebSocket transport only (network-protocol.md §2).
 */
export async function startServer(port: number, host?: string): Promise<RunningServer> {
  const httpServer = createServer(createApp());
  const io = new SocketServer(httpServer, {
    parser: msgpackParser,
    transports: ["websocket"],
    serveClient: false,
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(port, host, () => {
      httpServer.off("error", reject);
      resolve();
    });
  });

  return {
    httpServer,
    io,
    port: (httpServer.address() as AddressInfo).port,
    close: async () => {
      // io.close() also closes the HTTP server.
      await io.close();
    },
  };
}

/** Loads the repository's .env file if it exists. Real environment variables win. */
function loadDotEnv(): void {
  const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
}

if (import.meta.main) {
  loadDotEnv();
  const env = parseEnv(process.env);
  const server = await startServer(env.PORT);
  console.log(
    `Kitchen Chaos server listening on http://localhost:${server.port} (${env.NODE_ENV})`,
  );
}
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run --project @kc/server
```
Expected: PASS — `Test Files  3 passed (3)`, `Tests  14 passed (14)`.

- [ ] **Step 8: Type-check and lint the server**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm --filter @kc/server typecheck && pnpm exec eslint apps/server && pnpm exec prettier --check apps/server; echo "exit $?"
```
Expected: `$ tsc --noEmit` with no errors, no ESLint output, `All matched files use Prettier code style!`, `exit 0`. (If errors appear only in `apps/server/src/db/` or `apps/server/src/generated/`, Task 3 is still writing them: ignore those.)

- [ ] **Step 9: Run the server by hand**

`server.ts` reads the repo-root `.env` if it exists; Task 3 creates `.env` in parallel, so pass `DATABASE_URL` on the command line (a real variable wins over `.env`). The server does not connect to the database in this milestone, so PostgreSQL need not be running.

Run:
```bash
cd /e/Project/kitchen-chaos && (DATABASE_URL=postgresql://kitchen:kitchen@localhost:5432/kitchen_chaos pnpm --filter @kc/server start > "$TEMP/kc-server.log" 2>&1 &) ; sleep 6 ; curl -s http://localhost:3000/api/health ; echo ; cat "$TEMP/kc-server.log"
```
Expected: `{"ok":true}`, and the log contains `Kitchen Chaos server listening on http://localhost:3000 (development)`.

Stop it (only the process listening on port 3000) with PowerShell:
```powershell
Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```
Expected: `curl -s http://localhost:3000/api/health` then fails to connect.

- [ ] **Step 10: Commit**

```bash
cd /e/Project/kitchen-chaos && git add apps/server/tsconfig.json apps/server/src/config/env.ts apps/server/src/config/env.test.ts apps/server/src/app.ts apps/server/src/app.test.ts apps/server/src/server.ts apps/server/src/server.test.ts && git commit -m "Add the server skeleton: env config, Express app with health route, Socket.IO" -m "Claude-Session: https://claude.ai/code/session_013QapQ3JW2gWseoepfNXLnN"
```
If `git add` or `git commit` fails because `.git/index.lock` exists, another task is committing: wait 5 seconds and retry (up to 10 times); never delete the lock. Expected: one commit with exactly these 7 files.

---

### Task 5: Web skeleton

**Difficulty:** medium — a Vite + React + R3F app with a store, a proxy and theme tokens, verified in a real browser.

**Milestone:** 1.5

**Runs in parallel with Tasks 3, 4 and 6 in the same working tree.**

**Owns (only these paths may change):** `apps/web/**` except `apps/web/package.json` (Task 2).

**Rules for a parallel task:** Do not run `pnpm install`, `pnpm add`, or edit any `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, root config file or `.gitignore`: every dependency is already installed. Do not run the whole-repo `pnpm check`, `pnpm lint` or `pnpm typecheck`: other tasks' files are half-written. Use the scoped commands in the steps. If a command reports errors only in files outside your paths, they belong to another task: ignore them. The game server (Task 4) may or may not be running while you work; the page works either way and shows "Server online" or "Server offline".

**Files:**
- Create: `apps/web/tsconfig.json`, `apps/web/vite.config.ts`, `apps/web/index.html`, `apps/web/public/favicon.svg`
- Create: `apps/web/src/main.tsx`, `apps/web/src/app/App.tsx`, `apps/web/src/scene/HelloScene.tsx`, `apps/web/src/ui/global.css`
- Create: `apps/web/src/ui/theme.ts`, `apps/web/src/ui/theme.test.ts`
- Create: `apps/web/src/state/appStore.ts`, `apps/web/src/state/appStore.test.ts`
- Create: `apps/web/src/net/health.ts`, `apps/web/src/net/health.test.ts`

**Interfaces:**
- Consumes (Task 2): `apps/web/package.json` (`@kc/web`) with scripts `dev` = `vite`, `build` = `vite build`, `typecheck` = `tsc --noEmit`, and installed `react`/`react-dom` 19.3.1, `three` 0.187.0, `@react-three/fiber` 9.8.2, `zustand` 5.1.0, `vite` 8.4.2, `@vitejs/plugin-react` 6.3.1, `@types/react`, `@types/react-dom`, `@types/three`. Vitest project `@kc/web` (Vitest uses `apps/web/vite.config.ts` for it). The server's `GET /api/health` → `{ ok: true }` on port 3000 (Task 4; only needed for "Server online").
- Produces (binding for later milestones):
  - Vite dev server on `http://localhost:5173` (`strictPort`), proxying `/api` and `/socket.io` (with WebSocket upgrade) to `http://localhost:3000`.
  - `apps/web/src/ui/theme.ts`: `export const theme` (token groups `color`, `slot` — `coral`, `sky`, `lime`, `sun` —, `radius`, `font`) and `export function themeToCssVariables(tokens: typeof theme): Record<string, string>` (`theme.color.textMuted` → `--color-text-muted`). `main.tsx` sets these variables on `<html>`.
  - `apps/web/src/state/appStore.ts`: `export type ServerStatus = "checking" | "online" | "offline"`, `export interface AppState { serverStatus: ServerStatus; setServerStatus(status: ServerStatus): void }`, `export const useAppStore` (Zustand).
  - `apps/web/src/net/health.ts`: `export async function checkServerHealth(fetchFn?: typeof fetch): Promise<ServerStatus>` — never throws.
  - `apps/web/src/scene/HelloScene.tsx`: `export function HelloScene()` — an R3F `<Canvas>` with one lit, rounded, spinning box (`RoundedBoxGeometry` from `three/addons`).
  - `apps/web/src/app/App.tsx`: `export function App()` — header with the title and a status badge `data-testid="server-status"` showing `Checking server…`, `Server online` or `Server offline`, above the scene.

- [ ] **Step 1: Write the Vite, TypeScript and HTML files**

Create `apps/web/tsconfig.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "types": ["vite/client"]
  },
  "include": ["src", "vite.config.ts"]
}
```

Create `apps/web/vite.config.ts`:
```ts
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** The game server in development (pnpm dev starts both). */
const SERVER_URL = "http://localhost:3000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: SERVER_URL },
      "/socket.io": { target: SERVER_URL, ws: true },
    },
  },
  build: {
    // three.js alone is about 1 MB minified; the game is one page, so one chunk is fine for now.
    chunkSizeWarningLimit: 2000,
  },
});
```

Create `apps/web/index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <title>Kitchen Chaos</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

Create `apps/web/public/favicon.svg` (without it the browser logs a 404 for `/favicon.ico`):
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect x="6" y="6" width="52" height="52" rx="14" fill="#ff7a45" />
  <circle cx="32" cy="32" r="14" fill="#fff4e0" />
</svg>
```

- [ ] **Step 2: Write the failing theme test**

Create `apps/web/src/ui/theme.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { theme, themeToCssVariables } from "./theme";

describe("themeToCssVariables", () => {
  it("turns every token into a kebab-case CSS variable", () => {
    const variables = themeToCssVariables(theme);
    expect(variables["--color-primary"]).toBe(theme.color.primary);
    expect(variables["--color-text-muted"]).toBe(theme.color.textMuted);
    expect(variables["--slot-coral"]).toBe("#ff6f61");
    expect(variables["--radius-medium"]).toBe("14px");
    expect(variables["--font-display"]).toBe(theme.font.display);
  });

  it("produces one variable per token", () => {
    const tokenCount = Object.values(theme).reduce(
      (count, group) => count + Object.keys(group).length,
      0,
    );
    expect(Object.keys(themeToCssVariables(theme))).toHaveLength(tokenCount);
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run apps/web/src/ui
```
Expected: FAIL — `Error: Cannot find module './theme' imported from …/apps/web/src/ui/theme.test.ts`.

- [ ] **Step 3: Implement the theme tokens**

Create `apps/web/src/ui/theme.ts`:
```ts
/** Base theme tokens, shared by the UI (as CSS variables) and the 3D scene. */
export const theme = {
  color: {
    background: "#fff4e0",
    surface: "#ffffff",
    text: "#3b2a1f",
    textMuted: "#7a6252",
    primary: "#ff7a45",
    accent: "#2bb3a3",
    success: "#4caf50",
    danger: "#e5484d",
  },
  slot: {
    coral: "#ff6f61",
    sky: "#4fb3ff",
    lime: "#9bd13d",
    sun: "#ffc93c",
  },
  radius: {
    small: "8px",
    medium: "14px",
    large: "24px",
  },
  font: {
    body: '"Segoe UI", system-ui, -apple-system, sans-serif',
    display: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
  },
} as const;

/** Converts the theme into CSS custom properties, e.g. `--color-primary`. */
export function themeToCssVariables(tokens: typeof theme): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const [group, values] of Object.entries(tokens)) {
    for (const [name, value] of Object.entries(values)) {
      variables[`--${group}-${toKebabCase(name)}`] = value;
    }
  }
  return variables;
}

function toKebabCase(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run apps/web/src/ui
```
Expected: PASS — `Tests  2 passed (2)`.

- [ ] **Step 4: Write the failing store test**

Create `apps/web/src/state/appStore.test.ts`:
```ts
import { beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "./appStore";

describe("useAppStore", () => {
  beforeEach(() => {
    useAppStore.setState({ serverStatus: "checking" });
  });

  it("starts with the server status 'checking'", () => {
    expect(useAppStore.getState().serverStatus).toBe("checking");
  });

  it("setServerStatus updates the status", () => {
    useAppStore.getState().setServerStatus("online");
    expect(useAppStore.getState().serverStatus).toBe("online");
    useAppStore.getState().setServerStatus("offline");
    expect(useAppStore.getState().serverStatus).toBe("offline");
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run apps/web/src/state
```
Expected: FAIL — `Error: Cannot find module './appStore' imported from …/apps/web/src/state/appStore.test.ts`.

- [ ] **Step 5: Implement the store**

Create `apps/web/src/state/appStore.ts`:
```ts
import { create } from "zustand";

/** Whether the game server answered its health check. */
export type ServerStatus = "checking" | "online" | "offline";

export interface AppState {
  serverStatus: ServerStatus;
  setServerStatus: (status: ServerStatus) => void;
}

/** App-wide UI state. Fast per-frame data (positions) never goes through this store. */
export const useAppStore = create<AppState>()((set) => ({
  serverStatus: "checking",
  setServerStatus: (status) => set({ serverStatus: status }),
}));
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run apps/web/src/state
```
Expected: PASS — `Tests  2 passed (2)`.

- [ ] **Step 6: Write the failing health-check test**

Create `apps/web/src/net/health.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { checkServerHealth } from "./health";

function fakeFetch(respond: () => Promise<Response>): typeof fetch {
  return () => respond();
}

describe("checkServerHealth", () => {
  it("returns 'online' when the server answers 200 { ok: true }", async () => {
    const fetchFn = fakeFetch(async () => Response.json({ ok: true }));
    expect(await checkServerHealth(fetchFn)).toBe("online");
  });

  it("returns 'offline' for a non-2xx status", async () => {
    const fetchFn = fakeFetch(async () => new Response("bad gateway", { status: 502 }));
    expect(await checkServerHealth(fetchFn)).toBe("offline");
  });

  it("returns 'offline' when the body is not { ok: true }", async () => {
    const fetchFn = fakeFetch(async () => Response.json({ ok: false }));
    expect(await checkServerHealth(fetchFn)).toBe("offline");
  });

  it("returns 'offline' when the body is not JSON", async () => {
    const fetchFn = fakeFetch(async () => new Response("<html></html>", { status: 200 }));
    expect(await checkServerHealth(fetchFn)).toBe("offline");
  });

  it("returns 'offline' when the request fails", async () => {
    const fetchFn = fakeFetch(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await checkServerHealth(fetchFn)).toBe("offline");
  });

  it("requests /api/health", async () => {
    let requested = "";
    const fetchFn: typeof fetch = async (input) => {
      requested = String(input);
      return Response.json({ ok: true });
    };
    await checkServerHealth(fetchFn);
    expect(requested).toBe("/api/health");
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run apps/web/src/net
```
Expected: FAIL — `Error: Cannot find module './health' imported from …/apps/web/src/net/health.test.ts`.

- [ ] **Step 7: Implement the health check**

Create `apps/web/src/net/health.ts`:
```ts
import type { ServerStatus } from "../state/appStore";

/**
 * Asks the server whether it is up (GET /api/health, proxied to :3000 by Vite in development).
 * Never throws: any network or format problem counts as "offline".
 */
export async function checkServerHealth(fetchFn: typeof fetch = fetch): Promise<ServerStatus> {
  try {
    const response = await fetchFn("/api/health", { headers: { accept: "application/json" } });
    if (!response.ok) {
      return "offline";
    }
    const body: unknown = await response.json();
    const ok = typeof body === "object" && body !== null && "ok" in body && body.ok === true;
    return ok ? "online" : "offline";
  } catch {
    return "offline";
  }
}
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run --project @kc/web
```
Expected: PASS — `Test Files  3 passed (3)`, `Tests  10 passed (10)`.

- [ ] **Step 8: Write the scene, the app and the entry point**

Create `apps/web/src/scene/HelloScene.tsx` (`shadows="percentage"` selects `PCFShadowMap`; the default `shadows` asks for `PCFSoftShadowMap`, which three 0.187 removed, and that logs a warning):
```tsx
import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import type { Mesh } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { theme } from "../ui/theme";

function SpinningBox() {
  const meshRef = useRef<Mesh>(null);
  const geometry = useMemo(() => new RoundedBoxGeometry(1.4, 1.4, 1.4, 6, 0.25), []);

  useFrame((_state, delta) => {
    const mesh = meshRef.current;
    if (mesh) {
      mesh.rotation.y += delta * 0.6;
    }
  });

  return (
    <mesh ref={meshRef} geometry={geometry} castShadow rotation={[0.35, 0.6, 0]}>
      <meshStandardMaterial color={theme.color.primary} roughness={0.6} />
    </mesh>
  );
}

/** Milestone 1 scene: one lit, rounded box on a floor, proving the 3D pipeline works. */
export function HelloScene() {
  return (
    <Canvas shadows="percentage" camera={{ position: [3, 3, 4], fov: 45 }}>
      <color attach="background" args={[theme.color.background]} />
      <hemisphereLight args={["#ffffff", "#d8c3a5", 0.8]} />
      <directionalLight position={[4, 6, 3]} intensity={2} castShadow />
      <SpinningBox />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.1, 0]} receiveShadow>
        <planeGeometry args={[10, 10]} />
        <meshStandardMaterial color={theme.color.surface} roughness={0.9} />
      </mesh>
    </Canvas>
  );
}
```

Create `apps/web/src/app/App.tsx`:
```tsx
import { useEffect } from "react";
import { checkServerHealth } from "../net/health";
import { HelloScene } from "../scene/HelloScene";
import { useAppStore, type ServerStatus } from "../state/appStore";

const STATUS_TEXT: Record<ServerStatus, string> = {
  checking: "Checking server…",
  online: "Server online",
  offline: "Server offline",
};

export function App() {
  const serverStatus = useAppStore((state) => state.serverStatus);
  const setServerStatus = useAppStore((state) => state.setServerStatus);

  useEffect(() => {
    let cancelled = false;
    void checkServerHealth().then((status) => {
      if (!cancelled) {
        setServerStatus(status);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [setServerStatus]);

  return (
    <div className="app">
      <header className="app-header">
        <h1>Kitchen Chaos</h1>
        <span className={`status status-${serverStatus}`} data-testid="server-status">
          {STATUS_TEXT[serverStatus]}
        </span>
      </header>
      <main className="app-scene">
        <HelloScene />
      </main>
    </div>
  );
}
```

Create `apps/web/src/ui/global.css`:
```css
*,
*::before,
*::after {
  box-sizing: border-box;
}

html,
body,
#root {
  height: 100%;
  margin: 0;
}

body {
  background: var(--color-background);
  color: var(--color-text);
  font-family: var(--font-body);
}

.app {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.app-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 24px;
}

.app-header h1 {
  margin: 0;
  font-family: var(--font-display);
  color: var(--color-primary);
}

.status {
  padding: 6px 14px;
  border-radius: var(--radius-large);
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-weight: 600;
}

.status-online {
  color: var(--color-success);
}

.status-offline {
  color: var(--color-danger);
}

.app-scene {
  flex: 1;
  min-height: 0;
}
```

Create `apps/web/src/main.tsx`:
```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { theme, themeToCssVariables } from "./ui/theme";
import "./ui/global.css";

for (const [name, value] of Object.entries(themeToCssVariables(theme))) {
  document.documentElement.style.setProperty(name, value);
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element in index.html");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

- [ ] **Step 9: Type-check, lint and build the web app**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm --filter @kc/web typecheck && pnpm exec eslint apps/web && pnpm exec prettier --check apps/web && pnpm --filter @kc/web build; echo "exit $?"
```
Expected: `$ tsc --noEmit` with no errors, no ESLint output, `All matched files use Prettier code style!`, then Vite prints `dist/index.html`, one CSS and one JS asset (about 1.1 MB, gzip about 310 kB) and `✓ built in …ms`, then `exit 0`. `apps/web/dist/` is git-ignored.

- [ ] **Step 10: Check the page in a real browser**

Start Vite in the background:
```bash
cd /e/Project/kitchen-chaos && (pnpm --filter @kc/web dev > "$TEMP/kc-web.log" 2>&1 &) ; sleep 8 ; cat "$TEMP/kc-web.log"
```
Expected: `VITE v8.4.2  ready in … ms` and `➜  Local:   http://localhost:5173/`.

Set up a throwaway browser checker **outside the repository** (it uses the installed Google Chrome through `playwright-core`; it downloads no browser):
```bash
mkdir -p "$TEMP/kc-browser-check" && cd "$TEMP/kc-browser-check" && npm init -y > /dev/null && npm install playwright-core@1.65.2
```
Create `$TEMP/kc-browser-check/browser-check.mjs` (in Git Bash, `$TEMP` is your Windows temp folder, e.g. `/c/Users/<you>/AppData/Local/Temp`):
```js
// Opens the web app in headless Chrome and checks the page and its console.
// Usage: node browser-check.mjs <url> <online|offline-ok>
//   online      the server must be up: status "Server online" and no console errors at all
//   offline-ok  the server may be down: 502 responses for /api/health are allowed
import { chromium } from "playwright-core";

const url = process.argv[2] ?? "http://localhost:5173/";
const mode = process.argv[3] ?? "online";

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage();
const consoleErrors = [];
const failedResponses = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
page.on("response", (response) => {
  if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
});

await page.goto(url);
await page.waitForSelector("canvas", { timeout: 20_000 });
await page.waitForFunction(
  () => document.querySelector('[data-testid="server-status"]')?.textContent !== "Checking server…",
  null,
  { timeout: 10_000 },
);
await page.waitForTimeout(1_500);
const status = await page.textContent('[data-testid="server-status"]');
await page.screenshot({ path: "screenshot.png" });
await browser.close();

const onlyHealth502 =
  failedResponses.every((line) => /^502 .*\/api\/health$/.test(line)) &&
  consoleErrors.every((text) => text.includes("status of 502"));
const ok =
  mode === "online"
    ? status === "Server online" && consoleErrors.length === 0 && failedResponses.length === 0
    : onlyHealth502;

console.log(JSON.stringify({ status, consoleErrors, failedResponses }, null, 2));
console.log(ok ? "BROWSER CHECK PASSED" : "BROWSER CHECK FAILED");
process.exit(ok ? 0 : 1);
```

Run:
```bash
cd "$TEMP/kc-browser-check" && node browser-check.mjs http://localhost:5173/ offline-ok
```
Expected: the last line is `BROWSER CHECK PASSED`. `status` is `Server online` if Task 4's server happens to run on port 3000, otherwise `Server offline`, with exactly two `502 http://localhost:5173/api/health` responses and two matching `Failed to load resource … 502` console errors (React StrictMode runs the effect twice in development). Any other console error is a failure. Look at `$TEMP/kc-browser-check/screenshot.png` (open it with your image-reading tool): it must show the "Kitchen Chaos" title, the status badge and an orange rounded box casting a shadow on a light floor. React Three Fiber 9.8.2 logs one console **warning** `THREE.Clock: This module has been deprecated` with three 0.187; that is a known upstream warning, not an error.

Stop Vite (only the process listening on port 5173) with PowerShell:
```powershell
Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

- [ ] **Step 11: Commit**

```bash
cd /e/Project/kitchen-chaos && git add apps/web/tsconfig.json apps/web/vite.config.ts apps/web/index.html apps/web/public/favicon.svg apps/web/src && git commit -m "Add the web skeleton: Vite, React, R3F scene, Zustand store, theme tokens" -m "Claude-Session: https://claude.ai/code/session_013QapQ3JW2gWseoepfNXLnN"
```
If `git add` or `git commit` fails because `.git/index.lock` exists, another task is committing: wait 5 seconds and retry (up to 10 times); never delete the lock. Expected: one commit with 14 files under `apps/web/` (no `dist/`).

---

### Task 6: Shared protocol types

**Difficulty:** medium — the largest task (every type and payload of the protocol with zod schemas and round-trip tests), but all code is given; care is needed to copy it exactly and keep the test-first order.

**Milestone:** 1.6

**Runs in parallel with Tasks 3, 4 and 5 in the same working tree.**

**Owns (only these paths may change):** `packages/shared/**` except `packages/shared/package.json` (Task 2).

**Rules for a parallel task:** Do not run `pnpm install`, `pnpm add`, or edit any `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, root config file or `.gitignore`: every dependency (`zod` 4.6.7 in `@kc/shared`) is already installed. Do not run the whole-repo `pnpm check`, `pnpm lint` or `pnpm typecheck`: other tasks' files are half-written. Use the scoped commands in the steps. If a command reports errors only in files outside your paths, they belong to another task: ignore them.

**Spec:** `docs/network-protocol.md` (all of §1–§4) plus `docs/plans/contracts.md` §1, which defines the types the protocol uses but never defines (`DifficultyProfile`, `TileOverride`, `EnvSnap`, `PlayerMatchStats`), the `PLAYER_FLAG` bits, the input-queue and tick constants, and **changes one event**: `washDone` carries the sink's `stationId` instead of an `itemId`. Where the two documents differ, contracts.md wins. The code below already implements both; do not edit either document.

**Design (already decided; the code below follows it):**
- Each protocol type is written as a TypeScript `interface`/`type` exactly as in the spec, and its schema is annotated `z.ZodType<ThatType>`, so the compiler proves the schema matches the type.
- Schema names are the type name plus `Schema` (`SnapshotSchema`, `InputMsgSchema`, …). Every socket event has its payload schema in a map keyed by event name: `roomClientPayloadSchemas`, `roomServerPayloadSchemas`, `matchClientPayloadSchemas`, `matchServerPayloadSchemas`. `ClientToServerEvents` and `ServerToClientEvents` (for typing Socket.IO) are exported from the package index.
- Request schemas strip unknown keys (zod's default), so a client can never smuggle extra fields such as a position into an `InputMsg`.
- `validation.ts` holds only the field rules the protocol schemas need (username, email, password length, display name, content ids, room code, UUID). Milestone 2 adds the remaining password rules (not equal to the username, not a common password) with their own tests.
- Where the spec leaves a DTO's fields open (profile, settings, match history), the fields come from the database tables in `docs/database-schema.md`; dates travel as ISO 8601 strings.
- Tests send every valid example through `JSON.stringify`/`JSON.parse` (as the wire does) and expect it back unchanged (`roundTrip`), and check rejections for the important rules.

**Files:**
- Modify: `packages/shared/src/constants.ts` (replace), `packages/shared/src/index.ts` (replace), `packages/shared/src/index.test.ts` (replace)
- Create: `packages/shared/src/constants.test.ts`
- Create: `packages/shared/src/validation.ts`, `packages/shared/src/validation.test.ts`
- Create: `packages/shared/src/protocol/roundTrip.ts`, `packages/shared/src/protocol/fixtures.ts`
- Create: `packages/shared/src/protocol/match.ts`, `packages/shared/src/protocol/match.test.ts`
- Create: `packages/shared/src/protocol/rest.ts`, `packages/shared/src/protocol/rest.test.ts`
- Create: `packages/shared/src/protocol/room.ts`, `packages/shared/src/protocol/room.test.ts`

**Interfaces:**
- Consumes (Task 2): `packages/shared/package.json` (`@kc/shared`, `exports` → `./src/index.ts`, dependency `zod` 4.6.7); `packages/shared/src/constants.ts` exporting `TICK_RATE` (kept: `@kc/game-core` imports it); Vitest project `@kc/shared`.
- Produces (all exported from `@kc/shared`; binding for every later milestone):
  - `constants.ts`: `TICK_RATE` 60, `SNAPSHOT_EVERY_TICKS` 3, `SNAPSHOT_RATE` 20, `KEYFRAME_EVERY_TICKS` 300, `INTERPOLATION_DELAY_MS` 100, `COUNTDOWN_SECONDS` 3, `INPUT_QUEUE_MAX` 12, `INPUT_CREDITS_MAX` 12, `INPUT_MAX_PER_TICK` 2, `INPUT_CATCHUP_THRESHOLD` 3, `INPUT_STALE_TICKS` 15, `POSITION_SCALE` 100, `FACING_STEPS` 256, `MIN_PLAYERS` 2, `MAX_PLAYERS` 4, `ROOM_CODE_LENGTH` 6, `ROOM_CODE_ALPHABET`, `MAX_INPUTS_PER_SECOND` 90, `MAX_LOBBY_REQUESTS_PER_SECOND` 10, `LOBBY_SLOT_HOLD_SECONDS` 20, `HOST_MIGRATION_SECONDS` 20, `EMPTY_ROOM_DELETE_SECONDS` 60, `IDLE_LOBBY_CLOSE_SECONDS` 1800, `ABANDONED_MATCH_SECONDS` 60, `DISCONNECTED_DROP_ITEM_SECONDS` 3, `SESSION_COOKIE_NAME` `"kc_session"`, `SESSION_RECHECK_SECONDS` 60.
  - `validation.ts`: `usernameSchema`, `emailSchema`, `passwordSchema`, `displayNameSchema`, `chefIdSchema`, `levelIdSchema`, `roomCodeSchema`, `uuidSchema`, and the length constants `USERNAME_MIN_LENGTH`, `USERNAME_MAX_LENGTH`, `EMAIL_MAX_LENGTH`, `PASSWORD_MIN_LENGTH`, `PASSWORD_MAX_LENGTH`, `DISPLAY_NAME_MIN_LENGTH`, `DISPLAY_NAME_MAX_LENGTH`, `CHEF_ID_MAX_LENGTH`, `LEVEL_ID_MAX_LENGTH`.
  - `protocol/match.ts`: types `IngredientState`, `CookingMethod`, `Stars`, `TileOverride`, `DifficultyProfile`, `PlayerSnap`, `ItemLoc`, `ItemSnap`, `StationSnap`, `OrderSnap`, `EnvSnap`, `Snapshot`, `MatchStartPlayer`, `MatchStart`, `GameEvent`, `PlayerMatchStats`, `MatchResult`, `MatchSaved`, `InputMsg`, `MatchServerEvents`, `MatchClientEvents`; constants `INGREDIENT_STATES`, `COOKING_METHODS`, `PLAYER_FLAG`; a `…Schema` for each type plus `GameEventListSchema`; `matchServerPayloadSchemas`, `matchClientPayloadSchemas`.
  - `protocol/rest.ts`: `API_ERROR_CODES`, `KnownApiErrorCode`, `ApiError`, `UserDto`, `UserResponse`, `RegisterRequest`, `LoginRequest`, `ProfileDto`, `LevelProgressDto`, `ProfileResponse`, `UpdateProfileRequest`, `UpdateProfileResponse`, `KEY_ACTIONS`, `KeyAction`, `LANGUAGES`, `Language`, `GRAPHICS_QUALITIES`, `GraphicsQuality`, `SettingsDto`, `UpdateSettingsRequest`, `SettingsResponse`, `MATCH_HISTORY_DEFAULT_LIMIT` 20, `MATCH_HISTORY_MAX_LIMIT` 50, `MatchHistoryQuery`, `MatchHistoryEntry`, `MatchHistoryResponse`, `HealthResponse`, each with its `…Schema`.
  - `protocol/room.ts`: `SOCKET_ERROR_CODES`, `SocketErrorCode`, `SocketErrorCodeSchema`, `Ok<T>`, `Err`, `AckResponse<T>`, `Ack<T>`, `ErrSchema`, `ackResponseSchema(shape)`, `ROOM_PHASES`, `RoomPhase`, `RoomPlayer`, `RoomState`, `EmptyPayload`, `RoomJoinPayload`, `RoomSetReadyPayload`, `RoomSetChefPayload`, `RoomSetLevelPayload`, `RoomResult`, `RoomResyncResult`, `RoomClosed`, each with its schema, plus `RoomAckSchema`, `RoomResyncAckSchema`, `OkAckSchema`, `RoomClientEvents`, `RoomServerEvents`, `roomClientPayloadSchemas`, `roomServerPayloadSchemas`.
  - `index.ts`: re-exports all of the above and defines `ClientToServerEvents` and `ServerToClientEvents`.
  - `protocol/fixtures.ts` and `protocol/roundTrip.ts` are test helpers; they are **not** exported from the index.

- [ ] **Step 1: Write the failing constants test**

Create `packages/shared/src/constants.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import {
  INPUT_CATCHUP_THRESHOLD,
  INPUT_CREDITS_MAX,
  INPUT_MAX_PER_TICK,
  INPUT_QUEUE_MAX,
  INPUT_STALE_TICKS,
  KEYFRAME_EVERY_TICKS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SNAPSHOT_RATE,
  TICK_RATE,
} from "./constants";

describe("protocol constants", () => {
  it("ticks at 60 Hz, snapshots at 20 Hz and sends a keyframe every 5 s", () => {
    expect(TICK_RATE).toBe(60);
    expect(SNAPSHOT_RATE).toBe(20);
    expect(KEYFRAME_EVERY_TICKS / TICK_RATE).toBe(5);
  });

  it("has the input queue limits 12 / 12 / 2 / 3", () => {
    expect([
      INPUT_QUEUE_MAX,
      INPUT_CREDITS_MAX,
      INPUT_MAX_PER_TICK,
      INPUT_CATCHUP_THRESHOLD,
    ]).toEqual([12, 12, 2, 3]);
  });

  it("treats inputs as stale after 250 ms of ticks", () => {
    expect((INPUT_STALE_TICKS / TICK_RATE) * 1000).toBe(250);
  });

  it("allows 2–4 players", () => {
    expect([MIN_PLAYERS, MAX_PLAYERS]).toEqual([2, 4]);
  });

  it("uses 6-character room codes without look-alike characters", () => {
    expect(ROOM_CODE_LENGTH).toBe(6);
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
    for (const lookAlike of ["0", "O", "1", "I"]) {
      expect(ROOM_CODE_ALPHABET).not.toContain(lookAlike);
    }
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/constants.test.ts
```
Expected: FAIL — 4 of 5 tests fail with values such as `expected undefined to be 20` (Task 2's `constants.ts` has only `TICK_RATE`).

- [ ] **Step 2: Write the constants**

Replace the whole content of `packages/shared/src/constants.ts` with:
```ts
// Protocol and timing constants (network-protocol.md §2–§4, contracts.md §1).
// Both server and client import these.

/** Simulation ticks per second, on the server and in client prediction. */
export const TICK_RATE = 60;
/** A snapshot is sent every this many ticks (20 Hz). */
export const SNAPSHOT_EVERY_TICKS = 3;
/** Snapshots per second. */
export const SNAPSHOT_RATE = TICK_RATE / SNAPSHOT_EVERY_TICKS;
/** A full keyframe is sent at least every this many ticks (5 s). */
export const KEYFRAME_EVERY_TICKS = 300;
/** Remote chefs and flying items are drawn this far in the past, in milliseconds. */
export const INTERPOLATION_DELAY_MS = 100;
/** Countdown before play starts, in seconds. */
export const COUNTDOWN_SECONDS = 3;

// Server input queue (network-protocol.md §4, "How the server consumes inputs").
/** Inputs waiting per player; the oldest are dropped beyond this. */
export const INPUT_QUEUE_MAX = 12;
/** Input budget bank: one credit per tick, at most this many banked. */
export const INPUT_CREDITS_MAX = 12;
/** At most this many inputs are applied in one tick. */
export const INPUT_MAX_PER_TICK = 2;
/** A 2nd input is taken in a tick when at least this many were waiting. */
export const INPUT_CATCHUP_THRESHOLD = 3;
/** 250 ms without any input: move and prep become zero. */
export const INPUT_STALE_TICKS = 15;

/** Positions travel as integers in 1/100 tile ("centi-tiles"). */
export const POSITION_SCALE = 100;
/** Facing travels as an integer 0–255 for 0–360°. */
export const FACING_STEPS = 256;

/** Players in a room and in a match. */
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

/** Room codes: 6 characters, no look-alikes (no 0/O, 1/I). */
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Socket rate limits, per socket. Extra messages are dropped. */
export const MAX_INPUTS_PER_SECOND = 90;
export const MAX_LOBBY_REQUESTS_PER_SECOND = 10;

/** Room lifecycle timers, in seconds (network-protocol.md §3). */
export const LOBBY_SLOT_HOLD_SECONDS = 20;
export const HOST_MIGRATION_SECONDS = 20;
export const EMPTY_ROOM_DELETE_SECONDS = 60;
export const IDLE_LOBBY_CLOSE_SECONDS = 30 * 60;
export const ABANDONED_MATCH_SECONDS = 60;
export const DISCONNECTED_DROP_ITEM_SECONDS = 3;

/** Session cookie and socket session re-check (network-protocol.md §1–§2). */
export const SESSION_COOKIE_NAME = "kc_session";
export const SESSION_RECHECK_SECONDS = 60;
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/constants.test.ts
```
Expected: PASS — `Tests  5 passed (5)`.

- [ ] **Step 3: Write the failing validation test**

Create `packages/shared/src/validation.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import {
  chefIdSchema,
  displayNameSchema,
  emailSchema,
  levelIdSchema,
  passwordSchema,
  roomCodeSchema,
  usernameSchema,
  uuidSchema,
} from "./validation";

describe("usernameSchema", () => {
  it.each(["abc", "Alice_01", "a".repeat(20)])("accepts %s", (value) => {
    expect(usernameSchema.safeParse(value).success).toBe(true);
  });
  it.each(["ab", "a".repeat(21), "has space", "dash-name", "émile", ""])("rejects %s", (value) => {
    expect(usernameSchema.safeParse(value).success).toBe(false);
  });
});

describe("emailSchema", () => {
  it("trims and lowercases", () => {
    expect(emailSchema.parse("  Alice@Example.COM ")).toBe("alice@example.com");
  });
  it.each(["not-an-email", "a@", `${"a".repeat(250)}@x.io`])("rejects %s", (value) => {
    expect(emailSchema.safeParse(value).success).toBe(false);
  });
});

describe("passwordSchema", () => {
  it("accepts 8 and 128 characters", () => {
    expect(passwordSchema.safeParse("a".repeat(8)).success).toBe(true);
    expect(passwordSchema.safeParse("a".repeat(128)).success).toBe(true);
  });
  it("rejects 7 and 129 characters", () => {
    expect(passwordSchema.safeParse("a".repeat(7)).success).toBe(false);
    expect(passwordSchema.safeParse("a".repeat(129)).success).toBe(false);
  });
});

describe("displayNameSchema", () => {
  it("trims before checking the length", () => {
    expect(displayNameSchema.parse("  Bình  ")).toBe("Bình");
    expect(displayNameSchema.safeParse("  a  ").success).toBe(false);
  });
  it("accepts 2 and 24 characters", () => {
    expect(displayNameSchema.safeParse("ab").success).toBe(true);
    expect(displayNameSchema.safeParse("a".repeat(24)).success).toBe(true);
  });
  it("rejects 25 characters and control characters", () => {
    expect(displayNameSchema.safeParse("a".repeat(25)).success).toBe(false);
    expect(displayNameSchema.safeParse("Al\u0007ice").success).toBe(false);
    expect(displayNameSchema.safeParse("Al\nice").success).toBe(false);
  });
});

describe("content ids", () => {
  it("accepts lowercase dashed ids", () => {
    expect(chefIdSchema.safeParse("tomato").success).toBe(true);
    expect(levelIdSchema.safeParse("starter-kitchen").success).toBe(true);
  });
  it("rejects other shapes and lengths", () => {
    expect(chefIdSchema.safeParse("Tomato").success).toBe(false);
    expect(chefIdSchema.safeParse("").success).toBe(false);
    expect(chefIdSchema.safeParse("a".repeat(33)).success).toBe(false);
    expect(levelIdSchema.safeParse("starter_kitchen").success).toBe(false);
    expect(levelIdSchema.safeParse("a".repeat(49)).success).toBe(false);
  });
});

describe("roomCodeSchema", () => {
  it("uppercases and trims a typed code", () => {
    expect(roomCodeSchema.parse(" k7mpq2 ")).toBe("K7MPQ2");
  });
  it.each(["K7MPQ", "K7MPQ22", "K0MPQ2", "KOMPQ2", "K1MPQ2", "KIMPQ2"])("rejects %s", (value) => {
    expect(roomCodeSchema.safeParse(value).success).toBe(false);
  });
});

describe("uuidSchema", () => {
  it("accepts a UUID and rejects other strings", () => {
    expect(uuidSchema.safeParse("6f1c2e3a-8b4d-4c5e-9f60-718293a4b5c6").success).toBe(true);
    expect(uuidSchema.safeParse("not-a-uuid").success).toBe(false);
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/validation.test.ts
```
Expected: FAIL — `Error: Cannot find module './validation' imported from …/packages/shared/src/validation.test.ts`.

- [ ] **Step 4: Write the validation rules**

Create `packages/shared/src/validation.ts`:
```ts
import { z } from "zod";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "./constants";

// Field rules shared by the protocol schemas and the forms (network-protocol.md §1).
// Milestone 2 adds the remaining password rules (not equal to the username, not on the
// common-password list) with their own tests.

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;
export const EMAIL_MAX_LENGTH = 254;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const DISPLAY_NAME_MIN_LENGTH = 2;
export const DISPLAY_NAME_MAX_LENGTH = 24;
/** Database column sizes for content ids. */
export const CHEF_ID_MAX_LENGTH = 32;
export const LEVEL_ID_MAX_LENGTH = 48;

/** 3–20 characters: A–Z, a–z, 0–9 and underscore. */
export const usernameSchema = z
  .string()
  .min(USERNAME_MIN_LENGTH)
  .max(USERNAME_MAX_LENGTH)
  .regex(/^[A-Za-z0-9_]+$/, "Use only letters, digits and underscores.");

/** A valid email address of at most 254 characters, trimmed and lowercased. */
export const emailSchema = z.string().trim().toLowerCase().max(EMAIL_MAX_LENGTH).pipe(z.email());

/** 8–128 characters. */
export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

/** 2–24 characters after trimming, with no control characters. */
export const displayNameSchema = z
  .string()
  .trim()
  .min(DISPLAY_NAME_MIN_LENGTH)
  .max(DISPLAY_NAME_MAX_LENGTH)
  .regex(/^[^\p{Cc}]*$/u, "Control characters are not allowed.");

/** A content id such as "tomato" or "starter-kitchen": lowercase letters, digits and dashes. */
const contentId = (maxLength: number) =>
  z
    .string()
    .min(1)
    .max(maxLength)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, digits and dashes.");

export const chefIdSchema = contentId(CHEF_ID_MAX_LENGTH);
export const levelIdSchema = contentId(LEVEL_ID_MAX_LENGTH);

/** A room code as typed: case-insensitive, so it is trimmed and uppercased before checking. */
export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .length(ROOM_CODE_LENGTH)
  .regex(new RegExp(`^[${ROOM_CODE_ALPHABET}]+$`), "Not a valid room code.");

/** User and match ids are UUIDs. */
export const uuidSchema = z.uuid();
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/validation.test.ts
```
Expected: PASS — `Tests  28 passed (28)`.

- [ ] **Step 5: Write the test helpers and the failing match test**

Create `packages/shared/src/protocol/roundTrip.ts`:
```ts
import type { z } from "zod";

/**
 * Sends `value` through JSON (as the wire does) and parses the result with `schema`.
 * Used by the protocol tests: a valid payload must come back unchanged.
 */
export function roundTrip(schema: z.ZodType, value: unknown): unknown {
  return schema.parse(JSON.parse(JSON.stringify(value)));
}
```

Create `packages/shared/src/protocol/fixtures.ts` (valid example payloads; its imports are type-only):
```ts
// Valid example payloads for the protocol tests. Not exported from the package index.
import type { MatchResult, MatchStart, Snapshot } from "./match";

export const USER_A = "6f1c2e3a-8b4d-4c5e-9f60-718293a4b5c6";
export const USER_B = "0d9e8f7a-6b5c-4d3e-8f2a-1b0c9d8e7f6a";
export const MATCH_ID = "3c2b1a09-8f7e-4d6c-9b5a-4e3d2c1b0a99";

export const keyframe: Snapshot = {
  tick: 180,
  full: true,
  ack: 42,
  timeLeft: 239.9,
  score: 0,
  combo: 1,
  players: [
    { slot: 0, x: 250, y: 300, facing: 64, flags: 33, vx: 0, vy: -420, dashT: 0, dashCd: 12 },
    { slot: 1, x: 1150, y: 300, facing: 192, flags: 32 },
  ],
  items: [
    { id: 1, def: "pot", loc: { t: "station", id: 7 } },
    {
      id: 2,
      def: "rice",
      state: "cooked",
      method: "boil",
      progress: 100,
      burn: 35,
      loc: { t: "in", item: 1, index: 0 },
    },
    { id: 3, def: "egg", state: "raw", loc: { t: "held", slot: 1 } },
    { id: 4, def: "onion", state: "chopped", loc: { t: "floor", x: 420, y: 515 } },
    { id: 5, def: "carrot", state: "raw", loc: { t: "fly", x: 600, y: 400, dx: 800, dy: 0 } },
    { id: 6, def: "dirty-stack", stack: { plates: 2, bowls: 1 }, loc: { t: "station", id: 9 } },
  ],
  removedItems: [17, 18],
  stations: [
    { id: 7, onFire: false },
    { id: 8, progress: 40, plates: 1, bowls: 0 },
  ],
  orders: [{ id: 1, recipeId: "fried-rice", timeLeft: 62.5, duration: 80 }],
  env: [{ id: "gangplank", phase: 0, since: 0 }],
};

export const matchStart: MatchStart = {
  matchId: MATCH_ID,
  levelId: "starter-kitchen",
  seed: 123456789,
  playerCount: 2,
  profile: {
    orderInterval: 22,
    maxActiveOrders: 3,
    recipeWeights: { "banh-mi": 1, "fried-rice": 1 },
    deadlineMultiplier: 1,
    starThresholds: [60, 120, 180],
    plateCount: 4,
    bowlCount: 0,
    extraStations: [{ x: 6, y: 4, symbol: "B" }],
  },
  players: [
    { userId: USER_A, slot: 0, chefId: "tomato", displayName: "Alice" },
    { userId: USER_B, slot: 1, chefId: "basil", displayName: "Bình" },
  ],
  serverTime: 1_765_000_000_000,
  startsAtTick: 180,
  keyframe,
};

export const matchResult: MatchResult = {
  matchId: MATCH_ID,
  levelId: "starter-kitchen",
  playerCount: 2,
  score: 134,
  stars: 2,
  starThresholds: [60, 120, 180],
  ordersCompleted: 6,
  ordersFailed: 1,
  tipsTotal: 44,
  bestCombo: 3,
  players: [
    {
      userId: USER_A,
      slot: 0,
      stats: {
        ordersDelivered: 4,
        itemsChopped: 9,
        itemsCooked: 5,
        dishesWashed: 2,
        itemsThrown: 1,
      },
    },
    {
      userId: USER_B,
      slot: 1,
      stats: {
        ordersDelivered: 2,
        itemsChopped: 3,
        itemsCooked: 7,
        dishesWashed: 4,
        itemsThrown: 0,
      },
    },
  ],
};
```

Create `packages/shared/src/protocol/match.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { keyframe, MATCH_ID, matchResult, matchStart, USER_A, USER_B } from "./fixtures";
import {
  DifficultyProfileSchema,
  GameEventListSchema,
  GameEventSchema,
  InputMsgSchema,
  ItemLocSchema,
  matchClientPayloadSchemas,
  MatchResultSchema,
  MatchSavedSchema,
  matchServerPayloadSchemas,
  MatchStartSchema,
  PLAYER_FLAG,
  SnapshotSchema,
  type GameEvent,
} from "./match";
import { roundTrip } from "./roundTrip";

const allEvents: GameEvent[] = [
  { e: "orderNew", id: 3, recipeId: "banh-mi" },
  { e: "orderServed", id: 3, slot: 1, base: 20, tip: 12, combo: 2, total: 44 },
  { e: "orderExpired", id: 4, penalty: 10 },
  { e: "dishRejected", slot: 0 },
  { e: "chopDone", itemId: 11 },
  { e: "cookDone", itemId: 12 },
  { e: "washDone", stationId: 8 },
  { e: "burnWarning", itemId: 12 },
  { e: "burnt", itemId: 12 },
  { e: "fireStart", stationId: 21 },
  { e: "fireOut", stationId: 21 },
  { e: "pickup", slot: 0, itemId: 5 },
  { e: "place", slot: 0, itemId: 5 },
  { e: "throw", slot: 2, itemId: 6 },
  { e: "catch", slot: 3, itemId: 6 },
  { e: "trash", slot: 1, itemId: 7 },
  { e: "interactRejected", slot: 1, reason: "out_of_range" },
  { e: "countdown", n: 3 },
  { e: "countdown", n: 0 },
  { e: "playerLeft", slot: 2 },
  { e: "playerBack", slot: 2 },
];

describe("match payload round trips", () => {
  it("a keyframe snapshot survives JSON unchanged", () => {
    expect(roundTrip(SnapshotSchema, keyframe)).toEqual(keyframe);
  });

  it("a minimal delta snapshot survives JSON unchanged", () => {
    const delta = {
      tick: 183,
      full: false,
      ack: 45,
      timeLeft: 239.8,
      score: 0,
      combo: 1,
      players: [{ slot: 0, x: 251, y: 293, facing: 64, flags: 33 }],
    };
    expect(roundTrip(SnapshotSchema, delta)).toEqual(delta);
  });

  it("match:start survives JSON unchanged", () => {
    expect(roundTrip(MatchStartSchema, matchStart)).toEqual(matchStart);
  });

  it("match:end survives JSON unchanged", () => {
    expect(roundTrip(MatchResultSchema, matchResult)).toEqual(matchResult);
  });

  it("match:saved survives JSON unchanged", () => {
    const saved = { matchId: MATCH_ID, personalBests: { [USER_A]: true, [USER_B]: false } };
    expect(roundTrip(MatchSavedSchema, saved)).toEqual(saved);
  });

  it.each(allEvents.map((event) => [event.e, event] as const))(
    "game event %s survives JSON unchanged",
    (_name, event) => {
      expect(roundTrip(GameEventSchema, event)).toEqual(event);
    },
  );

  it("match:events (a list) survives JSON unchanged", () => {
    expect(roundTrip(GameEventListSchema, allEvents)).toEqual(allEvents);
  });

  it.each([
    { seq: 0, mx: 0, my: 0, prep: false },
    { seq: 1234, mx: -1, my: 0.70710678, dash: true, interact: true, throw: true, prep: true },
  ])("input %o survives JSON unchanged", (input) => {
    expect(roundTrip(InputMsgSchema, input)).toEqual(input);
  });
});

describe("match payload rules", () => {
  it("rejects input with a non-finite or out-of-range move vector", () => {
    const input = { seq: 1, mx: 0, my: 0, prep: false };
    expect(InputMsgSchema.safeParse({ ...input, mx: Number.NaN }).success).toBe(false);
    expect(InputMsgSchema.safeParse({ ...input, my: Number.POSITIVE_INFINITY }).success).toBe(
      false,
    );
    expect(InputMsgSchema.safeParse({ ...input, mx: 1.5 }).success).toBe(false);
  });

  it("rejects input with a negative or fractional seq, or press flags other than true", () => {
    const input = { seq: 1, mx: 0, my: 0, prep: false };
    expect(InputMsgSchema.safeParse({ ...input, seq: -1 }).success).toBe(false);
    expect(InputMsgSchema.safeParse({ ...input, seq: 1.5 }).success).toBe(false);
    expect(InputMsgSchema.safeParse({ ...input, dash: false }).success).toBe(false);
    expect(InputMsgSchema.safeParse({ seq: 1, mx: 0, my: 0 }).success).toBe(false);
  });

  it("strips fields a client must never send, such as a position", () => {
    const parsed = InputMsgSchema.parse({ seq: 1, mx: 0, my: 0, prep: false, x: 500, y: 500 });
    expect(parsed).toEqual({ seq: 1, mx: 0, my: 0, prep: false });
  });

  it("rejects an unknown item location and an unknown game event", () => {
    expect(ItemLocSchema.safeParse({ t: "teleport", x: 1, y: 1 }).success).toBe(false);
    expect(GameEventSchema.safeParse({ e: "explode", itemId: 1 }).success).toBe(false);
    expect(GameEventSchema.safeParse({ e: "countdown", n: 4 }).success).toBe(false);
  });

  it("identifies washDone by the sink's station id, not an item id", () => {
    expect(GameEventSchema.safeParse({ e: "washDone", itemId: 13 }).success).toBe(false);
    expect(GameEventSchema.safeParse({ e: "washDone", stationId: 8 }).success).toBe(true);
  });

  it("rejects a snapshot facing outside 0–255 or a combo above 4", () => {
    const player = { slot: 0, x: 0, y: 0, facing: 256, flags: 0 };
    expect(SnapshotSchema.safeParse({ ...keyframe, players: [player] }).success).toBe(false);
    expect(SnapshotSchema.safeParse({ ...keyframe, combo: 5 }).success).toBe(false);
  });

  it("rejects a match result with stars above 3 or a player count of 1", () => {
    expect(MatchResultSchema.safeParse({ ...matchResult, stars: 4 }).success).toBe(false);
    expect(MatchResultSchema.safeParse({ ...matchResult, playerCount: 1 }).success).toBe(false);
  });

  it("requires exactly three ascending star thresholds in a difficulty profile", () => {
    const two = { ...matchStart.profile, starThresholds: [60, 120] };
    expect(DifficultyProfileSchema.safeParse(two).success).toBe(false);
    const notAscending = { ...matchStart.profile, starThresholds: [60, 180, 120] };
    expect(DifficultyProfileSchema.safeParse(notAscending).success).toBe(false);
  });

  it("rejects a gangplank env state with a negative phase or start tick", () => {
    const env = [{ id: "gangplank", phase: -1, since: 0 }];
    expect(SnapshotSchema.safeParse({ ...keyframe, env }).success).toBe(false);
    const env2 = [{ id: "gangplank", phase: 1, since: -5 }];
    expect(SnapshotSchema.safeParse({ ...keyframe, env: env2 }).success).toBe(false);
  });

  it("has distinct single-bit player flags", () => {
    const bits = Object.values(PLAYER_FLAG);
    expect(new Set(bits).size).toBe(bits.length);
    for (const bit of bits) {
      expect(bit & (bit - 1)).toBe(0);
    }
  });

  it("has a payload schema for every match event", () => {
    expect(Object.keys(matchServerPayloadSchemas).sort()).toEqual(
      ["match:end", "match:events", "match:saved", "match:snap", "match:start"].sort(),
    );
    expect(Object.keys(matchClientPayloadSchemas)).toEqual(["match:input"]);
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/protocol/match.test.ts
```
Expected: FAIL — `Error: Cannot find module './match' imported from …/packages/shared/src/protocol/match.test.ts`.

- [ ] **Step 6: Write the match protocol**

Create `packages/shared/src/protocol/match.ts`:
```ts
import { z } from "zod";
import { chefIdSchema, displayNameSchema, levelIdSchema, uuidSchema } from "../validation";

// Live match protocol (network-protocol.md §4), with the additions and the changed washDone
// event from contracts.md §1 (contracts.md wins where the two differ).
// Positions are integers in 1/100 tile.

const int = z.number().int();
const nonNegativeInt = int.min(0);
const percent = z.number().min(0).max(100);
const slotNumber = int.min(0).max(3);

// ---------------------------------------------------------------- shared value types

export const INGREDIENT_STATES = ["raw", "chopped", "cooked", "burnt"] as const;
export type IngredientState = (typeof INGREDIENT_STATES)[number];

export const COOKING_METHODS = ["boil", "fry", "grill", "steam"] as const;
export type CookingMethod = (typeof COOKING_METHODS)[number];

/** A star rating. */
export type Stars = 0 | 1 | 2 | 3;
export const StarsSchema: z.ZodType<Stars> = z.literal([0, 1, 2, 3]);

/** Bits of `PlayerSnap.flags` (contracts.md §1). */
export const PLAYER_FLAG = {
  /** |velocity| ≥ 0.1 tiles/s */
  moving: 1 << 0,
  /** dash ticks left > 0 */
  dashing: 1 << 1,
  /** chopped this tick */
  chopping: 1 << 2,
  /** washed this tick */
  washing: 1 << 3,
  /** Space held while holding the extinguisher */
  spraying: 1 << 4,
  connected: 1 << 5,
} as const;

// ---------------------------------------------------------------- difficulty profile

/** Replaces the map symbol at (x, y) before the grid is parsed (contracts.md §1). */
export interface TileOverride {
  /** Column, 0-based. */
  x: number;
  /** Row, 0-based. */
  y: number;
  /** A station symbol from MAP_SYMBOLS, or a crate letter defined in the level's legend. */
  symbol: string;
}
export const TileOverrideSchema: z.ZodType<TileOverride> = z.object({
  x: nonNegativeInt,
  y: nonNegativeInt,
  symbol: z.string().length(1),
});

/** Locked-in difficulty for one player count (game-design.md §8, contracts.md §1). Plain JSON. */
export interface DifficultyProfile {
  /** Seconds between scheduled orders. */
  orderInterval: number;
  /** Integer ≥ 1. */
  maxActiveOrders: number;
  /** recipeId → weight ≥ 0; keys are exactly the level's menu. */
  recipeWeights: Record<string, number>;
  /** Scales RecipeDef.deadlineSeconds. */
  deadlineMultiplier: number;
  /** Ascending scores for 1, 2 and 3 stars. */
  starThresholds: [number, number, number];
  /** Clean plates at start (0 when no menu dish uses a plate). */
  plateCount: number;
  /** Clean bowls at start (0 when no menu dish uses a bowl). */
  bowlCount: number;
  /** The complete list for this player count (not cumulative). */
  extraStations: TileOverride[];
}
export const DifficultyProfileSchema: z.ZodType<DifficultyProfile> = z.object({
  orderInterval: z.number().positive(),
  maxActiveOrders: int.min(1),
  recipeWeights: z.record(z.string().min(1), z.number().min(0)),
  deadlineMultiplier: z.number().positive(),
  starThresholds: z
    .tuple([nonNegativeInt, nonNegativeInt, nonNegativeInt])
    .refine(([one, two, three]) => one < two && two < three, "Star thresholds must ascend."),
  plateCount: nonNegativeInt,
  bowlCount: nonNegativeInt,
  extraStations: z.array(TileOverrideSchema),
});

// ---------------------------------------------------------------- snapshot parts

export interface PlayerSnap {
  slot: number;
  /** Centi-tiles. */
  x: number;
  y: number;
  /** 0–255 = 0–360°. */
  facing: number;
  /** Bit field, see PLAYER_FLAG. */
  flags: number;
  /** Only in the receiving player's own entry: velocity in centi-tiles/s. */
  vx?: number;
  vy?: number;
  /** Only in the receiving player's own entry: dash time left and cooldown left, in ticks. */
  dashT?: number;
  dashCd?: number;
}
export const PlayerSnapSchema: z.ZodType<PlayerSnap> = z.object({
  slot: slotNumber,
  x: int,
  y: int,
  facing: int.min(0).max(255),
  flags: nonNegativeInt,
  vx: int.optional(),
  vy: int.optional(),
  dashT: nonNegativeInt.optional(),
  dashCd: nonNegativeInt.optional(),
});

/** Where an item is. Every item has exactly one location. */
export type ItemLoc =
  | { t: "held"; slot: number }
  | { t: "station"; id: number }
  | { t: "in"; item: number; index: number }
  | { t: "floor"; x: number; y: number }
  | { t: "fly"; x: number; y: number; dx: number; dy: number };
export const ItemLocSchema: z.ZodType<ItemLoc> = z.discriminatedUnion("t", [
  z.object({ t: z.literal("held"), slot: slotNumber }),
  z.object({ t: z.literal("station"), id: nonNegativeInt }),
  z.object({ t: z.literal("in"), item: nonNegativeInt, index: nonNegativeInt }),
  z.object({ t: z.literal("floor"), x: int, y: int }),
  z.object({ t: z.literal("fly"), x: int, y: int, dx: int, dy: int }),
]);

export interface ItemSnap {
  id: number;
  /** Ingredient or equipment id, e.g. "pork", "pot", "plate". */
  def: string;
  state?: IngredientState;
  method?: CookingMethod;
  /** 0–100, current step. */
  progress?: number;
  /** 0–100 toward burnt (0 when not at risk). */
  burn?: number;
  /** Only for the carried or placed dirty stack. */
  stack?: { plates: number; bowls: number };
  loc: ItemLoc;
}
export const ItemSnapSchema: z.ZodType<ItemSnap> = z.object({
  id: nonNegativeInt,
  def: z.string().min(1),
  state: z.enum(INGREDIENT_STATES).optional(),
  method: z.enum(COOKING_METHODS).optional(),
  progress: percent.optional(),
  burn: percent.optional(),
  stack: z.object({ plates: nonNegativeInt, bowls: nonNegativeInt }).optional(),
  loc: ItemLocSchema,
});

export interface StationSnap {
  id: number;
  onFire?: boolean;
  /** Washing progress at a sink, 0–100. */
  progress?: number;
  /** Clean count on a plate stack; dirty count on a sink or dirty return. */
  plates?: number;
  /** Same, for bowls. */
  bowls?: number;
}
export const StationSnapSchema: z.ZodType<StationSnap> = z.object({
  id: nonNegativeInt,
  onFire: z.boolean().optional(),
  progress: percent.optional(),
  plates: nonNegativeInt.optional(),
  bowls: nonNegativeInt.optional(),
});

export interface OrderSnap {
  id: number;
  recipeId: string;
  /** Seconds. */
  timeLeft: number;
  /** Seconds, for the bar. */
  duration: number;
}
export const OrderSnapSchema: z.ZodType<OrderSnap> = z.object({
  id: nonNegativeInt,
  recipeId: z.string().min(1),
  timeLeft: z.number().min(0),
  duration: z.number().positive(),
});

/** One environment mechanic's state (Snapshot.env). Changes only when the phase changes. */
export interface EnvSnap {
  /** Mechanic id, e.g. "gangplank". */
  id: string;
  /** Mechanic-specific. gangplank: 0 = extended, 1 = retracted. */
  phase: number;
  /** Tick at which this phase began. */
  since: number;
}
export const EnvSnapSchema: z.ZodType<EnvSnap> = z.object({
  id: z.string().min(1),
  phase: nonNegativeInt,
  since: nonNegativeInt,
});

// ---------------------------------------------------------------- snapshot

export interface Snapshot {
  tick: number;
  /** true = keyframe: replace everything. */
  full: boolean;
  /** Last input seq processed for THIS client. */
  ack: number;
  /** Seconds, rounded to 0.1. */
  timeLeft: number;
  score: number;
  combo: number;
  /** Always all players. */
  players: PlayerSnap[];
  /** Changed or new items (all items if full). */
  items?: ItemSnap[];
  removedItems?: number[];
  /** Changed stations (all if full). */
  stations?: StationSnap[];
  /** Present when the order list changed (or full). */
  orders?: OrderSnap[];
  /** Dynamic level mechanics, when changed. */
  env?: EnvSnap[];
}
export const SnapshotSchema: z.ZodType<Snapshot> = z.object({
  tick: nonNegativeInt,
  full: z.boolean(),
  ack: nonNegativeInt,
  timeLeft: z.number().min(0),
  score: nonNegativeInt,
  combo: int.min(1).max(4),
  players: z.array(PlayerSnapSchema).max(4),
  items: z.array(ItemSnapSchema).optional(),
  removedItems: z.array(nonNegativeInt).optional(),
  stations: z.array(StationSnapSchema).optional(),
  orders: z.array(OrderSnapSchema).optional(),
  env: z.array(EnvSnapSchema).optional(),
});

// ---------------------------------------------------------------- match start

export interface MatchStartPlayer {
  userId: string;
  slot: number;
  chefId: string;
  displayName: string;
}
export const MatchStartPlayerSchema: z.ZodType<MatchStartPlayer> = z.object({
  userId: uuidSchema,
  slot: slotNumber,
  chefId: chefIdSchema,
  displayName: displayNameSchema,
});

export interface MatchStart {
  matchId: string;
  levelId: string;
  seed: number;
  playerCount: 2 | 3 | 4;
  /** The locked-in profile for this match. */
  profile: DifficultyProfile;
  players: MatchStartPlayer[];
  /** Server clock in ms, for the clock offset. */
  serverTime: number;
  /** Tick when play begins (after the countdown). */
  startsAtTick: number;
  /** Full initial state. */
  keyframe: Snapshot;
}
export const MatchStartSchema: z.ZodType<MatchStart> = z.object({
  matchId: uuidSchema,
  levelId: levelIdSchema,
  seed: int.min(0).max(0xffffffff),
  playerCount: z.literal([2, 3, 4]),
  profile: DifficultyProfileSchema,
  players: z.array(MatchStartPlayerSchema).min(1).max(4),
  serverTime: z.number().min(0),
  startsAtTick: nonNegativeInt,
  keyframe: SnapshotSchema,
});

// ---------------------------------------------------------------- game events

export type GameEvent =
  | { e: "orderNew"; id: number; recipeId: string }
  | {
      e: "orderServed";
      id: number;
      slot: number;
      base: number;
      tip: number;
      combo: number;
      total: number;
    }
  | { e: "orderExpired"; id: number; penalty: number }
  | { e: "dishRejected"; slot: number }
  | { e: "chopDone" | "cookDone"; itemId: number }
  /** The sink that finished washing a dish (contracts.md §1, O-2). */
  | { e: "washDone"; stationId: number }
  | { e: "burnWarning" | "burnt"; itemId: number }
  | { e: "fireStart" | "fireOut"; stationId: number }
  | { e: "pickup" | "place" | "throw" | "catch" | "trash"; slot: number; itemId: number }
  | { e: "interactRejected"; slot: number; reason: string }
  | { e: "countdown"; n: 3 | 2 | 1 | 0 }
  | { e: "playerLeft" | "playerBack"; slot: number };
export const GameEventSchema: z.ZodType<GameEvent> = z.discriminatedUnion("e", [
  z.object({ e: z.literal("orderNew"), id: nonNegativeInt, recipeId: z.string().min(1) }),
  z.object({
    e: z.literal("orderServed"),
    id: nonNegativeInt,
    slot: slotNumber,
    base: nonNegativeInt,
    tip: nonNegativeInt,
    combo: int.min(1).max(4),
    total: nonNegativeInt,
  }),
  z.object({ e: z.literal("orderExpired"), id: nonNegativeInt, penalty: nonNegativeInt }),
  z.object({ e: z.literal("dishRejected"), slot: slotNumber }),
  z.object({ e: z.enum(["chopDone", "cookDone"]), itemId: nonNegativeInt }),
  z.object({ e: z.literal("washDone"), stationId: nonNegativeInt }),
  z.object({ e: z.enum(["burnWarning", "burnt"]), itemId: nonNegativeInt }),
  z.object({ e: z.enum(["fireStart", "fireOut"]), stationId: nonNegativeInt }),
  z.object({
    e: z.enum(["pickup", "place", "throw", "catch", "trash"]),
    slot: slotNumber,
    itemId: nonNegativeInt,
  }),
  z.object({ e: z.literal("interactRejected"), slot: slotNumber, reason: z.string().min(1) }),
  z.object({ e: z.literal("countdown"), n: z.literal([3, 2, 1, 0]) }),
  z.object({ e: z.enum(["playerLeft", "playerBack"]), slot: slotNumber }),
]);
export const GameEventListSchema: z.ZodType<GameEvent[]> = z.array(GameEventSchema);

// ---------------------------------------------------------------- result

/** Per-player statistics for one match (stored in MatchParticipant). */
export interface PlayerMatchStats {
  ordersDelivered: number;
  itemsChopped: number;
  itemsCooked: number;
  dishesWashed: number;
  itemsThrown: number;
}
export const PlayerMatchStatsSchema: z.ZodType<PlayerMatchStats> = z.object({
  ordersDelivered: nonNegativeInt,
  itemsChopped: nonNegativeInt,
  itemsCooked: nonNegativeInt,
  dishesWashed: nonNegativeInt,
  itemsThrown: nonNegativeInt,
});

export interface MatchResult {
  matchId: string;
  levelId: string;
  playerCount: number;
  score: number;
  stars: Stars;
  starThresholds: [number, number, number];
  ordersCompleted: number;
  ordersFailed: number;
  tipsTotal: number;
  bestCombo: number;
  players: { userId: string; slot: number; stats: PlayerMatchStats }[];
}
export const MatchResultSchema: z.ZodType<MatchResult> = z.object({
  matchId: uuidSchema,
  levelId: levelIdSchema,
  playerCount: int.min(2).max(4),
  score: nonNegativeInt,
  stars: StarsSchema,
  starThresholds: z.tuple([nonNegativeInt, nonNegativeInt, nonNegativeInt]),
  ordersCompleted: nonNegativeInt,
  ordersFailed: nonNegativeInt,
  tipsTotal: nonNegativeInt,
  bestCombo: int.min(1).max(4),
  players: z
    .array(z.object({ userId: uuidSchema, slot: slotNumber, stats: PlayerMatchStatsSchema }))
    .min(1)
    .max(4),
});

/** `match:saved`: the result is in the database. `personalBests` is keyed by user id. */
export interface MatchSaved {
  matchId: string;
  personalBests: Record<string, boolean>;
}
export const MatchSavedSchema: z.ZodType<MatchSaved> = z.object({
  matchId: uuidSchema,
  personalBests: z.record(uuidSchema, z.boolean()),
});

// ---------------------------------------------------------------- input

/** One client tick of input. The client never sends positions, item ids or targets. */
export interface InputMsg {
  /** The client's tick number: increases by exactly 1 per message. */
  seq: number;
  /** Move vector, −1…1 per axis (the server clamps the length to 1). */
  mx: number;
  my: number;
  /** Dash pressed during this tick. */
  dash?: true;
  /** E pressed during this tick. */
  interact?: true;
  /** Q pressed during this tick. */
  throw?: true;
  /** Space held during this tick. */
  prep: boolean;
}
const axis = z.number().min(-1).max(1);
export const InputMsgSchema: z.ZodType<InputMsg> = z.object({
  seq: nonNegativeInt,
  mx: axis,
  my: axis,
  dash: z.literal(true).optional(),
  interact: z.literal(true).optional(),
  throw: z.literal(true).optional(),
  prep: z.boolean(),
});

// ---------------------------------------------------------------- event maps

/** Match events the server sends. */
export interface MatchServerEvents {
  "match:start": (payload: MatchStart) => void;
  "match:snap": (payload: Snapshot) => void;
  "match:events": (payload: GameEvent[]) => void;
  "match:end": (payload: MatchResult) => void;
  "match:saved": (payload: MatchSaved) => void;
}

/** Match events the client sends. `match:input` has no ack. */
export interface MatchClientEvents {
  "match:input": (payload: InputMsg) => void;
}

/** The zod schema for each match event payload, by event name. */
export const matchServerPayloadSchemas = {
  "match:start": MatchStartSchema,
  "match:snap": SnapshotSchema,
  "match:events": GameEventListSchema,
  "match:end": MatchResultSchema,
  "match:saved": MatchSavedSchema,
} as const;

export const matchClientPayloadSchemas = {
  "match:input": InputMsgSchema,
} as const;
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/protocol/match.test.ts
```
Expected: PASS — `Tests  40 passed (40)`.

- [ ] **Step 7: Write the failing REST test**

Create `packages/shared/src/protocol/rest.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { MATCH_ID, USER_A, USER_B } from "./fixtures";
import {
  ApiErrorSchema,
  HealthResponseSchema,
  LoginRequestSchema,
  MatchHistoryQuerySchema,
  MatchHistoryResponseSchema,
  ProfileResponseSchema,
  RegisterRequestSchema,
  SettingsResponseSchema,
  UpdateProfileRequestSchema,
  UpdateProfileResponseSchema,
  UpdateSettingsRequestSchema,
  UserResponseSchema,
  type MatchHistoryResponse,
  type ProfileDto,
  type SettingsDto,
} from "./rest";
import { roundTrip } from "./roundTrip";

const user = { id: USER_A, username: "Alice_01", displayName: "Alice", chefId: "tomato" };

const profile: ProfileDto = {
  userId: USER_A,
  username: "Alice_01",
  displayName: "Alice",
  chefId: "tomato",
  matchesPlayed: 12,
  ordersCompleted: 70,
  ordersFailed: 9,
  totalScore: 1450,
  bestScore: 212,
  totalStars: 5,
};

const settings: SettingsDto = {
  audio: { master: 0.8, music: 0.6, sfx: 0.9 },
  graphics: { quality: "medium" },
  keyBindings: { moveUp: "KeyW", interact: "KeyE", dash: "ShiftLeft" },
  language: "vi",
};

const history: MatchHistoryResponse = {
  matches: [
    {
      matchId: MATCH_ID,
      levelId: "starter-kitchen",
      playerCount: 2,
      startedAt: "2026-12-01T19:00:00.000Z",
      endedAt: "2026-12-01T19:04:03.250Z",
      finalScore: 134,
      stars: 2,
      ordersCompleted: 6,
      ordersFailed: 1,
      tipsTotal: 44,
      bestCombo: 3,
      slot: 0,
      chefId: "tomato",
      personalBest: true,
      stats: {
        ordersDelivered: 4,
        itemsChopped: 9,
        itemsCooked: 5,
        dishesWashed: 2,
        itemsThrown: 1,
      },
      players: [
        { userId: USER_A, displayName: "Alice", slot: 0, chefId: "tomato" },
        { userId: USER_B, displayName: "Bình", slot: 1, chefId: "basil" },
      ],
    },
  ],
  nextCursor: "eyJlbmRlZEF0IjoiMjAyNi0xMi0wMSJ9",
};

describe("REST DTO round trips", () => {
  it.each([
    ["ApiError", ApiErrorSchema, { error: { code: "validation", message: "Check the form." } }],
    [
      "ApiError with fields",
      ApiErrorSchema,
      { error: { code: "validation", message: "Check the form.", fields: { username: "taken" } } },
    ],
    ["UserResponse", UserResponseSchema, { user }],
    [
      "RegisterRequest",
      RegisterRequestSchema,
      { username: "Alice_01", email: "alice@example.com", password: "correct horse" },
    ],
    ["LoginRequest", LoginRequestSchema, { identifier: "Alice_01", password: "correct horse" }],
    [
      "ProfileResponse",
      ProfileResponseSchema,
      {
        profile,
        levelProgress: [
          { levelId: "starter-kitchen", bestScore: 212, bestStars: 3, matchesCompleted: 8 },
        ],
      },
    ],
    ["UpdateProfileRequest", UpdateProfileRequestSchema, { displayName: "Ali", chefId: "mango" }],
    ["UpdateProfileResponse", UpdateProfileResponseSchema, { profile }],
    ["UpdateSettingsRequest", UpdateSettingsRequestSchema, settings],
    ["SettingsResponse", SettingsResponseSchema, { settings }],
    ["MatchHistoryResponse", MatchHistoryResponseSchema, history],
    [
      "MatchHistoryResponse, last page",
      MatchHistoryResponseSchema,
      { matches: [], nextCursor: null },
    ],
    ["HealthResponse", HealthResponseSchema, { ok: true }],
  ] as const)("%s survives JSON unchanged", (_name, schema, value) => {
    expect(roundTrip(schema, value)).toEqual(value);
  });
});

describe("REST DTO rules", () => {
  it("normalises the register email", () => {
    const body = { username: "Alice_01", email: " Alice@Example.com", password: "correct horse" };
    expect(RegisterRequestSchema.parse(body).email).toBe("alice@example.com");
  });

  it("rejects a register body with a bad username, email or password", () => {
    const good = { username: "Alice_01", email: "alice@example.com", password: "correct horse" };
    expect(RegisterRequestSchema.safeParse({ ...good, username: "a" }).success).toBe(false);
    expect(RegisterRequestSchema.safeParse({ ...good, email: "nope" }).success).toBe(false);
    expect(RegisterRequestSchema.safeParse({ ...good, password: "short" }).success).toBe(false);
  });

  it("rejects an empty login identifier or password", () => {
    expect(LoginRequestSchema.safeParse({ identifier: " ", password: "x" }).success).toBe(false);
    expect(LoginRequestSchema.safeParse({ identifier: "alice", password: "" }).success).toBe(false);
  });

  it("requires at least one field in a profile update", () => {
    expect(UpdateProfileRequestSchema.safeParse({}).success).toBe(false);
    expect(UpdateProfileRequestSchema.safeParse({ chefId: "basil" }).success).toBe(true);
  });

  it("rejects out-of-range settings", () => {
    expect(
      UpdateSettingsRequestSchema.safeParse({ ...settings, audio: { ...settings.audio, sfx: 1.5 } })
        .success,
    ).toBe(false);
    expect(
      UpdateSettingsRequestSchema.safeParse({ ...settings, graphics: { quality: "ultra" } })
        .success,
    ).toBe(false);
    expect(UpdateSettingsRequestSchema.safeParse({ ...settings, language: "fr" }).success).toBe(
      false,
    );
    expect(
      UpdateSettingsRequestSchema.safeParse({ ...settings, keyBindings: { fly: "KeyF" } }).success,
    ).toBe(false);
  });

  it("reads the history query from strings, with a default limit of 20", () => {
    expect(MatchHistoryQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(MatchHistoryQuerySchema.parse({ cursor: "abc", limit: "5" })).toEqual({
      cursor: "abc",
      limit: 5,
    });
    expect(MatchHistoryQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(MatchHistoryQuerySchema.safeParse({ limit: "51" }).success).toBe(false);
  });

  it("only accepts { ok: true } as a health response", () => {
    expect(HealthResponseSchema.safeParse({ ok: false }).success).toBe(false);
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/protocol/rest.test.ts
```
Expected: FAIL — `Error: Cannot find module './rest' imported from …/packages/shared/src/protocol/rest.test.ts`.

- [ ] **Step 8: Write the REST DTOs**

Create `packages/shared/src/protocol/rest.ts`:
```ts
import { z } from "zod";
import {
  chefIdSchema,
  displayNameSchema,
  emailSchema,
  levelIdSchema,
  passwordSchema,
  PASSWORD_MAX_LENGTH,
  usernameSchema,
  uuidSchema,
  EMAIL_MAX_LENGTH,
} from "../validation";
import { PlayerMatchStatsSchema, StarsSchema, type PlayerMatchStats, type Stars } from "./match";

// REST API DTOs (network-protocol.md §1). Every route takes and returns JSON.

// ---------------------------------------------------------------- errors

/** Error codes named in network-protocol.md §1. `code` stays a string so new codes can be added. */
export const API_ERROR_CODES = [
  "validation",
  "username_taken",
  "email_taken",
  "invalid_credentials",
  "too_many_attempts",
  "unauthorized",
] as const;
export type KnownApiErrorCode = (typeof API_ERROR_CODES)[number];

/** The one error shape: `{ error: { code, message, fields? } }`. `fields` maps a field to a code. */
export interface ApiError {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
  };
}
export const ApiErrorSchema: z.ZodType<ApiError> = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
});

// ---------------------------------------------------------------- user

/** The public view of an account. Never contains another player's email or any hash. */
export interface UserDto {
  id: string;
  username: string;
  displayName: string;
  chefId: string;
}
export const UserDtoSchema: z.ZodType<UserDto> = z.object({
  id: uuidSchema,
  username: usernameSchema,
  displayName: displayNameSchema,
  chefId: chefIdSchema,
});

/** `{ user }`: the success body of register, login and me. */
export interface UserResponse {
  user: UserDto;
}
export const UserResponseSchema: z.ZodType<UserResponse> = z.object({ user: UserDtoSchema });

// ---------------------------------------------------------------- auth

/** POST /api/auth/register */
export interface RegisterRequest {
  username: string;
  email: string;
  password: string;
}
export const RegisterRequestSchema: z.ZodType<RegisterRequest> = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});

/** POST /api/auth/login. `identifier` is a username or an email. */
export interface LoginRequest {
  identifier: string;
  password: string;
}
export const LoginRequestSchema: z.ZodType<LoginRequest> = z.object({
  identifier: z.string().trim().min(1).max(EMAIL_MAX_LENGTH),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

// ---------------------------------------------------------------- profile

/** A player's profile and lifetime statistics. */
export interface ProfileDto {
  userId: string;
  username: string;
  displayName: string;
  chefId: string;
  matchesPlayed: number;
  ordersCompleted: number;
  ordersFailed: number;
  totalScore: number;
  bestScore: number;
  totalStars: number;
}
const count = z.number().int().min(0);
export const ProfileDtoSchema: z.ZodType<ProfileDto> = z.object({
  userId: uuidSchema,
  username: usernameSchema,
  displayName: displayNameSchema,
  chefId: chefIdSchema,
  matchesPlayed: count,
  ordersCompleted: count,
  ordersFailed: count,
  totalScore: count,
  bestScore: count,
  totalStars: count,
});

/** A player's best result on one level. */
export interface LevelProgressDto {
  levelId: string;
  bestScore: number;
  bestStars: Stars;
  matchesCompleted: number;
}
export const LevelProgressDtoSchema: z.ZodType<LevelProgressDto> = z.object({
  levelId: levelIdSchema,
  bestScore: count,
  bestStars: StarsSchema,
  matchesCompleted: count,
});

/** GET /api/profile */
export interface ProfileResponse {
  profile: ProfileDto;
  levelProgress: LevelProgressDto[];
}
export const ProfileResponseSchema: z.ZodType<ProfileResponse> = z.object({
  profile: ProfileDtoSchema,
  levelProgress: z.array(LevelProgressDtoSchema),
});

/** PATCH /api/profile. At least one field must be present. */
export interface UpdateProfileRequest {
  displayName?: string;
  chefId?: string;
}
export const UpdateProfileRequestSchema: z.ZodType<UpdateProfileRequest> = z
  .object({
    displayName: displayNameSchema.optional(),
    chefId: chefIdSchema.optional(),
  })
  .refine((body) => body.displayName !== undefined || body.chefId !== undefined, {
    message: "Change at least one field.",
  });

/** PATCH /api/profile success body. */
export interface UpdateProfileResponse {
  profile: ProfileDto;
}
export const UpdateProfileResponseSchema: z.ZodType<UpdateProfileResponse> = z.object({
  profile: ProfileDtoSchema,
});

// ---------------------------------------------------------------- settings

/** The rebindable actions (game-design.md §2). */
export const KEY_ACTIONS = [
  "moveUp",
  "moveDown",
  "moveLeft",
  "moveRight",
  "interact",
  "prepare",
  "dash",
  "throw",
  "settings",
] as const;
export type KeyAction = (typeof KEY_ACTIONS)[number];

export const LANGUAGES = ["en", "vi"] as const;
export type Language = (typeof LANGUAGES)[number];

export const GRAPHICS_QUALITIES = ["low", "medium", "high"] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

/** Per-account settings. `keyBindings` maps an action to a `KeyboardEvent.code`; missing = default. */
export interface SettingsDto {
  audio: { master: number; music: number; sfx: number };
  graphics: { quality: GraphicsQuality };
  keyBindings: Partial<Record<KeyAction, string>>;
  language: Language;
}
const volume = z.number().min(0).max(1);
export const SettingsDtoSchema: z.ZodType<SettingsDto> = z.object({
  audio: z.object({ master: volume, music: volume, sfx: volume }),
  graphics: z.object({ quality: z.enum(GRAPHICS_QUALITIES) }),
  keyBindings: z.partialRecord(z.enum(KEY_ACTIONS), z.string().min(1).max(32)),
  language: z.enum(LANGUAGES),
});

/** PUT /api/settings replaces all settings. */
export type UpdateSettingsRequest = SettingsDto;
export const UpdateSettingsRequestSchema: z.ZodType<UpdateSettingsRequest> = SettingsDtoSchema;

/** GET and PUT /api/settings success body. */
export interface SettingsResponse {
  settings: SettingsDto;
}
export const SettingsResponseSchema: z.ZodType<SettingsResponse> = z.object({
  settings: SettingsDtoSchema,
});

// ---------------------------------------------------------------- match history

export const MATCH_HISTORY_DEFAULT_LIMIT = 20;
export const MATCH_HISTORY_MAX_LIMIT = 50;

/** GET /api/matches?cursor=&limit= (query strings, so `limit` is coerced from text). */
export interface MatchHistoryQuery {
  cursor?: string;
  limit: number;
}
export const MatchHistoryQuerySchema: z.ZodType<MatchHistoryQuery, unknown> = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MATCH_HISTORY_MAX_LIMIT)
    .default(MATCH_HISTORY_DEFAULT_LIMIT),
});

/** One finished match, as seen by the player who asks. Times are ISO 8601 strings. */
export interface MatchHistoryEntry {
  matchId: string;
  levelId: string;
  playerCount: number;
  startedAt: string;
  endedAt: string;
  finalScore: number;
  stars: Stars;
  ordersCompleted: number;
  ordersFailed: number;
  tipsTotal: number;
  bestCombo: number;
  /** The asking player's own slot, chef, stats and personal-best flag. */
  slot: number;
  chefId: string;
  personalBest: boolean;
  stats: PlayerMatchStats;
  /** Everyone who started the match, by slot. */
  players: { userId: string; displayName: string; slot: number; chefId: string }[];
}
const slotNumber = z.number().int().min(0).max(3);
export const MatchHistoryEntrySchema: z.ZodType<MatchHistoryEntry> = z.object({
  matchId: uuidSchema,
  levelId: levelIdSchema,
  playerCount: z.number().int().min(2).max(4),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
  finalScore: count,
  stars: StarsSchema,
  ordersCompleted: count,
  ordersFailed: count,
  tipsTotal: count,
  bestCombo: z.number().int().min(1),
  slot: slotNumber,
  chefId: chefIdSchema,
  personalBest: z.boolean(),
  stats: PlayerMatchStatsSchema,
  players: z.array(
    z.object({
      userId: uuidSchema,
      displayName: displayNameSchema,
      slot: slotNumber,
      chefId: chefIdSchema,
    }),
  ),
});

/** GET /api/matches success body. `nextCursor` is null on the last page. */
export interface MatchHistoryResponse {
  matches: MatchHistoryEntry[];
  nextCursor: string | null;
}
export const MatchHistoryResponseSchema: z.ZodType<MatchHistoryResponse> = z.object({
  matches: z.array(MatchHistoryEntrySchema),
  nextCursor: z.string().min(1).nullable(),
});

// ---------------------------------------------------------------- health

/** GET /api/health */
export interface HealthResponse {
  ok: true;
}
export const HealthResponseSchema: z.ZodType<HealthResponse> = z.object({ ok: z.literal(true) });
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/protocol/rest.test.ts
```
Expected: PASS — `Tests  20 passed (20)`.

- [ ] **Step 9: Write the failing room test**

Create `packages/shared/src/protocol/room.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { keyframe, MATCH_ID, USER_A, USER_B } from "./fixtures";
import {
  EmptyPayloadSchema,
  ErrSchema,
  OkAckSchema,
  RoomAckSchema,
  RoomClosedSchema,
  roomClientPayloadSchemas,
  RoomJoinPayloadSchema,
  RoomResyncAckSchema,
  roomServerPayloadSchemas,
  RoomSetChefPayloadSchema,
  RoomSetLevelPayloadSchema,
  RoomSetReadyPayloadSchema,
  RoomStateSchema,
  SOCKET_ERROR_CODES,
  type RoomState,
} from "./room";
import { roundTrip } from "./roundTrip";

const roomState: RoomState = {
  code: "K7MPQ2",
  phase: "lobby",
  hostUserId: USER_A,
  levelId: "starter-kitchen",
  players: [
    {
      userId: USER_A,
      slot: 0,
      displayName: "Alice",
      chefId: "tomato",
      ready: true,
      connected: true,
    },
    {
      userId: USER_B,
      slot: 1,
      displayName: "Bình",
      chefId: "basil",
      ready: false,
      connected: false,
    },
  ],
  matchId: null,
};

describe("room payload round trips", () => {
  it.each([
    ["RoomState", RoomStateSchema, roomState],
    [
      "RoomState in a match",
      RoomStateSchema,
      { ...roomState, phase: "playing", matchId: MATCH_ID },
    ],
    ["empty payload", EmptyPayloadSchema, {}],
    ["room:join", RoomJoinPayloadSchema, { code: "K7MPQ2" }],
    ["room:setReady", RoomSetReadyPayloadSchema, { ready: true }],
    ["room:setChef", RoomSetChefPayloadSchema, { chefId: "peach" }],
    ["room:setLevel", RoomSetLevelPayloadSchema, { levelId: "night-market" }],
    ["room:closed", RoomClosedSchema, { reason: "idle" }],
    ["Err", ErrSchema, { ok: false, code: "room_full" }],
    ["room ack", RoomAckSchema, { ok: true, room: roomState }],
    ["room ack error", RoomAckSchema, { ok: false, code: "room_not_found" }],
    ["resync ack", RoomResyncAckSchema, { ok: true, room: roomState, keyframe }],
    ["resync ack without keyframe", RoomResyncAckSchema, { ok: true, room: roomState }],
    ["ok ack", OkAckSchema, { ok: true }],
  ] as const)("%s survives JSON unchanged", (_name, schema, value) => {
    expect(roundTrip(schema, value)).toEqual(value);
  });
});

describe("room payload rules", () => {
  it("normalises a typed room code", () => {
    expect(RoomJoinPayloadSchema.parse({ code: " k7mpq2" })).toEqual({ code: "K7MPQ2" });
  });

  it("rejects a room with no players or more than 4", () => {
    expect(RoomStateSchema.safeParse({ ...roomState, players: [] }).success).toBe(false);
    const five = [0, 1, 2, 3, 3].map((slot) => ({ ...roomState.players[0], slot }));
    expect(RoomStateSchema.safeParse({ ...roomState, players: five }).success).toBe(false);
  });

  it("rejects a slot outside 0–3 and an unknown phase", () => {
    const badSlot = { ...roomState.players[0], slot: 4 };
    expect(RoomStateSchema.safeParse({ ...roomState, players: [badSlot] }).success).toBe(false);
    expect(RoomStateSchema.safeParse({ ...roomState, phase: "paused" }).success).toBe(false);
  });

  it("rejects an Err with an unknown code", () => {
    expect(ErrSchema.safeParse({ ok: false, code: "oops" }).success).toBe(false);
  });

  it("knows all 14 socket error codes", () => {
    expect(SOCKET_ERROR_CODES).toHaveLength(14);
  });

  it("has a payload schema for every room event", () => {
    expect(Object.keys(roomClientPayloadSchemas).sort()).toEqual(
      [
        "room:backToLobby",
        "room:create",
        "room:join",
        "room:leave",
        "room:restart",
        "room:resync",
        "room:setChef",
        "room:setLevel",
        "room:setReady",
        "room:start",
      ].sort(),
    );
    expect(Object.keys(roomServerPayloadSchemas).sort()).toEqual(
      ["room:closed", "room:state", "session:expired", "session:replaced"].sort(),
    );
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/protocol/room.test.ts
```
Expected: FAIL — `Error: Cannot find module './room' imported from …/packages/shared/src/protocol/room.test.ts`.

- [ ] **Step 10: Write the room protocol**

Create `packages/shared/src/protocol/room.ts`:
```ts
import { z } from "zod";
import {
  chefIdSchema,
  displayNameSchema,
  levelIdSchema,
  roomCodeSchema,
  uuidSchema,
} from "../validation";
import { SnapshotSchema, type Snapshot } from "./match";

// Rooms and lobby over Socket.IO (network-protocol.md §2–§3).

// ---------------------------------------------------------------- errors and acks

/** Socket error codes (network-protocol.md §2). */
export const SOCKET_ERROR_CODES = [
  "unauthorized",
  "invalid_payload",
  "rate_limited",
  "room_not_found",
  "room_full",
  "match_in_progress",
  "already_in_room",
  "not_in_room",
  "not_host",
  "not_enough_players",
  "players_not_ready",
  "invalid_level",
  "invalid_chef",
  "wrong_phase",
] as const;
export type SocketErrorCode = (typeof SOCKET_ERROR_CODES)[number];
export const SocketErrorCodeSchema = z.enum(SOCKET_ERROR_CODES);

/** A successful ack: `{ ok: true }` plus the request's result fields. */
export type Ok<T extends object = Record<never, never>> = { ok: true } & T;
/** A failed ack. */
export interface Err {
  ok: false;
  code: SocketErrorCode;
}
/** What a lobby request's ack callback receives. */
export type AckResponse<T extends object = Record<never, never>> = Ok<T> | Err;
/** The ack callback a lobby request passes as its last argument. */
export type Ack<T extends object = Record<never, never>> = (response: AckResponse<T>) => void;

export const ErrSchema: z.ZodType<Err> = z.object({
  ok: z.literal(false),
  code: SocketErrorCodeSchema,
});

/** Builds the schema of an ack whose success adds `shape` to `{ ok: true }`. */
export function ackResponseSchema<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), ...shape }),
    z.object({ ok: z.literal(false), code: SocketErrorCodeSchema }),
  ]);
}

// ---------------------------------------------------------------- room state

export const ROOM_PHASES = ["lobby", "countdown", "playing", "results"] as const;
export type RoomPhase = (typeof ROOM_PHASES)[number];

export interface RoomPlayer {
  userId: string;
  slot: 0 | 1 | 2 | 3;
  displayName: string;
  chefId: string;
  ready: boolean;
  connected: boolean;
}
export const RoomPlayerSchema: z.ZodType<RoomPlayer> = z.object({
  userId: uuidSchema,
  slot: z.literal([0, 1, 2, 3]),
  displayName: displayNameSchema,
  chefId: chefIdSchema,
  ready: z.boolean(),
  connected: z.boolean(),
});

export interface RoomState {
  /** 6 characters from ABCDEFGHJKLMNPQRSTUVWXYZ23456789. */
  code: string;
  phase: RoomPhase;
  hostUserId: string;
  levelId: string;
  /** 1–4, ordered by slot. */
  players: RoomPlayer[];
  matchId: string | null;
}
export const RoomStateSchema: z.ZodType<RoomState> = z.object({
  code: roomCodeSchema,
  phase: z.enum(ROOM_PHASES),
  hostUserId: uuidSchema,
  levelId: levelIdSchema,
  players: z.array(RoomPlayerSchema).min(1).max(4),
  matchId: uuidSchema.nullable(),
});

// ---------------------------------------------------------------- client → server payloads

/** `{}`: the payload of room:create, leave, start, restart, backToLobby and resync. */
export type EmptyPayload = Record<never, never>;
export const EmptyPayloadSchema: z.ZodType<EmptyPayload> = z.object({});

export interface RoomJoinPayload {
  /** Case-insensitive as typed; the schema trims and uppercases it. */
  code: string;
}
export const RoomJoinPayloadSchema: z.ZodType<RoomJoinPayload, unknown> = z.object({
  code: roomCodeSchema,
});

export interface RoomSetReadyPayload {
  ready: boolean;
}
export const RoomSetReadyPayloadSchema: z.ZodType<RoomSetReadyPayload> = z.object({
  ready: z.boolean(),
});

export interface RoomSetChefPayload {
  chefId: string;
}
export const RoomSetChefPayloadSchema: z.ZodType<RoomSetChefPayload> = z.object({
  chefId: chefIdSchema,
});

export interface RoomSetLevelPayload {
  levelId: string;
}
export const RoomSetLevelPayloadSchema: z.ZodType<RoomSetLevelPayload> = z.object({
  levelId: levelIdSchema,
});

// ---------------------------------------------------------------- ack results

/** room:create and room:join: `{ ok, room }`. */
export interface RoomResult {
  room: RoomState;
}
export const RoomAckSchema = ackResponseSchema({ room: RoomStateSchema });

/** room:resync: `{ ok, room, keyframe? }`. */
export interface RoomResyncResult {
  room: RoomState;
  keyframe?: Snapshot;
}
export const RoomResyncAckSchema = ackResponseSchema({
  room: RoomStateSchema,
  keyframe: SnapshotSchema.optional(),
});

/** Requests whose ack is just `{ ok }`. */
export const OkAckSchema = ackResponseSchema({});

// ---------------------------------------------------------------- server → client payloads

/** room:closed */
export interface RoomClosed {
  /** Why the room was closed, for example "idle". */
  reason: string;
}
export const RoomClosedSchema: z.ZodType<RoomClosed> = z.object({ reason: z.string().min(1) });

// ---------------------------------------------------------------- event maps

/** Lobby requests the client sends. Each ends with an ack callback. */
export interface RoomClientEvents {
  "room:create": (payload: EmptyPayload, ack: Ack<RoomResult>) => void;
  "room:join": (payload: RoomJoinPayload, ack: Ack<RoomResult>) => void;
  "room:leave": (payload: EmptyPayload, ack: Ack) => void;
  "room:setReady": (payload: RoomSetReadyPayload, ack: Ack) => void;
  "room:setChef": (payload: RoomSetChefPayload, ack: Ack) => void;
  "room:setLevel": (payload: RoomSetLevelPayload, ack: Ack) => void;
  "room:start": (payload: EmptyPayload, ack: Ack) => void;
  "room:restart": (payload: EmptyPayload, ack: Ack) => void;
  "room:backToLobby": (payload: EmptyPayload, ack: Ack) => void;
  "room:resync": (payload: EmptyPayload, ack: Ack<RoomResyncResult>) => void;
}

/** Room and session events the server sends. */
export interface RoomServerEvents {
  "room:state": (payload: RoomState) => void;
  "room:closed": (payload: RoomClosed) => void;
  "session:replaced": (payload: EmptyPayload) => void;
  "session:expired": (payload: EmptyPayload) => void;
}

/** The zod schema for each client room request payload, by event name. */
export const roomClientPayloadSchemas = {
  "room:create": EmptyPayloadSchema,
  "room:join": RoomJoinPayloadSchema,
  "room:leave": EmptyPayloadSchema,
  "room:setReady": RoomSetReadyPayloadSchema,
  "room:setChef": RoomSetChefPayloadSchema,
  "room:setLevel": RoomSetLevelPayloadSchema,
  "room:start": EmptyPayloadSchema,
  "room:restart": EmptyPayloadSchema,
  "room:backToLobby": EmptyPayloadSchema,
  "room:resync": EmptyPayloadSchema,
} as const;

/** The zod schema for each server room event payload, by event name. */
export const roomServerPayloadSchemas = {
  "room:state": RoomStateSchema,
  "room:closed": RoomClosedSchema,
  "session:replaced": EmptyPayloadSchema,
  "session:expired": EmptyPayloadSchema,
} as const;
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/protocol/room.test.ts
```
Expected: PASS — `Tests  20 passed (20)`.

- [ ] **Step 11: Write the failing index test**

Replace the whole content of `packages/shared/src/index.test.ts` with:
```ts
import { describe, expect, it } from "vitest";
import * as shared from "./index";
import type { ClientToServerEvents, ServerToClientEvents } from "./index";

describe("@kc/shared", () => {
  it("exports the simulation tick rate", () => {
    expect(shared.TICK_RATE).toBe(60);
  });

  it("exports a payload schema for every socket event", () => {
    const clientEvents: (keyof ClientToServerEvents)[] = [
      "room:create",
      "room:join",
      "room:leave",
      "room:setReady",
      "room:setChef",
      "room:setLevel",
      "room:start",
      "room:restart",
      "room:backToLobby",
      "room:resync",
      "match:input",
    ];
    const serverEvents: (keyof ServerToClientEvents)[] = [
      "room:state",
      "room:closed",
      "session:replaced",
      "session:expired",
      "match:start",
      "match:snap",
      "match:events",
      "match:end",
      "match:saved",
    ];
    const clientSchemas = {
      ...shared.roomClientPayloadSchemas,
      ...shared.matchClientPayloadSchemas,
    };
    const serverSchemas = {
      ...shared.roomServerPayloadSchemas,
      ...shared.matchServerPayloadSchemas,
    };
    expect(Object.keys(clientSchemas).sort()).toEqual([...clientEvents].sort());
    expect(Object.keys(serverSchemas).sort()).toEqual([...serverEvents].sort());
  });
});
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run packages/shared/src/index.test.ts
```
Expected: FAIL — the "exports a payload schema for every socket event" test fails (the index from Task 2 exports only the constants, so the schema maps are `undefined` and the key lists are empty).

- [ ] **Step 12: Write the package index**

Replace the whole content of `packages/shared/src/index.ts` with:
```ts
import type { MatchClientEvents, MatchServerEvents } from "./protocol/match";
import type { RoomClientEvents, RoomServerEvents } from "./protocol/room";

export * from "./constants";
export * from "./validation";
export * from "./protocol/rest";
export * from "./protocol/room";
export * from "./protocol/match";

/** Every event the client sends (Socket.IO `ClientToServerEvents`). */
export interface ClientToServerEvents extends RoomClientEvents, MatchClientEvents {}

/** Every event the server sends (Socket.IO `ServerToClientEvents`). */
export interface ServerToClientEvents extends RoomServerEvents, MatchServerEvents {}
```

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec vitest run --project @kc/shared
```
Expected: PASS — `Test Files  6 passed (6)`, `Tests  115 passed (115)`.

- [ ] **Step 13: Type-check and lint the package, and check its dependants still compile**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm --filter @kc/shared --filter @kc/game-core typecheck && pnpm exec vitest run --project @kc/game-core && pnpm exec eslint packages/shared && pnpm exec prettier --check packages/shared; echo "exit $?"
```
Expected: two `typecheck: Done` lines (the schemas' `z.ZodType<…>` annotations are where a mismatch between a schema and its type would show up), `Tests  1 passed (1)` for `@kc/game-core` (it imports `TICK_RATE`), no ESLint output (no `any`), `All matched files use Prettier code style!`, `exit 0`.

- [ ] **Step 14: Commit**

```bash
cd /e/Project/kitchen-chaos && git add packages/shared/src && git commit -m "Add shared protocol types and zod schemas with round-trip tests" -m "Claude-Session: https://claude.ai/code/session_013QapQ3JW2gWseoepfNXLnN"
```
If `git add` or `git commit` fails because `.git/index.lock` exists, another task is committing: wait 5 seconds and retry (up to 10 times); never delete the lock. Expected: one commit with 14 files under `packages/shared/src/` (11 new; `constants.ts`, `index.ts` and `index.test.ts` changed) and nothing outside `packages/shared/`.

---

### Task 7: README and clean-state check

**Difficulty:** medium — the README is given, but the final check runs the whole milestone from a fresh clone and any failure must be traced to the task that owns the file.

**Milestone:** 1.7 (the push is done by the orchestrator, not by this task)

**Runs after Tasks 1–6 are all committed.**

**Owns (only these paths may change):** `README.md`.

**Files:**
- Modify: `README.md` (replace)

**Interfaces:**
- Consumes: everything from Tasks 1–6 — root scripts `db:up`, `db:down`, `db:migrate`, `dev`, `lint`, `typecheck`, `test`, `test:integration`, `check`, `build`, `start`, `e2e`; `.env.example`; `docker-compose.yml` (project `kitchen-chaos`, service `postgres`); the server on `:3000` with `GET /api/health`; the web app on `:5173` with the status badge `data-testid="server-status"`.
- Produces: `README.md` with local setup instructions; a verified "Done when" for Milestone 1: a fresh clone runs `pnpm install`, `pnpm db:up`, `pnpm db:migrate`, `pnpm dev` and `pnpm check` with no errors.

**If a check fails:** do not fix files you do not own. Find which task owns the failing file (`package.json`, configs and `scripts/` → Task 1; `packages/*` scaffolding, the app `package.json` files, Vitest configs, `tests/lint/` → Task 2; Docker, Prisma, `.env.example`, `apps/server/src/db/`, `tests/integration/` → Task 3; the rest of `apps/server/` → Task 4; `apps/web/` → Task 5; `packages/shared/src/` → Task 6), stop, and report the command, its output and the owning task.

- [ ] **Step 1: Confirm Tasks 1–6 are committed**

Run:
```bash
cd /e/Project/kitchen-chaos && git status --short && git log --oneline -8
```
Expected: `git status --short` prints nothing except possibly untracked files the tasks were told not to commit (none expected), and the log shows the six task commits on top of the planning-docs commits.

- [ ] **Step 2: Write the README**

Replace the whole content of `README.md` with:
````markdown
# Kitchen Chaos

An online 3D co-op cooking game for 2–4 friends, played in the browser. Work in progress: Milestone 1 (project foundation) is built: the workspace, database, server and web skeletons, and the shared network protocol. There is no gameplay yet.

## Requirements

- Node.js 24 or newer
- pnpm 12 (`corepack enable`, then `corepack prepare pnpm@12.28.0 --activate`)
- Docker Desktop with Docker Compose, running

## Local setup

```sh
git clone <repository-url> kitchen-chaos
cd kitchen-chaos
cp .env.example .env    # local development values; edit if you need other ports
pnpm install            # also generates the Prisma client
pnpm db:up              # starts PostgreSQL 17 and waits until it is healthy
pnpm db:migrate         # applies the migrations to the development database
pnpm dev                # server on http://localhost:3000, web app on http://localhost:5173
```

Open http://localhost:5173. The page shows a lit 3D box and "Server online".

`pnpm db:up` creates two databases in one container: `kitchen_chaos` for development and `kitchen_chaos_test` for the integration tests. PostgreSQL listens on `127.0.0.1:5432` with user and password `kitchen` (local development only). `pnpm db:down` stops the container and keeps the data. To start from an empty database, run `docker compose down -v` (this deletes all local data).

## Commands

| Command                                      | Does                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `pnpm db:up` / `pnpm db:down`                | Start or stop the Compose PostgreSQL container.                                                         |
| `pnpm db:migrate`                            | `prisma migrate dev` on the development database.                                                       |
| `pnpm dev`                                   | Server on `:3000` (`tsx watch`) and web on `:5173` (Vite, proxying `/api` and `/socket.io` to `:3000`). |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | ESLint + Prettier check / `tsc --noEmit` in all packages / Vitest unit tests.                           |
| `pnpm test:integration`                      | Vitest tests against the `kitchen_chaos_test` database (applies the migrations first).                  |
| `pnpm check`                                 | `lint`, `typecheck`, `test`, `test:integration`. Needs `pnpm db:up`.                                    |
| `pnpm format`                                | Rewrites all files with Prettier.                                                                       |
| `pnpm build` / `pnpm start`                  | Builds the web app into `apps/web/dist` / runs the server.                                              |
| `pnpm e2e`                                   | Playwright end-to-end tests (added in Milestone 2).                                                     |

## Project structure

```
apps/server/          Express + Socket.IO server (authoritative game server)
apps/web/             React + Vite + React Three Fiber client
packages/shared/      Network protocol types and zod schemas, validation rules, constants
packages/game-content/  Recipes, ingredients, levels and chefs as data
packages/game-core/   Deterministic game simulation
packages/game-renderer/ Procedural Three.js models
prisma/               Database schema and migrations
tests/                Integration tests (tests/integration) and repo-level lint tests (tests/lint)
docs/                 Design documents and plans
```

Workspace packages export their TypeScript source directly; there is no per-package build step.

## Planning docs

- [Game design](docs/game-design.md): controls, ingredients, stations, the six recipes, scoring, difficulty and the three levels.
- [Architecture](docs/architecture.md): packages, data flow and key technical decisions.
- [Database schema](docs/database-schema.md): PostgreSQL tables, constraints and write rules.
- [Network protocol](docs/network-protocol.md): REST API and Socket.IO events.
- [Implementation plan](docs/implementation-plan.md): the eight milestones and their tasks.
````

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm exec prettier --check README.md
```
Expected: `All matched files use Prettier code style!`.

- [ ] **Step 3: Run the full check in the working tree**

Run:
```bash
cd /e/Project/kitchen-chaos && pnpm db:up && pnpm check; echo "exit $?"
```
Expected: lint passes (`All matched files use Prettier code style!`), six `typecheck: Done` lines and no root `tsc` output, unit tests `Test Files  16 passed (16)` / `Tests  167 passed (167)`, integration tests `Test Files  1 passed (1)` / `Tests  3 passed (3)`, `exit 0`.

- [ ] **Step 4: Clone into a fresh folder and run the documented setup from an empty database**

This repeats the README's setup in a brand-new clone (outside the repository) against an empty database volume. **`docker compose down -v` deletes all local development data**; in Milestone 1 there is none worth keeping.

Run:
```bash
cd /e/Project/kitchen-chaos && docker compose down -v && rm -rf "$TEMP/kc-fresh" && git clone -q /e/Project/kitchen-chaos "$TEMP/kc-fresh" && cd "$TEMP/kc-fresh" && cp .env.example .env && pnpm install && ls apps/server/src/generated/prisma/client.ts && pnpm db:up && pnpm db:migrate && pnpm check; echo "exit $?"
```
Expected:
- `pnpm install` ends with `Done in …` and `1 project script ran: . postinstall`, and the generated client exists (`apps/server/src/generated/prisma/client.ts` is listed).
- `pnpm db:up` shows `Container kitchen-chaos-postgres-1 Healthy` (the Compose project name is fixed to `kitchen-chaos`, so the fresh clone reuses the same container name; it starts from an empty volume, so the init script creates `kitchen_chaos_test`).
- `pnpm db:migrate` prints ``Applying migration `…_init` `` and `Your database is now in sync with your schema.`
- `pnpm check` gives the same results as Step 3, and the last line is `exit 0`.

- [ ] **Step 5: Check `pnpm dev` in a real browser**

Start both dev servers from the fresh clone:
```bash
cd "$TEMP/kc-fresh" && (pnpm dev > "$TEMP/kc-dev.log" 2>&1 &) ; sleep 12 ; cat "$TEMP/kc-dev.log" ; curl -s http://localhost:5173/api/health ; echo
```
Expected: the log shows `apps/server dev: Kitchen Chaos server listening on http://localhost:3000 (development)` and `apps/web dev:   VITE v8.4.2  ready in …`; the `curl` through the Vite proxy prints `{"ok":true}`.

Set up the browser checker outside the repository (skip the install if `$TEMP/kc-browser-check` already exists from Task 5):
```bash
mkdir -p "$TEMP/kc-browser-check" && cd "$TEMP/kc-browser-check" && npm init -y > /dev/null && npm install playwright-core@1.65.2
```
Create (or overwrite) `$TEMP/kc-browser-check/browser-check.mjs` with:
```js
// Opens the web app in headless Chrome and checks the page and its console.
// Usage: node browser-check.mjs <url> <online|offline-ok>
//   online      the server must be up: status "Server online" and no console errors at all
//   offline-ok  the server may be down: 502 responses for /api/health are allowed
import { chromium } from "playwright-core";

const url = process.argv[2] ?? "http://localhost:5173/";
const mode = process.argv[3] ?? "online";

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage();
const consoleErrors = [];
const failedResponses = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
page.on("response", (response) => {
  if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
});

await page.goto(url);
await page.waitForSelector("canvas", { timeout: 20_000 });
await page.waitForFunction(
  () => document.querySelector('[data-testid="server-status"]')?.textContent !== "Checking server…",
  null,
  { timeout: 10_000 },
);
await page.waitForTimeout(1_500);
const status = await page.textContent('[data-testid="server-status"]');
await page.screenshot({ path: "screenshot.png" });
await browser.close();

const onlyHealth502 =
  failedResponses.every((line) => /^502 .*\/api\/health$/.test(line)) &&
  consoleErrors.every((text) => text.includes("status of 502"));
const ok =
  mode === "online"
    ? status === "Server online" && consoleErrors.length === 0 && failedResponses.length === 0
    : onlyHealth502;

console.log(JSON.stringify({ status, consoleErrors, failedResponses }, null, 2));
console.log(ok ? "BROWSER CHECK PASSED" : "BROWSER CHECK FAILED");
process.exit(ok ? 0 : 1);
```

Run:
```bash
cd "$TEMP/kc-browser-check" && node browser-check.mjs http://localhost:5173/ online
```
Expected:
```
{
  "status": "Server online",
  "consoleErrors": [],
  "failedResponses": []
}
BROWSER CHECK PASSED
```
Open `$TEMP/kc-browser-check/screenshot.png` with your image-reading tool: it shows the "Kitchen Chaos" title, a green "Server online" badge and an orange rounded box with a shadow. (One console **warning**, `THREE.Clock: This module has been deprecated`, comes from React Three Fiber 9.8.2 with three 0.187 and is expected.)

Stop the dev servers (only the processes listening on ports 3000 and 5173) with PowerShell:
```powershell
Get-NetTCPConnection -LocalPort 3000,5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

- [ ] **Step 6: Clean up and return the database to the repository's Compose setup**

Run:
```bash
rm -rf "$TEMP/kc-fresh" && cd /e/Project/kitchen-chaos && pnpm db:up && pnpm db:migrate && git status --short
```
Expected: the container is recreated from the repository's own Compose file (`Healthy`), the migration is already applied (`Already in sync` or `Applying migration` if the volume was recreated), and `git status --short` shows only `M README.md`.

- [ ] **Step 7: Commit**

```bash
cd /e/Project/kitchen-chaos && git add README.md && git commit -m "Document local setup for Milestone 1" -m "Claude-Session: https://claude.ai/code/session_013QapQ3JW2gWseoepfNXLnN"
```
Expected: one commit with `README.md` only. Do not push: the orchestrator pushes after judging the milestone.
