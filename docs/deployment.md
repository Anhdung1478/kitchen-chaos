# Deploying Kitchen Chaos

This document covers running the game on your own machine, building and running it in production with Docker Compose, putting HTTPS in front of it, and inviting friends. Limits of the game itself (one server process, rooms lost on a restart, PC browsers only) are in `docs/known-limitations.md`. Commands are for Linux or macOS shells; the PowerShell version is given where it differs.

## What runs where

- The **game server** is one Node process: Express (the API, and in production the built web app), Socket.IO (WebSocket only) and the match loop. It listens on one port.
- **PostgreSQL 17** stores accounts, sessions, settings, profiles, open password-reset codes and saved matches. Rooms and running matches live only in the server's memory.
- The browser talks to the server on its own origin: pages, `/api/*` and `/socket.io/*` all come from the same address.

## Local development

```sh
cp .env.example .env     # PowerShell: Copy-Item .env.example .env
pnpm install             # also generates the Prisma client
pnpm db:up               # starts the development PostgreSQL (docker-compose.yml) and waits for it
pnpm db:migrate          # prisma migrate dev on the development database
pnpm dev                 # server on http://localhost:122, web app on http://localhost:5173
```

Open http://localhost:5173. Vite serves the web app and proxies `/api` and `/socket.io` to the server on port 122 (it reads `PORT` from `.env`). Port 122 alone does not serve pages in development. `pnpm db:down` stops the database and keeps its data. The development database is for local use only: its user and password are `kitchen`, and it listens on `127.0.0.1:5432`.

## Environment variables

The server reads these through `apps/server/src/config/env.ts`. Real environment variables win over a repository `.env` file (loaded only when it exists). A bad value stops the server at start with one error line.

| Variable        | Default       | Meaning                                                                                                                                                       |
| --------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`  | none          | Required. A `postgresql://` URL.                                                                                                                              |
| `PORT`          | `122`         | Port the server listens on (1-65535). The Docker image sets `8080`.                                                                                           |
| `NODE_ENV`      | `development` | `development`, `test` or `production`. `production` makes the session cookie `Secure` and serves the built web app.                                           |
| `TRUST_PROXY`   | `0`           | Number of reverse proxies in front of the server (0-10; `false` is 0, `true` is 1). See "TRUST_PROXY".                                                        |
| `EXTRA_ORIGINS` | empty         | Extra browser origins allowed besides the page's own, comma-separated, each `scheme://host[:port]` with no path.                                              |
| `WEB_DIST_DIR`  | unset         | Production only: absolute path of the built web app (`apps/web/dist`). Ignored in other modes. If the folder has no `index.html`, the server refuses to start. |
| `UNLOCK_ALL_STAGES` | `false` | For testing: `true` opens every stage to every player. The server warns at start when it is on in production. |
| `SMTP_USER`     | empty         | The mail account that sends password-reset codes. See "Mail". Goes with `SMTP_PASSWORD`: only one of the two stops the server at start.                       |
| `SMTP_PASSWORD` | empty         | That account's password; for Gmail an app password.                                                                                                           |
| `SMTP_HOST`     | `smtp.gmail.com` | The mail server.                                                                                                                                              |
| `SMTP_PORT`     | `465`         | 465 uses TLS from the start; any other port must offer STARTTLS. The password is never sent unencrypted.                                                      |
| `MAIL_FROM`     | `SMTP_USER`   | The sender's address, one plain address.                                                                                                                      |

`KC_TEST_MATCH_SECONDS` exists for the test suites only and is refused outside `NODE_ENV=test`. The Compose file adds `POSTGRES_PASSWORD`, `KC_BIND_ADDRESS`, `KC_HOST_PORT`, `TRUST_PROXY`, `EXTRA_ORIGINS`, `UNLOCK_ALL_STAGES` (default `false`) and the five mail settings; see below. There is no session secret: a session is a random token stored (hashed) in the database.

## Mail

The server sends one kind of mail: the six-digit code for "Forgot password?". It is optional.

