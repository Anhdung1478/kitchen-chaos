# Kitchen Chaos

An original online 3D co-op cooking game for 1–4 players, played in PC browsers (the interface is in English and Vietnamese). Alone or with friends in one shared kitchen, you chop, cook, plate and serve orders against the clock. There are six chapters with 30 stages (90 stars): Starter Kitchen (Bếp Tập Sự), Night Market (Chợ Đêm), Floating Restaurant (Nhà Hàng Nổi), Busy Street (Phố Đông Người), Sky Balloons (Khinh Khí Cầu) and Volcano Rim (Miệng Núi Lửa). Winning a stage with 1 star opens the next one. In a room, the host's progress decides which stages can be played; everyone in the team keeps the stars in their own progress. Grilled bread can be filled without a plate, but serving needs a plate. There are 37 dishes of 2 to 4 ingredients in six families (bánh mì, rice, phở, rolls, ramen, curry); each stage offers two to six of them, and the first chapter only those of 2 or 3. A host who is alone in a room can start at once, without the ready flag. A forgotten password can be reset with a code sent by email.

The last three chapters make the kitchen itself the challenge:

- **Busy Street:** people walk through the kitchen and push chefs aside, and from the third stage cars knock out a chef on the road for 2 seconds.
- **Sky Balloons:** the kitchen is split between baskets over open sky, joined by planks that keep turning.
- **Volcano Rim:** eruptions drop embers that set the floor on fire, to be put out with the extinguisher.

**Status (2026-12-23):** Milestones 1–12 complete. Milestone 12 (chapters 4 to 6) was built, gated and looked at in a real browser on 2026-12-23: the game has 6 chapters, 30 stages and 90 stars. The production stack has been built, run and played through a Cloudflare quick tunnel; there is no public deployment.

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

Open http://localhost:5173. You see the login screen; register an account and create a room. You can start it alone at once; to play together, open a second browser profile and join with the room code.

After pulling new changes into an existing development database, run `pnpm install`, then `pnpm exec prisma migrate deploy` to apply the new migrations, then restart the server.

