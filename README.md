# Kitchen Chaos

An online 3D co-op cooking game for 2–4 friends, played in the browser. Work in progress: Milestones 1 to 7 are complete (accounts, rooms, the three playable kitchens, content, visuals and audio, and saved matches with a profile and match history); Milestone 8 (testing and deployment) is next.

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
pnpm dev                # server on http://localhost:122, web app on http://localhost:5173
```

Open http://localhost:5173. The page shows a lit 3D box and "Server online".

`pnpm db:up` creates two databases in one container: `kitchen_chaos` for development and `kitchen_chaos_test` for the integration tests. PostgreSQL listens on `127.0.0.1:5432` with user and password `kitchen` (local development only). `pnpm db:down` stops the container and keeps the data. To start from an empty database, run `docker compose down -v` (this deletes all local data).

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
| `pnpm e2e`                                   | Playwright end-to-end tests (see "End-to-end tests" below).                                           |

### End-to-end tests

`pnpm e2e` runs the Playwright specs in `tests/e2e`. It needs `pnpm db:up`. It starts its own game server on port 4122 and `vite --mode test` on port 4173, and refuses to start if either port is taken. The game server runs under a small supervisor whose control API listens on 127.0.0.1:4124 (the persistence spec uses it to restart the server), so keep port 4124 free too. It uses only the `kitchen_chaos_test` database, on localhost. It is not part of `pnpm check`. Never run it at the same time as `pnpm test:integration`: that suite empties every table, including the accounts the end-to-end tests are using.

## Project structure

```
apps/server/          Express + Socket.IO server (authoritative game server)
apps/web/             React + Vite + React Three Fiber client
packages/shared/      Network protocol types and zod schemas, validation rules, constants
packages/game-content/  Recipes, ingredients, levels and chefs as data
packages/game-core/   Deterministic game simulation
packages/game-renderer/ Procedural Three.js models
prisma/               Database schema and migrations
tests/                Integration tests (tests/integration), end-to-end tests (tests/e2e) and repo-level lint tests (tests/lint)
docs/                 Design documents and plans
```

Workspace packages export their TypeScript source directly; there is no per-package build step.

## Planning docs

- [Game design](docs/game-design.md): controls, ingredients, stations, the six recipes, scoring, difficulty and the three levels.
- [Architecture](docs/architecture.md): packages, data flow and key technical decisions.
- [Database schema](docs/database-schema.md): PostgreSQL tables, constraints and write rules.
- [Network protocol](docs/network-protocol.md): REST API and Socket.IO events.
- [Implementation plan](docs/implementation-plan.md): the eight milestones and their tasks.