- **No mail account set, development:** no mail is sent. The server warns about it at start, and the code is printed in the window where `pnpm dev` runs, in a line that starts with `{"to":` and contains `"code":"123456"`.
- **No mail account set, production:** the game works, and "Forgot password?" says that mail is unavailable.
- **`NODE_ENV=test`:** never sends a mail, even if `.env` holds an account.

The server says at start which one it uses: `"mail":"smtp"`, `"console"` or `"off"` in its "listening" line.

### Setting up Gmail, step by step

Use a **separate Google account** made for the game, not your own: its password sits in a file on the server, and its address is what players see as the sender. It is free.

1. **Create the account.** Open https://accounts.google.com/signup in a private window, choose "For my personal use" and pick an address such as `kitchen.chaos.yourname@gmail.com`.
2. **Turn on 2-Step Verification.** Signed in as the new account, open https://myaccount.google.com/security, choose "2-Step Verification" and follow the steps (a phone number or an authenticator app). Google offers app passwords only after this.
3. **Create an app password.** Open https://myaccount.google.com/apppasswords, type a name such as `Kitchen Chaos` and press Create. Google shows 16 letters in four groups, once. Copy them. If the page says the setting is not available, step 2 is not finished.
4. **Put two lines in the settings file**, with your address and the 16 letters **without the spaces**:

   ```
   SMTP_USER=kitchen.chaos.yourname@gmail.com
   SMTP_PASSWORD=abcdefghijklmnop
   ```

   The file is `.env` for `pnpm dev`, and `.env.production` for the Compose stack. Both are git-ignored. Never commit them and never paste the password into a chat or an issue. Nothing else is needed: the host, the port and the sender have the right defaults for Gmail.
5. **Restart the server** (`pnpm dev` again, or `docker compose -f docker-compose.prod.yml --env-file .env.production up -d`). The "listening" line now says `"mail":"smtp"`.
6. **Try it** with an account of your own: Log in, "Forgot password?", your address. The mail comes within a minute; look in the spam folder too, and mark it as "Not spam" there.

If the mail does not come, read the server's log and look for `"msg":"password reset mail"`:

| Log line | Meaning |
| --- | --- |
| `"outcome":"sent"` | Gmail took the mail. Look in the spam folder and check the address. |
| `"error":"EAUTH"` | Gmail refused the login: use the app password, not the account's password, without spaces, and check `SMTP_USER`. |
| `"error":"ETLS"` | The encrypted connection failed: with another mail service, use port 465 or a port that offers STARTTLS. The server never sends the password unencrypted. |
| `"error":"EENVELOPE"` or `"EMESSAGE"` | The mail server refused this mail: the address does not exist, `MAIL_FROM` is not allowed for this account, or Gmail's daily quota is used up (try again the next day). |
| `"outcome":"store_failed"` | The database refused the code, so no mail was sent: check that PostgreSQL runs and that the migrations are applied. |
| `"error":"ETIMEDOUT"`, `"ESOCKET"`, `"ECONNECTION"` or `"EDNS"` | The server cannot reach the mail server: check the internet connection and whether a firewall blocks outgoing port 465. |

To stop using the account, delete the app password on the page of step 3 and remove the two lines. Changing the Google account's password also cancels its app passwords. Gmail limits how many mails an account may send in a day (about 500 for a free account), far more than a group of friends needs.

The server itself sends at most 200 reset mails in 24 hours, so that nobody can use up the Gmail quota. It also refuses requests while 50 are waiting. The page then says that mail cannot be sent right now, and the log says `password reset mails are being refused` with `"outcome":"daily_limit"` or `"queue_full"`, at most once a minute. A restart sets the count back to zero.

Another mail service works too: set `SMTP_HOST`, `SMTP_PORT` and, when its user name is not a mail address, `MAIL_FROM`. In a Compose env file, put a password that contains `$`, `#` or spaces between single quotes.

## Migrations

- Development: `pnpm db:migrate` (`prisma migrate dev`).
- Production: the Compose file has a `migrate` service that runs `prisma migrate deploy` once and exits. The game server starts only if it exited with 0, so a failed migration keeps the new version from starting. To run it by hand: `docker compose -f docker-compose.prod.yml --env-file .env.production run --rm migrate`.

