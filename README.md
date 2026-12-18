# Kitchen Chaos

An original online 3D co-op cooking game for 2–4 players, played in PC browsers (the interface is in English and Vietnamese). You and your friends share a kitchen, chop, cook, plate and serve orders against the clock on three levels.

**Status (2026-12-18):** Milestones 1–7 are complete. Milestone 8 (testing and deployment) is in progress: the test matrix and the bug pass are done, the production build and the deployment guide are written, and the check that runs the production container end to end is still open.

## Requirements

- Node.js 24 or newer
- pnpm 12 (`corepack enable`, then `corepack prepare pnpm@12.28.0 --activate`)
- Docker Desktop with Docker Compose, running (for the development database)

## Quick start for development

```sh
git clone <repository-url> kitchen-chaos
cd kitchen-chaos
cp .env.example .env    # local development values; edit if you need other ports
pnpm install            # also generates the Prisma client
pnpm db:up              # starts PostgreSQL 17 and waits until it is healthy
pnpm db:migrate         # applies the migrations to the development database
pnpm dev                # server on http://localhost:122, web app on http://localhost:5173
```

Open http://localhost:5173. You see the login screen; register an account, create a room, and open a second browser profile to join it with the room code.

`pnpm db:up` creates two databases in one container: `kitchen_chaos` for development and `kitchen_chaos_test` for the integration and end-to-end tests. PostgreSQL listens on `127.0.0.1:5432` with user and password `kitchen` (local development only). `pnpm db:down` stops the container and keeps the data. To start from an empty database, run `docker compose down -v` (this deletes all local data).

## Commands

| Command                                      | Does                                                                                                  |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `pnpm db:up` / `pnpm db:down`                | Start or stop the Compose PostgreSQL container.                                                       |
| `pnpm db:migrate`                            | `prisma migrate dev` on the development database.                                                     |
| `pnpm dev`                                   | Server on `:122` (`tsx watch`) and web on `:5173` (Vite, proxying `/api` and `/socket.io` to `:122`). |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | ESLint + Prettier check / `tsc --noEmit` in all packages / Vitest unit tests.                         |
| `pnpm test:integration`                      | Vitest tests against the `kitchen_chaos_test` database (applies the migrations first).                |
| `pnpm check`                                 | `lint`, `typecheck`, `test`, `test:integration`. Needs `pnpm db:up`.                                  |
| `pnpm format`                                | Rewrites all files with Prettier.                                                                     |
| `pnpm build` / `pnpm start`                  | Builds the web app into `apps/web/dist` / runs the server.                                            |
| `pnpm e2e`                                   | Playwright end-to-end tests (see below).                                                              |

On a machine with many CPU cores and 16 GB of RAM, `pnpm test` starts one worker per core and can run out of memory. `pnpm test --maxWorkers=6` runs the same tests with fewer processes. Do not build a Docker image while the test suites run on such a machine.

### End-to-end tests

`pnpm e2e` runs the Playwright specs in `tests/e2e` in Chromium. It needs `pnpm db:up`. It starts its own game server on port 4122 and `vite --mode test` on port 4173, and refuses to start if either port is taken. The game server runs under a small supervisor whose control API listens on 127.0.0.1:4124 (the persistence spec uses it to restart the server), so keep port 4124 free too. It uses only the `kitchen_chaos_test` database, on localhost. It is not part of `pnpm check`. Never run it at the same time as `pnpm test:integration`: that suite empties every table, including the accounts the end-to-end tests are using.

## Project structure

```
apps/server/            Express + Socket.IO server (authoritative game server)
apps/web/               React + Vite + React Three Fiber client
packages/shared/        Network protocol types and zod schemas, validation rules, constants
packages/game-content/  Recipes, ingredients, levels and chefs as data
packages/game-core/     Deterministic game simulation
packages/game-renderer/ Procedural Three.js models
prisma/                 Database schema and migrations
tests/                  Integration tests (tests/integration), end-to-end tests (tests/e2e) and repo-level lint tests (tests/lint)
docs/                   Design documents, plans, deployment guide and known limitations
Dockerfile, docker-compose.prod.yml   Production image and production Compose project
```

Workspace packages export their TypeScript source directly; there is no per-package build step.

## Database in brief

PostgreSQL, through Prisma (`prisma/schema.prisma`). Seven models: `User` (account), `PlayerProfile` (display name, chef, lifetime totals), `PlayerSettings` (audio, graphics, key bindings, language), `Session` (a hashed session token per sign-in), `Match` (one finished match: level, score, stars, times), `MatchParticipant` (each player's slot, chef, stats and personal-best flag in a match) and `LevelProgress` (best score, best stars and matches played per player and level). Positions, items, orders in progress and rooms are never stored. The tables, constraints and write rules are in [docs/database-schema.md](docs/database-schema.md).

## Test results (2026-12-18, at commit cb4b385)

- `pnpm exec eslint .`, `pnpm typecheck` and `pnpm exec prettier --check .`: clean.
- `pnpm test`: 362 files, 6504 tests pass (measured at 0502701; the later commit changes one end-to-end test file only).
- `pnpm test:integration`: 14 files, 297 tests pass.
- `pnpm e2e`: 24 tests in 12 spec files, all pass (run as two invocations of 16 and 8 tests because one long run was stopped by low memory).
- Coverage: every case in the required-coverage table of [docs/implementation-plan.md](docs/implementation-plan.md) is covered (46 of 46). Real levels are played end to end with two players; the 3- and 4-player end-to-end matches run on the test kitchen.
- Real-browser passes (Chromium, 4 logged-in players on one PC): all three levels hold 60 fps at Low, Medium and High.

## Production and hosting

[docs/deployment.md](docs/deployment.md) explains the environment variables, migrations, the production build, running with Docker Compose, an HTTPS reverse proxy (Caddy), and hosting from a PC with a Cloudflare quick tunnel. What has been verified so far: the production-mode server (one port serving the built web app) was run locally, including cookies, WebSocket, `TRUST_PROXY` and a full two-player match with no Content-Security-Policy violations. The production container itself has not been run yet, and nothing is deployed publicly.

## Known limitations

The full list is in [docs/known-limitations.md](docs/known-limitations.md). The main ones:

- One server process holds every room and match in memory, so a server restart loses rooms and running matches. Saved accounts, scores and history survive.
- A result whose save fails six times in a row, or a server stop between the match ending and its save, loses that result.
- No email verification and no password reset.
- PC browsers only: no phone, tablet or touch support. Tested in Chromium only; Firefox was not tested, and Macs and Safari are not supported for now.
- Star thresholds and difficulty are model estimates that no human team has tuned yet.
- Small stutters at match start and at the first quality switch during a match.

## Next steps

- A human playtest on each level to tune star thresholds, difficulty and burn timing.
- Judge the sound by ear, and have the owner confirm the Vietnamese wording.
- Try Firefox, and Macs and Safari if anyone needs them.
- Run the production container end to end and fill in the verification section of the deployment guide.
- Cover the socket's periodic session re-check with an end-to-end test.
- Pin the Docker base images by digest and slim down the migrate image.

## Documents

- [Game design](docs/game-design.md): controls, ingredients, stations, the six recipes, scoring, difficulty and the three levels.
- [Architecture](docs/architecture.md): packages, data flow and key technical decisions.
- [Database schema](docs/database-schema.md): PostgreSQL tables, constraints and write rules.
- [Network protocol](docs/network-protocol.md): REST API and Socket.IO events.
- [Implementation plan](docs/implementation-plan.md): the eight milestones and their tasks.
- [Deployment](docs/deployment.md) and [known limitations](docs/known-limitations.md).
