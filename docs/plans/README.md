# How the plans in this folder work

The build runs as several **tracks** in parallel. Each track owns a set of directories and has its own plan file here. One orchestrator hands each task to a fresh sub-agent that sees only that task's text plus the repository, then a separate sub-agent reviews the result.

| Plan | Track | Owns (only these paths may be changed) |
|---|---|---|
| `m1-foundation.md` | Foundation (ran first; done) | the whole repo scaffold |
| `contracts.md` | — | Cross-package types every track builds against. Reference, not a task list. It wins over the five spec documents. |
| `track-content.md` | Content | `packages/game-content/**` |
| `track-core.md` | Simulation | `packages/game-core/**` |
| `track-renderer.md` | Renderer | `packages/game-renderer/**` |
| `track-server.md` | Server | `apps/server/**`, `tests/integration/**`, `packages/shared/src/**` (after the foundation; changes to the wire types follow `contracts.md` §1) |
| `track-web.md` | Web client | `apps/web/**` except `apps/web/src/audio/**` |
| `track-audio.md` | Audio | `apps/web/src/audio/**` |
| `../implementation-plan.md`, tasks marked *(gate)* | Integration (orchestrator) | `tests/e2e/**`, `playwright.config.ts`, and in Milestone 8 `Dockerfile`, `docker-compose.prod.yml`, `docs/deployment.md`, `docs/known-limitations.md` |

The specification is the five documents in `docs/`: `game-design.md`, `architecture.md`, `database-schema.md`, `network-protocol.md`, `implementation-plan.md`. Shared identifiers are in `id-registry.md`. The master plan's milestones remain the integration gates: a milestone is done when its "Done when" line is true. The renderer's public API is owned by `track-renderer.md` ("## Public API") and the audio engine's by `track-audio.md` ("## Public API"); `contracts.md` §6 points to them.

## Format of a track plan

Start with:

```
# <Track name> Plan

**Goal:** one sentence.
**Owns:** the paths this track may change.
**Spec:** the doc sections this track implements.

## Dependencies to install
Every npm package the track needs, per workspace package, with the exact version verified by `npm view <pkg> version` (latest stable, never a pre-release). Tasks must NOT run `pnpm add` or edit any `package.json` or the lockfile: the orchestrator installs everything listed here in one step, so parallel tracks never fight over the lockfile.

## Needs from other tracks
Exact names, with the plan and task that provides each. Anything you had to assume goes under "Assumptions to reconcile".

## Global Constraints
The constraints that bind every task, one line each.
```

Then the tasks, headed `### Task 1: Name`, `### Task 2: Name`, … (the heading must match `^### Task [0-9]+:`; never start a line inside a code block with `### Task`). Order them so each depends only on earlier ones. Each task has:

- `**Difficulty:** easy | medium | hard`, with one sentence saying why. easy = mechanical, one or two files, no design choices left. medium = several files or real integration. hard = design judgment or subtle correctness. This picks the model and effort of the implementer.
- `**Milestone:**` the master-plan task numbers it covers (for example `4.3`).
- `**Depends on:**` earlier tasks in this plan, and items from other tracks.
- `**Files:**` every file created or changed, exact repo-relative paths.
- `**Interfaces:**` Consumes (exact names and where they come from) and Produces (exact exported names with full TypeScript signatures; these are binding for later tasks).
- `**Behaviour:**` the rules to implement, as a precise list. Point to the spec section for the full rule and restate every number you rely on.
- `**Tests:**` the test cases to write first, each as a one-line statement of input and expected result. These are the acceptance criteria.
- `**Done when:**` the exact command to run and what must be true.

## Level of detail

Tasks give exact interfaces, exact behaviour and exact test cases. They do **not** contain the implementation code: the implementer writes it test-first. Include code only where the exact text matters (a type definition, a config file, a tricky algorithm you want done one specific way).

A task must be understandable by someone who reads only that task, the files it names, and the spec sections it points to. Size tasks so one agent can finish one in a single sitting: roughly one module with its tests.

## Rules for every task

- Change only paths the track owns. If a task seems to need a change elsewhere, say so in the plan under "Needs from other tracks".
- Test-first wherever there is logic. Test output must be clean: no warnings.
- TypeScript `strict`, no `any`. `game-core` and `game-content` import no rendering, UI, network, database or Node-only modules.
- Each task ends with one commit of only its own files, naming them: `git add <paths>` then `git commit -m "…" -- <paths>` (a plain `git commit` would also commit whatever another agent has staged). The commit message's last line is exactly:
  `Claude-Session: https://claude.ai/code/session_013QapQ3JW2gWseoepfNXLnN`
- Never `git push`. The orchestrator pushes at milestone gates.
- No placeholders ("TBD", "handle edge cases", "similar to Task N").
- Never run `pnpm add` or `pnpm install`, and never edit a `package.json`, the lockfile or root configuration: dependencies are installed centrally. TypeScript is 6.0.3. The game server listens on port 122.

## Status

- Plans: `m1-foundation.md` (built and pushed), `contracts.md`, `id-registry.md`, and the six track plans `track-content.md`, `track-core.md`, `track-renderer.md`, `track-server.md`, `track-web.md`, `track-audio.md`. All of them, and the five spec documents, went through one reconciliation pass against the orchestrator's rulings and the code built so far (`@kc/shared`, most of `@kc/game-content`, and the first tasks of the other tracks). A task that is already built carries a `**Status:** done (<commit>)` line, and an `**As built:**` note where the code differs from the task text.
- Two changes to the built `@kc/shared` code are still open (`contracts.md` §1.7: the `room:none` event and `MatchResult.players[].chefId`); the server track owns them.
- Running tests: packages have no `test` script of their own. From the repository root, run `pnpm exec vitest run --project <@kc/name> [path]`, for example `pnpm exec vitest run --project @kc/game-content packages/game-content/src/accessors.test.ts`. `pnpm test` runs every package, `pnpm test:integration` the server integration tests, and `pnpm check` everything.