## Production build

The `Dockerfile` has two targets, built by Compose:

- `runtime` (the default): the game server and the built web app. The web app is built with `NODE_ENV=production`, and `scripts/check-web-bundle.mjs` fails the build if the bundle is a development build. It runs as the unprivileged `node` user and listens on port 8080 inside the container. No secret is baked in.
- `migrate`: the Prisma CLI that applies the migrations.

The server sends a Content-Security-Policy that allows only the page's own origin (scripts, styles, fonts, `data:` images and connections), forbids framing, and sets the other helmet headers. HSTS is sent with a one-year max-age and without `includeSubDomains`: a browser that has loaded the game over HTTPS refuses plain HTTP to that host name for a year, but other subdomains of the same domain are not affected. The browser console shows no Content-Security-Policy violation in the local production-mode run.

Without Docker you can run the same server code. Build the web app with `NODE_ENV=production` set in the shell (a repository `.env` that says `development` would otherwise give a development bundle), then start the server from `apps/server` with `NODE_ENV=production`, `PORT`, `DATABASE_URL` and `WEB_DIST_DIR` set to the absolute path of `apps/web/dist`:

```sh
NODE_ENV=production pnpm --filter @kc/web build
cd apps/server
NODE_ENV=production PORT=8080 DATABASE_URL=postgresql://... WEB_DIST_DIR=/absolute/path/to/apps/web/dist node --import tsx src/server.ts
```

```powershell
$env:NODE_ENV = 'production'; pnpm --filter @kc/web build
cd apps/server
$env:PORT = '8080'; $env:DATABASE_URL = 'postgresql://...'; $env:WEB_DIST_DIR = 'C:\absolute\path\to\apps\web\dist'
node --import tsx src/server.ts
```

In PowerShell the variables stay set for that window; close it or remove them afterwards.

## Running with Compose

`docker-compose.prod.yml` is its own project (`kitchen-chaos-prod`) with its own database volume, separate from the development database. It starts PostgreSQL (not published on the host), the one-shot `migrate` service, and `app`, which is published on `127.0.0.1:8080` only. `app` has a read-only file system, no extra capabilities, a health check, `restart: unless-stopped`, and a 20 s stop grace period.

**1. Create the secrets file.** Put the production values in `.env.production`. It is git-ignored (`.env.*`); never commit it or paste it into a chat or issue.

```sh
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > .env.production
```

```powershell
$b = New-Object byte[] 24
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
"POSTGRES_PASSWORD=" + (($b | ForEach-Object { $_.ToString('x2') }) -join '') | Set-Content -Encoding ascii .env.production
```

Use URL-safe characters (hex is fine): the password is placed in the database URL. Optional lines in the same file: `TRUST_PROXY` (default `1`), `EXTRA_ORIGINS`, `SMTP_USER` with `SMTP_PASSWORD` (password-reset mail, see "Mail"), `KC_BIND_ADDRESS` (default `127.0.0.1`) and `KC_HOST_PORT` (default `8080`). Keep `KC_BIND_ADDRESS` at `127.0.0.1` when the proxy or tunnel runs on the same machine. Without `--env-file`, Compose reads `.env`, which in a development checkout is the development file, so pass `--env-file .env.production` on every command below.

**2. Build and start.** Build one image at a time; two large builds in parallel have crashed Docker Desktop's engine. Do not build an image while the test suites run on the same machine: with many CPU cores and 16 GB of RAM, `pnpm test` starts one worker per core and can exhaust memory (`pnpm test --maxWorkers=6` uses fewer processes), and a Docker Desktop engine failure during an image build happened in exactly that situation.

```sh
docker compose -f docker-compose.prod.yml --env-file .env.production build migrate
docker compose -f docker-compose.prod.yml --env-file .env.production build app
docker compose -f docker-compose.prod.yml --env-file .env.production up -d
```

**3. Check it.** `docker compose -f docker-compose.prod.yml --env-file .env.production ps` shows `app` as healthy, and http://localhost:8080/api/health answers `{"ok":true}`. Chromium accepts the `Secure` session cookie on `http://localhost`, so you can try the game at http://localhost:8080 before adding HTTPS.