"Forgot password?" works without any mail set-up in development: the code is printed in the `pnpm dev` window. To send real mail, set the optional `SMTP_USER` and `SMTP_PASSWORD` in `.env`; the steps for a Gmail account are in [Mail in the deployment guide](docs/deployment.md#mail).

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
| `pnpm pictures:build`                        | Draws the pictures of food, chefs and the menu backdrops again from the 3D models (see below).        |
| `pnpm build` / `pnpm start`                  | Builds the web app into `apps/web/dist` / runs the server.                                            |
| `pnpm e2e`                                   | Playwright end-to-end tests (see below).                                                              |
| `pnpm e2e:prod`                              | A short smoke suite against the built web app served by the real server.                              |

On a machine with many CPU cores and 16 GB of RAM, `pnpm test` starts one worker per core and can run out of memory. `pnpm test --maxWorkers=6` runs the same tests with fewer processes. Do not build a Docker image while the test suites run on such a machine.

### Pictures of dishes, ingredients and chefs

The pictures in the lobby, on the order cards and in How to play are files in `apps/web/src/assets/pictures`, drawn beforehand from the game's own 3D models, and so are the kitchens behind the menus, the sharp ones in the lobby and the title picture behind the main menu and the sign-in screens. After a change to a model, a colour or the light, `pnpm test` fails and names the command: run `pnpm pictures:build`, look at the new pictures and commit the files it wrote. It needs Playwright's Chromium (`pnpm exec playwright install chromium`), no database and no running game.

### End-to-end tests

`pnpm e2e` runs the Playwright specs in `tests/e2e` in Chromium. It needs `pnpm db:up`. It starts its own game server on port 4122 and `vite --mode test` on port 4173, and refuses to start if either port is taken. The game server runs under a small supervisor whose control API listens on 127.0.0.1:4124 (the persistence spec uses it to restart the server), so keep port 4124 free too. It uses only the `kitchen_chaos_test` database, on localhost. It is not part of `pnpm check`. Never run it at the same time as `pnpm test:integration`: that suite empties every table, including the accounts the end-to-end tests are using.

## Opening all stages for one account

For testing, one account can have every stage open. With the database running and migrated:

```sh
pnpm -s account:all-stages <e-mail> on    # "off" takes it back
```

It uses `DATABASE_URL` from the environment or `.env`, and prints whether that database is local or remote and whether it worked. `-s` keeps pnpm from echoing the address. The player sees the change when they next enter a room or load the profile. Stars and history stay as played. For the production stack see [the deployment guide](docs/deployment.md#opening-all-stages-for-one-account). To open everything for every player, set `UNLOCK_ALL_STAGES=true`.

## Project structure

```
apps/server/            Express + Socket.IO server (authoritative game server)
apps/web/               React + Vite + React Three Fiber client
packages/shared/        Network protocol types and zod schemas, validation rules, constants
packages/game-content/  Recipes, ingredients, chapters, levels and chefs as data
packages/game-core/     Deterministic game simulation
packages/game-renderer/ Procedural Three.js models
prisma/                 Database schema and migrations
tests/                  Integration tests (tests/integration), end-to-end tests (tests/e2e) and repo-level lint tests (tests/lint)
docs/                   Design documents, plans, deployment guide and known limitations
Dockerfile, docker-compose.prod.yml   Production image and production Compose project
```

Workspace packages export their TypeScript source directly; there is no per-package build step.

## Database in brief

PostgreSQL, through Prisma (`prisma/schema.prisma`). Eight models: `User` (account, with the all-stages flag), `PlayerProfile` (display name, chef, lifetime totals), `PlayerSettings` (audio, graphics, key bindings, language), `Session` (a hashed session token per sign-in), `PasswordReset` (a user's one open password reset: a hashed code with its tries, or, once the right code was typed, a hashed token; each with an expiry), `Match` (one finished match: level, score, stars, times), `MatchParticipant` (each player's slot, chef, stats and personal-best flag in a match) and `LevelProgress` (best score, best stars and matches played per player and level). Positions, items, orders in progress and rooms are never stored. The tables, constraints and write rules are in [docs/database-schema.md](docs/database-schema.md).

## Test results

These results are from the closing gate run of Milestone 12 (chapters 4 to 6), on 2026-12-23 at commit 474dde1. The system stopped the run's background part for low memory during the browser tests, and those were then run again in full, in three pieces; no test failed in either run.

- `pnpm exec eslint .`, `pnpm typecheck` and `pnpm exec prettier --check .`: clean.
- `pnpm test`: 457 files, 12,246 tests pass (5 skipped). After the later redraw of the screens and models, on 2026-12-25 at commit 024929c: 464 files, 12,399 tests pass (5 skipped). The other lines of this section were not repeated then.
- `pnpm test:integration`: 16 files, 378 tests pass.
- `pnpm e2e`: 34 tests in 14 spec files pass (run in three pieces: 12 stage tests, the other 12 of the first half, the 10 of the second).
- `pnpm e2e:prod` (the built app served by the real server): 3 tests pass.
- Coverage: every case in the required-coverage table of [docs/implementation-plan.md](docs/implementation-plan.md) was covered (46 of 46, counted on 2026-12-22 at commit f1b717b; not measured again since).
- Real-browser pass of Milestone 12 (at commit 9fbf977, Chromium on an RTX 2060 SUPER at 165 Hz, scripted key presses, not human play): no critical or important finding; four of its minor findings and a short freeze were fixed afterwards. Not checked: sound by ear, a match of chapters 4 to 6 to its natural end, stages 5-2, 5-4, 6-2 and 6-4 in play, a reload while embers fall, slow networks, other graphics cards and browsers.
- Real-browser pass of Milestone 11 (headed Chromium on an RTX 2060 SUPER at 1280x720, scripted key presses, not human play): a new account won 1-1, 1-2 and 1-3 in order with the Next stage button; bread was filled without a plate, then plated and served; two players with a host change; the server refused a locked stage; four players in 2-1 (2 stars) and 3-2 (played to the end, 0 stars, not won); the all-stages flag; 3-7 won alone with 1 star. The first dish pictures appeared after 0 to 2 s. No defects. Median frame time 6.1 ms, 95th percentile at most 12.2 ms.
- Not covered by that pass: 3 players, a reconnect in the new stages, a throw over the water in 3-5, a team win in Chapter 3, and full matches of 2-4, 2-5, 3-1 and 3-3 to 3-6. Sound, other browsers and human play were not checked. Password reset was last tried in the browser at commit c052600; sending real mail was not tried.

## Production and hosting

[docs/deployment.md](docs/deployment.md) explains the environment variables, migrations, the production build, running with Docker Compose, an HTTPS reverse proxy (Caddy), and hosting from a PC with a Cloudflare quick tunnel. On 2026-12-22 the production stack was built, run and played through a Cloudflare quick tunnel; what was and was not checked is in ["What was verified"](docs/deployment.md#what-was-verified).

## Known limitations

The full list is in [docs/known-limitations.md](docs/known-limitations.md). The main ones:

- One server process holds every room and match in memory, so a server restart loses rooms and running matches. Saved accounts, scores and history survive.
- A result whose save fails six times in a row, or a server stop between the match ending and its save, loses that result.
- No email verification, so an account registered with an invented address cannot be recovered.
- PC browsers only: no phone, tablet or touch support. Tested in Chromium only; Firefox was not tested, and Macs and Safari are not supported for now.
- Star thresholds and difficulty are model estimates that no human team has tuned yet.
- Chapters 4 to 6 have been run in a browser by scripts only, not played by a person. On a slow or uneven connection a chef beside walkers or a floor fire is corrected visibly at times; the knock-out by a car is not predicted, and on a badly stalling connection cars hop back.
- Small stutters at match start and at the first quality switch during a match.

## Next steps

- A human playtest of the stages to tune star thresholds, difficulty and burn timing.
- Judge the sound by ear, and have the owner confirm the Vietnamese wording.
- Try Firefox, and Macs and Safari if anyone needs them.
- Check what the production run did not cover: a Linux host, Caddy or nginx, players on other networks, backup and restore, and an update by `git pull`.
- Cover the socket's periodic session re-check with an end-to-end test.
- Pin the Docker base images by digest, and slim down the runtime and migrate images (the runtime image still carries the development tools).

## Documents

- [Game design](docs/game-design.md): controls, ingredients, stations, the 37 dishes, scoring, difficulty, the chapters and the stages.
- [Architecture](docs/architecture.md): packages, data flow and key technical decisions.
- [Database schema](docs/database-schema.md): PostgreSQL tables, constraints and write rules.
- [Network protocol](docs/network-protocol.md): REST API and Socket.IO events.
- [Implementation plan](docs/implementation-plan.md): the milestones and their tasks.
- [Deployment](docs/deployment.md) and [known limitations](docs/known-limitations.md).