Daily use (add the two flags as above):

- Logs: `docker compose ... logs -f app`
- Stop and start: `docker compose ... stop`, then `docker compose ... start`
- Stop and remove the containers, keeping the data: `docker compose ... down`. **Never add `-v`** unless you want to delete the database volume.
- Update: `git pull`, run the two `build` commands, then `docker compose ... up -d`. The migrations run on start. Restarting `app` ends every running match and room (see the limitations).
- Back up the database:

```sh
docker compose -f docker-compose.prod.yml --env-file .env.production exec postgres pg_dump -U kitchen -Fc -f /tmp/kc.dump kitchen_chaos
docker compose -f docker-compose.prod.yml --env-file .env.production cp postgres:/tmp/kc.dump ./kc.dump
```

- Restore a backup into an empty or existing database: copy it back with `cp ./kc.dump postgres:/tmp/kc.dump`, then `exec postgres pg_restore -U kitchen -d kitchen_chaos --clean --if-exists /tmp/kc.dump`.

## Opening all stages for one account

For testing. The command takes the account's e-mail and `on` or `off`; it prints whether the database is local or remote and the outcome, never the address.

- Development, or any checkout with `DATABASE_URL` set: `pnpm -s account:all-stages <e-mail> on`
- Production stack (the image has no pnpm script for this, so call the file; this form was not tried):

```sh
docker compose -f docker-compose.prod.yml --env-file .env.production exec app node --import tsx src/cli/accountAllStages.ts <e-mail> on
```

The player sees the change when they next enter a room or load the profile. The typed address may stay in your shell history.

## HTTPS and WebSocket behind a reverse proxy

Browsers keep the session cookie only over HTTPS (the cookie is `Secure` in production), so a public address needs HTTPS. The proxy must pass WebSocket upgrades (Socket.IO uses WebSocket only), keep the `Host` header, and add `X-Forwarded-For`. A Caddy example on the same host, with `game.example.com` pointing at it and ports 80 and 443 open:

```
game.example.com {
	reverse_proxy 127.0.0.1:8080
}
```

Caddy gets its certificate by itself, upgrades WebSocket connections without extra settings, and passes the original `Host`. With the default `TRUST_PROXY=1` in the Compose file this is a complete set-up. A proxy on another machine needs `KC_BIND_ADDRESS` set to an address it can reach (and a firewall that lets in only the proxy).

## TRUST_PROXY

`TRUST_PROXY` is the number of proxies between the browser and the server, not a yes-or-no switch. Each proxy adds the address it received the request from to the end of `X-Forwarded-For`. The server treats the connection's own peer as the first trusted hop and one more per extra count, and takes the address just beyond the trusted ones as the visitor: with 1 that is the last `X-Forwarded-For` entry, the one the single proxy added; with 2 it is the second from the end. That address is what the rate limits (5 new accounts and 30 registration attempts an hour, login attempts) are keyed on. The server also reads `X-Forwarded-Host` only when the value is above 0.

- **Caddy or nginx on the same host:** 1 (the Compose default).
- **Cloudflare tunnel (`cloudflared`) straight to the app:** 1. Cloudflare's edge adds the visitor's address and `cloudflared` is the server's only direct peer.
- **Browsers connecting straight to the port, with no proxy:** 0. This is for local use only (`http://localhost`): a public address with no HTTPS in front is not supported, because the login cookie is `Secure` and the Content-Security-Policy upgrades requests to https. If you try the Compose stack at `http://localhost:8080` with its default of 1, every local browser appears with the address of Docker's network gateway (for example `172.21.0.1`), and an `X-Forwarded-For` header sent by the browser itself is believed. That is harmless while the port is bound to `127.0.0.1`.
- **Caddy and a tunnel both:** 2 only if each of them really appends to `X-Forwarded-For`. Caddy by default does not trust a forwarded address it receives and replaces it with the one it sees, so the simplest set-up is to point the tunnel straight at the app and not use Caddy as well.
- **Too high:** the server reads an entry the visitor wrote, so anyone can pick their own address with a forged `X-Forwarded-For` header and get past the rate limits.
- **Too low:** every visitor appears with the proxy's address and they all share one limit, so five new accounts an hour in total and a shared login limit.

## Public origin and `EXTRA_ORIGINS`

Every change to data (register, login, profile, settings) and every WebSocket connection checks the `Origin` header against the address the request arrived on: the `Host` header, or the first `X-Forwarded-Host` when `TRUST_PROXY` is above 0. They must have the same host and port. Behind Caddy nothing more is needed. If a proxy or tunnel rewrites `Host` (for example to `localhost:8080`) and sends no `X-Forwarded-Host`, requests fail with `403 forbidden_origin` and the socket is refused. Then list the public origin in `EXTRA_ORIGINS` (for example `EXTRA_ORIGINS=https://game.example.com`, no path, no trailing slash) and run `up -d` again. Origins listed there are allowed in addition to the rule above.

## Hosting from this PC with a Cloudflare quick tunnel

A quick tunnel gives a temporary `https://<random-words>.trycloudflare.com` address that reaches a port on your PC, with no account and no router changes. Install `cloudflared` (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/), start the production stack as above, and run:

```sh
cloudflared tunnel --url http://localhost:8080
```

8080 is the port the Compose file publishes by default (`KC_HOST_PORT`). Keep `TRUST_PROXY=1`. Share the `https://...trycloudflare.com` address that `cloudflared` prints. `EXTRA_ORIGINS` is not needed: `cloudflared` passes the visitor's `Host` on, so the origin check passes (checked on 2026-12-22). If registering or logging in still fails with `forbidden_origin`, set `EXTRA_ORIGINS` to that address as described above.

The development servers are different: `pnpm dev` serves pages on port 5173 and the API on port 122, so `cloudflared tunnel --url http://localhost:5173` shows the game through Vite, with `TRUST_PROXY` left at 0 there and Vite's development host check possibly refusing the tunnel's host name. Use the production stack for anything other than a quick look.

A quick tunnel's address changes every time it starts, and the game is online only while the PC, Docker and `cloudflared` are running. A tunnel with a fixed name needs a Cloudflare account and is not covered here.

## Inviting friends

1. Send them the HTTPS address (the `trycloudflare.com` address, or `https://game.example.com`).
2. Each friend opens it in a PC browser (Chromium-based browsers such as Chrome and Edge were tested; Firefox was not; Macs and Safari are not supported for now) and registers an account.
3. One player chooses Create room and sends the six-character room code; the others choose Join room and type it.
4. Two to four players per room. Everyone picks a chef and presses ready, and the host starts the match.

If the address changes (a new quick tunnel), send the new one; accounts and saved matches stay in the database. A room is lost when the server restarts.

## Troubleshooting

- **Logging in works but you are logged out at once, or no cookie is set:** the page is not served over HTTPS (the cookie is `Secure`), or the public origin does not match the request (see `EXTRA_ORIGINS`). `http://localhost` works in Chromium; a plain `http://` LAN address does not.
- **`403 forbidden_origin` on register or login:** the proxy changed `Host`; set `EXTRA_ORIGINS`.
- **The page loads but the game cannot connect:** the proxy does not pass WebSocket upgrades, or the origin check refuses the socket. Check the browser's Network tab for the `/socket.io/` request.
- **"Too many attempts" for everyone at once:** `TRUST_PROXY` is lower than the number of proxies, so all visitors share one address.
- **A blank page:** open the browser console and look for Content-Security-Policy errors; check that the page comes from the game server and not from another host in front of it that adds its own policy.
- **The `app` container restarts or is unhealthy:** read `docker compose ... logs app`. A start error is one line; typical causes are a wrong `DATABASE_URL`, a bad `TRUST_PROXY` or `EXTRA_ORIGINS` value, or a failed migration (see the `migrate` logs).
- **Compose says `Set POSTGRES_PASSWORD`:** the command was run without `--env-file .env.production`.

- **"Forgot password?" says mail is unavailable, or the code never comes:** see "Mail".

## What was verified

On 2026-12-22 the production stack was built and run from this repository with the commands in "Running with Compose" on one Windows 10 PC (Docker Desktop, engine 29.7.2, 16 GB of RAM), and then reached through a Cloudflare quick tunnel (`cloudflared tunnel --url http://localhost:8080`) from two separate Chromium browser contexts (software WebGL) on the same PC. The secrets file was kept outside the repository and passed with `--env-file`. Nothing was changed in the code or the Compose file for the run.

| Checked | Result |
| --- | --- |
| `build migrate`, then `build app` | Both built, one at a time (about 1.5 minutes each with a warm build cache). The bundle check reported a production bundle. Docker lists the images at about 1.0 GB (`kitchen-chaos`) and 0.9 GB (`kitchen-chaos-migrate`). |
| What the app image contains | No `.env`, `.git`, `docs`, `tests` or agent files. The application files are owned by root and cannot be changed by the server's user. The Argon2 password library loads on Linux (register and login work). |
| `up -d` | `migrate` applied the migration and exited with 0 under a read-only file system with no capabilities, as the `node` user; `app` became healthy and runs as `node` under `tini`; PostgreSQL has no published port; the game is published on `127.0.0.1:8080` only. |
| On `http://localhost:8080` | `/api/health` answers `{"ok":true}`; `/` and `/profile` serve the app; a missing file and `/.env` are 404; `/api/profile` without a cookie is 401; the Content-Security-Policy, `Strict-Transport-Security: max-age=31536000` and `X-Content-Type-Options: nosniff` headers are sent; the session cookie is `HttpOnly; Secure; SameSite=Lax`; a Socket.IO connection without the cookie, or from another origin, is refused. |
| `docker compose ... stop app` | Exit code 0 in under a second, with the "stopping" and "stopped" log lines. |
| `down` (without `-v`) and `up -d` | An account created before still logs in; the second `migrate` reports "No pending migrations to apply". |
| Through the quick tunnel, without `EXTRA_ORIGINS` | Register, log out and log in work in both browser contexts; the cookie is `HttpOnly; Secure; SameSite=Lax` and is sent back. No `forbidden_origin`. |
| Headers and the browser console through the tunnel | The game's own Content-Security-Policy and HSTS arrive unchanged; Cloudflare adds no script to the page; no Content-Security-Policy violation and no page error from login to the end of the match. |
| Game connection through the tunnel | WebSocket (`wss://`) only, no long-polling requests. |
| A full match on Starter Kitchen | Two players, about four minutes: countdown, each player sees the other move, Results with "Result saved", then Profile and Match history show the match, and the database holds it with both players. No order was served (the players were scripted to walk about). |
| Deep link and reload | `/profile` opened directly and reloaded through the tunnel shows the profile. While a player is still in a room's results screen the game takes them back to it; leaving the room first works. |
| `TRUST_PROXY=1` through the tunnel | The rate limits use the visitor's real address: a forged `X-Forwarded-For` header was ignored, and tunnel visitors did not share a limit with browsers on `http://localhost`. 1 is the right value for a quick tunnel straight to the container. |
| Latency | About 130 ms round trip from the browser through the tunnel and back (median of ten API requests; the tunnel went through a Cloudflare data centre in Singapore). |

Not verified:

- Sending a password-reset mail through Gmail or any real mail service (the tests use a local SMTP server), and the production stack with the mail settings.
- A Linux server, Caddy or nginx in front, a tunnel with a fixed name or your own domain.
- Players on other computers, other networks or other countries; Firefox; a real GPU (the browsers used software WebGL). With every browser on one PC, it was not possible to show that two different visitors get two different addresses for the rate limits, only that the address is the one Cloudflare reports and not the tunnel's.
- Whether movement looks smooth through the tunnel (no person judged it).
- Serving an order and earning stars through the tunnel (shown by the automated tests on the development set-up).
- Backup and restore with `pg_dump` and `pg_restore`, a container restart by `restart: unless-stopped` after a crash, and an update with `git pull`.
